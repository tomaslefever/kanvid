-- Participantes por producción, oportunidades (solo admin) y entidades.
-- El servidor lo aplica una sola vez, cuando la tabla `opportunities` no existe
-- (también en bases nuevas, justo después de schema.sql).

-- `open`: la producción la ve todo el equipo. Las que ya existían quedan abiertas;
-- las nuevas nacen cerradas y las ven su creador, su responsable y sus participantes.
alter table productions add column open boolean not null default true;
alter table productions alter column open set default false;

create table production_members (
  production_id uuid not null references productions (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  primary key (production_id, user_id)
);
create index production_members_user_idx on production_members (user_id);

create table opportunities (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  status text not null default 'solicitud'
    check (status in ('solicitud', 'cotizacion', 'negociacion', 'ganada', 'perdida')),
  position double precision not null default 0,
  amount numeric(14, 2) check (amount is null or amount >= 0),
  currency text not null default 'CLP' check (currency ~ '^[A-Z]{3}$'),
  contact text,
  source text,
  description text,
  due_date date,
  -- Producción creada al ganar la oportunidad.
  production_id uuid references productions (id) on delete set null,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now()
);
create index opportunities_status_position_idx on opportunities (status, position);

-- Mensajes y adjuntos pueden colgar también de una oportunidad.
alter table messages add column opportunity_id uuid references opportunities (id) on delete cascade;
alter table attachments add column opportunity_id uuid references opportunities (id) on delete cascade;
create index messages_opportunity_idx on messages (opportunity_id, created_at);
create index attachments_opportunity_idx on attachments (opportunity_id);

do $$
declare r record;
begin
  for r in
    select conname, conrelid::regclass as tbl from pg_constraint
    where contype = 'c' and conrelid in ('messages'::regclass, 'attachments'::regclass)
      and pg_get_constraintdef(oid) ilike '%num_nonnulls%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;
alter table messages add constraint messages_conv_check
  check (num_nonnulls(channel_id, production_id, opportunity_id) = 1);
alter table attachments add constraint attachments_target_check
  check (num_nonnulls(production_id, message_id, opportunity_id) >= 1 and num_nonnulls(production_id, opportunity_id) <= 1);

-- Entidades: clientes, marcas, agencias, proveedores… asignables a producciones y oportunidades.
create table entities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  kind text not null default 'Cliente' check (length(trim(kind)) between 1 and 40),
  created_at timestamptz not null default now()
);
create unique index entities_name_kind_idx on entities (lower(name), lower(kind));

create table production_entities (
  production_id uuid not null references productions (id) on delete cascade,
  entity_id uuid not null references entities (id) on delete cascade,
  primary key (production_id, entity_id)
);
create table opportunity_entities (
  opportunity_id uuid not null references opportunities (id) on delete cascade,
  entity_id uuid not null references entities (id) on delete cascade,
  primary key (opportunity_id, entity_id)
);

-- El texto libre "cliente" de las producciones existentes pasa a ser una entidad.
insert into entities (name, kind)
  select distinct on (lower(trim(client))) trim(client), 'Cliente' from productions where trim(coalesce(client, '')) <> '';
insert into production_entities (production_id, entity_id)
  select p.id, e.id from productions p join entities e on lower(e.name) = lower(trim(p.client)) and e.kind = 'Cliente';

create trigger opportunities_notify after insert or update or delete on opportunities
  for each statement execute function notify_change('opportunities');
create trigger opportunity_entities_notify after insert or update or delete on opportunity_entities
  for each statement execute function notify_change('opportunities');
create trigger entities_notify after insert or update or delete on entities
  for each statement execute function notify_change('entities');
create trigger production_members_notify after insert or update or delete on production_members
  for each statement execute function notify_change('productions');
create trigger production_entities_notify after insert or update or delete on production_entities
  for each statement execute function notify_change('productions');
