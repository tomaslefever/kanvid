-- Comentarios por versión (con marca de tiempo opcional, del equipo o del cliente) y
-- links de revisión con varias piezas y material de apoyo.
-- El servidor lo aplica una sola vez, cuando la tabla `piece_comments` no existe.

create table review_link_items (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references review_links (id) on delete cascade,
  version_id uuid not null references piece_versions (id) on delete cascade,
  position int not null default 0,
  decision text check (decision in ('aprobada', 'cambios')),
  comment text check (comment is null or length(comment) <= 4000),
  responded_at timestamptz,
  unique (link_id, version_id)
);
create index review_link_items_version_idx on review_link_items (version_id);

insert into review_link_items (link_id, version_id, decision, comment, responded_at)
  select id, version_id, decision, comment, responded_at from review_links;

alter table review_links add column production_id uuid references productions (id) on delete cascade;
update review_links r set production_id = l.production_id
  from piece_versions v join pieces pc on pc.id = v.piece_id join lines l on l.id = pc.line_id
  where v.id = r.version_id;
delete from review_links where production_id is null;
alter table review_links alter column production_id set not null;
alter table review_links drop column version_id, drop column decision, drop column comment, drop column responded_at;
create index review_links_production_idx on review_links (production_id);

-- Adjuntos de la tarjeta que acompañan a las piezas en el link (guion, locución, referencias).
create table review_link_assets (
  link_id uuid not null references review_links (id) on delete cascade,
  attachment_id uuid not null references attachments (id) on delete cascade,
  primary key (link_id, attachment_id)
);

-- Comentario sobre una versión. Lo escribe alguien del equipo (author_id) o el cliente
-- desde un link (client_name + link_id). time_seconds lo ancla a un punto del video o audio.
create table piece_comments (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references piece_versions (id) on delete cascade,
  author_id uuid references users (id) on delete set null,
  client_name text check (client_name is null or length(client_name) <= 120),
  link_id uuid references review_links (id) on delete set null,
  time_seconds double precision check (time_seconds is null or (time_seconds >= 0 and time_seconds < 86400)),
  body text not null check (length(trim(body)) > 0 and length(body) <= 4000),
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
create index piece_comments_version_idx on piece_comments (version_id, created_at);

create trigger review_link_items_notify after insert or update or delete on review_link_items
  for each statement execute function notify_change('lines');
create trigger review_link_assets_notify after insert or update or delete on review_link_assets
  for each statement execute function notify_change('lines');
create trigger piece_comments_notify after insert or update or delete on piece_comments
  for each statement execute function notify_change('lines');
