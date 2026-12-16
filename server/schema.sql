-- Panel de producciones IA: esquema para Postgres propio (sin Supabase).
-- El servidor lo aplica solo la primera vez, cuando la tabla `users` no existe.
-- Las bases creadas antes de Better Auth se actualizan en server/db.ts.
-- El control de acceso vive en el servidor (server/index.ts), no en RLS.

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text not null check (length(trim(full_name)) > 0),
  email_verified boolean not null default false,
  image text,
  role text not null default 'member' check (role in ('admin', 'member')),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index users_email_idx on users (lower(email));

-- Sesiones, credenciales y tokens (auth_session, auth_account, auth_verification)
-- las crea Better Auth al arrancar el servidor: ver server/auth.ts.

create table productions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  client text,
  description text,
  tools text,
  status text not null default 'brief'
    check (status in ('brief', 'generacion', 'edicion', 'revision', 'entregado')),
  position double precision not null default 0,
  assignee_id uuid references users (id) on delete set null,
  due_date date,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now()
);
create index productions_status_position_idx on productions (status, position);
create index productions_assignee_idx on productions (assignee_id);

create table channels (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (name ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);
insert into channels (name) values ('general');

-- Un mensaje pertenece a un canal o al hilo de una producción, nunca a ambos.
create table messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid references channels (id) on delete cascade,
  production_id uuid references productions (id) on delete cascade,
  author_id uuid not null references users (id),
  body text not null default '' check (length(body) <= 8000),
  created_at timestamptz not null default now(),
  check (num_nonnulls(channel_id, production_id) = 1)
);
create index messages_channel_idx on messages (channel_id, created_at);
create index messages_production_idx on messages (production_id, created_at);

-- storage_path es el nombre del archivo dentro de la carpeta de subidas del servidor.
create table attachments (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('file', 'link')),
  name text not null,
  url text check (url is null or url ~* '^https?://'),
  storage_path text,
  size_bytes bigint check (size_bytes is null or size_bytes <= 20971520),
  mime text,
  width int check (width is null or width > 0),   -- imágenes: tamaño en píxeles
  height int check (height is null or height > 0),
  production_id uuid references productions (id) on delete cascade,
  message_id uuid references messages (id) on delete cascade,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  check (
    (kind = 'link' and url is not null and storage_path is null)
    or (kind = 'file' and storage_path is not null and url is null)
  ),
  check (num_nonnulls(production_id, message_id) >= 1)
);
create index attachments_production_idx on attachments (production_id);
create index attachments_message_idx on attachments (message_id);

-- ───────────── Tiempo real: triggers + LISTEN/NOTIFY ─────────────
-- Cada escritura avisa por el canal `panel_changes` qué tabla cambió (con el
-- nombre que usa el frontend). El servidor hace LISTEN y lo reenvía por SSE.
-- NOTIFY se entrega al hacer commit y Postgres agrupa los avisos repetidos
-- de una misma transacción.

create function notify_change() returns trigger
language plpgsql as $$
begin
  perform pg_notify('panel_changes', tg_argv[0]);
  return null;
end;
$$;

create trigger users_notify after insert or update or delete on users
  for each statement execute function notify_change('profiles');
create trigger productions_notify after insert or update or delete on productions
  for each statement execute function notify_change('productions');
create trigger channels_notify after insert or update or delete on channels
  for each statement execute function notify_change('channels');
create trigger messages_notify after insert or update or delete on messages
  for each statement execute function notify_change('messages');
create trigger attachments_notify after insert or update or delete on attachments
  for each statement execute function notify_change('attachments');
