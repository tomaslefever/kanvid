-- Piezas libres: una línea tiene las piezas que haga falta, cada una con nombre y tipo
-- escritos por el equipo (antes eran tres casillas fijas: guion, storyboard, montaje).
-- El servidor lo aplica una sola vez, cuando `pieces.name` no existe.

alter table pieces drop constraint if exists pieces_kind_check;
alter table pieces drop constraint if exists pieces_line_id_kind_key;
update pieces set kind = initcap(kind);
alter table pieces add column name text;
update pieces set name = kind;
alter table pieces alter column name set not null;
alter table pieces add constraint pieces_name_check check (length(trim(name)) > 0 and length(name) <= 120);
alter table pieces add constraint pieces_kind_len_check check (length(trim(kind)) > 0 and length(kind) <= 40);
alter table pieces add column position double precision not null default 0;
alter table pieces add column created_at timestamptz not null default now();
update pieces set position = case kind when 'Guion' then 1 when 'Storyboard' then 2 else 3 end;
create unique index pieces_line_name_idx on pieces (line_id, lower(name));
