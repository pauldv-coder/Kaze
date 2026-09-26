-- 20260924000001_kaze_captura.sql — Captura de procesos: tablas, RLS y grants (§4.1–4.2).
-- Probado en Postgres 16 (reference/captura/sql-probado/). Sin triggers sobre auth.users.

-- ─── Tablas (§4.1) ──────────────────────────────────────────────────────────
create table kaze.procesos (
  id              uuid primary key default gen_random_uuid(),
  client_id       uuid not null references kaze.clients(id) on delete restrict,
  project_id      uuid references kaze.projects(id) on delete set null,
  prefijo         text not null check (prefijo ~ '^[A-Z0-9]{2,4}$'),   -- va en los códigos (§5.6)
  documento       jsonb not null,                                      -- §4.3 (sin números de versión)
  numero_asis     integer not null default 1 check (numero_asis > 0),  -- solo lo cambian funciones (§4.2)
  numero_tobe     integer check (numero_tobe > 0),                     -- null = no hay To-Be
  rev             integer not null default 0 check (rev >= 0),         -- concurrencia (§5.3)
  ultimo_guardado uuid,                                                -- id del último guardado (§5.3)
  nombre          text generated always as (documento->>'nombre') stored,
  codigo          text generated always as (documento->>'codigoDoc') stored,
  created_by      uuid references kaze.profiles(id) on delete set null,
  updated_by      uuid references kaze.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table kaze.aprobacion_solicitudes (
  id               uuid primary key default gen_random_uuid(),
  -- restrict: la evidencia de aprobación no se borra con el proceso. Las acciones de FK corren como
  -- dueño y saltan RLS: con cascade, el borrado del proceso (permitido a un miembro) destruiría
  -- solicitudes y personas que el miembro no puede tocar. Personas e intentos sí caen con su solicitud.
  proceso_id       uuid not null references kaze.procesos(id) on delete restrict,
  version          text not null check (version in ('asis','tobe')),
  numero           integer not null check (numero > 0),
  ronda            integer not null check (ronda > 0),
  enlace_token     text not null unique,               -- ≥128 bits aleatorios (§6.5)
  estado           text not null default 'revision'
                   check (estado in ('revision','aprobada','cambios','retirada')),
  con_vobo         boolean not null,
  fotografia       jsonb not null,                     -- §6.4
  diagrama_svg     text,                               -- saneado; se muestra solo como <img> data: (§6.5)
  remitente_nombre text not null,
  remitente_correo text not null,
  enviada_por      uuid references kaze.profiles(id) on delete set null,
  enviada_at       timestamptz not null default now(),
  cerrada_at       timestamptz,
  unique (proceso_id, version, numero, ronda)
);
-- A lo sumo una solicitud abierta por proceso y versión.
create unique index aprobacion_una_abierta
  on kaze.aprobacion_solicitudes (proceso_id, version) where estado = 'revision';

create table kaze.aprobacion_personas (
  id             uuid primary key default gen_random_uuid(),
  solicitud_id   uuid not null references kaze.aprobacion_solicitudes(id) on delete cascade,
  etapa          text not null check (etapa in ('vobo','final')),
  orden          integer not null,
  contacto_num   integer not null,                    -- el NN del código
  nombre         text not null,
  cargo          text,
  area           text,
  correo         text,
  codigo         text not null,                       -- tal como se envió (para rearmar el correo)
  codigo_hash    text not null,                       -- sha256 del código normalizado (para buscar)
  decision       text not null default 'pendiente'
                 check (decision in ('pendiente','aprobado','cambios')),
  comentario     text check (comentario is null or length(comentario) <= 4000),
  respondida_at  timestamptz,                         -- la fecha declarada (a mano) o el momento (enlace)
  via            text check (via in ('enlace','manual')),
  registrada_por uuid references kaze.profiles(id) on delete set null,
  registrada_at  timestamptz,                         -- cuándo se cargó la respuesta, siempre now()
  unique (solicitud_id, contacto_num),
  unique (solicitud_id, codigo_hash),                 -- identificar busca por él: una persona por código
  check (decision <> 'cambios' or length(trim(coalesce(comentario, ''))) > 0)
);

-- Intentos FALLIDOS de código en la página pública (límite por IP y por proceso, §6.5). Ni los
-- aciertos ni los rechazados por el límite se graban. Retención de ip_hash: tarea posterior.
create table kaze.aprobacion_intentos (
  id           bigint generated always as identity primary key,
  solicitud_id uuid not null references kaze.aprobacion_solicitudes(id) on delete cascade,
  ip_hash      text not null,                         -- sha256(ip + sal del servidor); nunca la IP en claro
  ok           boolean not null,
  created_at   timestamptz not null default now()
);

create index on kaze.procesos (client_id);
create index on kaze.procesos (project_id);
create index on kaze.aprobacion_solicitudes (proceso_id);
create index on kaze.aprobacion_personas (solicitud_id);
-- El conteo de la ventana de aprobacion_identificar (solo fallidos, por solicitud del proceso).
create index on kaze.aprobacion_intentos (solicitud_id, created_at) where not ok;

create trigger trg_procesos_updated
  before update on kaze.procesos
  for each row execute function kaze.touch_updated_at();

-- ─── RLS y grants por columna (§4.2) ────────────────────────────────────────
alter table kaze.procesos               enable row level security;
alter table kaze.aprobacion_solicitudes enable row level security;
alter table kaze.aprobacion_personas    enable row level security;
alter table kaze.aprobacion_intentos    enable row level security;

-- procesos: los miembros leen, crean, editan y borran (el editor usa el cliente de sesión).
-- Nadie crea un proceso a nombre de otro: created_by es null o el propio usuario.
create policy "miembros_select" on kaze.procesos for select to authenticated using (kaze.es_miembro());
create policy "miembros_insert" on kaze.procesos for insert to authenticated
  with check (kaze.es_miembro() and (created_by is null or created_by = auth.uid()));
create policy "miembros_update" on kaze.procesos for update to authenticated using (kaze.es_miembro()) with check (kaze.es_miembro());
create policy "miembros_delete" on kaze.procesos for delete to authenticated using (kaze.es_miembro());

-- Evidencia de aprobación: los miembros solo leen.
create policy "miembros_select" on kaze.aprobacion_solicitudes for select to authenticated using (kaze.es_miembro());
create policy "miembros_select" on kaze.aprobacion_personas    for select to authenticated using (kaze.es_miembro());

-- Grants: se parte de cero y se concede solo la tabla de §4.2. Los `alter default privileges` de
-- 20260920000002 dan select/insert/update/delete a authenticated sobre toda tabla nueva de kaze, y
-- el proyecto compartido expone tablas nuevas automáticamente (anon no tiene `usage` sobre kaze,
-- pero se cierra también por tabla). `revoke all` sobre la tabla quita además los grants por columna.
revoke all on kaze.procesos, kaze.aprobacion_solicitudes, kaze.aprobacion_personas, kaze.aprobacion_intentos
  from authenticated, anon, public;
-- procesos: leer y borrar la fila; insert/update solo de estas columnas. numero_asis y numero_tobe
-- NO: solo los cambian funciones del servidor. id y created_by tampoco se reescriben.
grant select, delete on kaze.procesos to authenticated;
grant insert (id, client_id, project_id, prefijo, documento, rev, ultimo_guardado, created_by, updated_by) on kaze.procesos to authenticated;
grant update (client_id, project_id, prefijo, documento, rev, ultimo_guardado, updated_by) on kaze.procesos to authenticated;
-- solicitudes y personas: solo lectura. aprobacion_intentos: nada.
grant select on kaze.aprobacion_solicitudes, kaze.aprobacion_personas to authenticated;
-- El servidor (funciones SQL con la clave de servicio) escribe en las cuatro.
grant all on kaze.procesos, kaze.aprobacion_solicitudes, kaze.aprobacion_personas, kaze.aprobacion_intentos
  to service_role;

-- ─── Vista de la lista de procesos (§4.1) ───────────────────────────────────
-- Una fila por proceso, sin el documento, con sus estados derivados (§6.2): de las solicitudes del
-- número ACTUAL de cada versión manda la de ronda más alta; revision → revision, cambios → cambios,
-- aprobada → aprobado; retirada o ninguna → borrador. estado_tobe es null si no hay To-Be. Así la
-- lista no baja TODAS las solicitudes para derivarlos en TS (el techo de 1000 filas lo alcanzarían
-- las solicitudes mucho antes que los procesos). (proceso, version, numero, ronda) es único: sin empates.
-- security_invoker: corre con los permisos y la RLS de quien consulta (un no miembro ve 0 filas),
-- no con los del dueño de la vista.
create view kaze.procesos_lista with (security_invoker = true) as
select p.id, p.nombre, p.codigo, p.prefijo, p.client_id, c.nombre as cliente, p.project_id, pr.code as a3,
       p.numero_asis, p.numero_tobe, p.updated_at,
       case sa.estado when 'revision' then 'revision' when 'cambios' then 'cambios' when 'aprobada' then 'aprobado'
                      else 'borrador' end as estado_asis,
       case when p.numero_tobe is null then null
            else case st.estado when 'revision' then 'revision' when 'cambios' then 'cambios' when 'aprobada' then 'aprobado'
                                else 'borrador' end
       end as estado_tobe,
       exists (select 1 from kaze.aprobacion_solicitudes s where s.proceso_id = p.id) as tiene_solicitudes
  from kaze.procesos p
  left join kaze.clients c on c.id = p.client_id
  left join kaze.projects pr on pr.id = p.project_id
  left join lateral (select s.estado from kaze.aprobacion_solicitudes s
                      where s.proceso_id = p.id and s.version = 'asis' and s.numero = p.numero_asis
                      order by s.ronda desc limit 1) sa on true
  left join lateral (select s.estado from kaze.aprobacion_solicitudes s
                      where s.proceso_id = p.id and s.version = 'tobe' and s.numero = p.numero_tobe
                      order by s.ronda desc limit 1) st on true;
-- Los alter default privileges de 20260920000002 también cubren vistas (insert/update/delete a
-- authenticated): se parte de cero y solo se concede la lectura. Nada a anon.
revoke all on kaze.procesos_lista from authenticated, anon, public, service_role;
grant select on kaze.procesos_lista to authenticated, service_role;
