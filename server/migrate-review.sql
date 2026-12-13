-- Validador: líneas creativas por producción, piezas por línea (guion, storyboard,
-- montaje), versiones de cada pieza, votos internos y links públicos de revisión.
-- El servidor lo aplica una sola vez, cuando la tabla `lines` no existe.

create table lines (
  id uuid primary key default gen_random_uuid(),
  production_id uuid not null references productions (id) on delete cascade,
  name text not null check (length(trim(name)) > 0 and length(name) <= 120),
  position double precision not null default 0,
  discarded boolean not null default false,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now()
);
create index lines_production_idx on lines (production_id, position);

create table pieces (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references lines (id) on delete cascade,
  kind text not null check (kind in ('guion', 'storyboard', 'montaje')),
  status text not null default 'revision'
    check (status in ('borrador', 'revision', 'aprobada', 'enviada', 'aprobada_cliente', 'cambios', 'descartada')),
  -- Lo que dijo el cliente (lo anota el equipo o llega por el link de revisión).
  client_note text check (client_note is null or length(client_note) <= 4000),
  updated_at timestamptz not null default now(),
  unique (line_id, kind)
);

-- Una versión apunta a un adjunto (archivo o link) de la misma producción.
create table piece_versions (
  id uuid primary key default gen_random_uuid(),
  piece_id uuid not null references pieces (id) on delete cascade,
  number int not null check (number > 0),
  attachment_id uuid references attachments (id) on delete set null,
  note text check (note is null or length(note) <= 2000),
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  unique (piece_id, number)
);

create table piece_votes (
  version_id uuid not null references piece_versions (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  value text not null check (value in ('favor', 'cambios', 'contra')),
  comment text check (comment is null or length(comment) <= 2000),
  created_at timestamptz not null default now(),
  primary key (version_id, user_id)
);

-- Link sin cuenta para que el cliente vea una versión y responda. Se guarda solo el hash.
create table review_links (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references piece_versions (id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null references users (id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  decision text check (decision in ('aprobada', 'cambios')),
  reviewer_name text check (reviewer_name is null or length(reviewer_name) <= 120),
  comment text check (comment is null or length(comment) <= 4000),
  responded_at timestamptz
);
create index review_links_version_idx on review_links (version_id);

create trigger lines_notify after insert or update or delete on lines
  for each statement execute function notify_change('lines');
create trigger pieces_notify after insert or update or delete on pieces
  for each statement execute function notify_change('lines');
create trigger piece_versions_notify after insert or update or delete on piece_versions
  for each statement execute function notify_change('lines');
create trigger piece_votes_notify after insert or update or delete on piece_votes
  for each statement execute function notify_change('lines');
create trigger review_links_notify after insert or update or delete on review_links
  for each statement execute function notify_change('lines');
