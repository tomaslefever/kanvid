-- Documentación del equipo: reglas de trabajo que valen para todas las producciones
-- (flujo, líneas editoriales, tipos de edición, modelos). La lee todo el equipo y los
-- agentes por MCP; solo un admin la escribe.
-- El servidor lo aplica una sola vez, cuando la tabla `docs` no existe.

create table docs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  title text not null check (length(trim(title)) between 1 and 120),
  -- Cuándo leerla: lo que ven los agentes en la lista.
  summary text check (summary is null or length(summary) <= 400),
  body text not null default '' check (length(body) <= 200000),
  position double precision not null default 0,
  updated_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger docs_notify after insert or update or delete on docs
  for each statement execute function notify_change('docs');
