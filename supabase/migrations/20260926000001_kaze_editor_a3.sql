-- 20260926000001_kaze_editor_a3.sql — Editor A3: tablas, columnas, RLS, permisos y relleno.
-- Spec: docs/superpowers/specs/2026-09-25-kaze-editor-a3-design.md §3.

-- Paso 6: lo que pide el Gantt, y el vínculo con la contramedida del paso 5 que la creó (§3.3).
-- El unique admite varias nulas: las acciones existentes (sin contramedida) no chocan entre sí.
alter table kaze.actions
  add column inicio date,
  add column peso integer check (peso between 0 and 100),
  add column contramedida text check (contramedida in ('C1','C2','C3','C4','C5')),
  add constraint actions_contramedida_unica unique (project_id, contramedida);

-- a3_content siempre es un objeto: con otro tipo, jsonb_set fallaría en todos los guardados del proyecto.
alter table kaze.projects
  add constraint projects_a3_content_objeto check (jsonb_typeof(a3_content) = 'object');

-- Códigos AC-n de las acciones que crea la sincronización del paso 5. El seed local inserta códigos
-- fijos DESPUÉS de esta migración, así que quien la use salta los que ya existan (§3.3).
create sequence kaze.actions_code_seq;
-- Numeración monótona en producción: arranca tras el mayor AC-n existente (en local la tabla está vacía
-- al migrar y el seed inserta códigos fijos después; el bucle de a3_guardar_paso salta los ocupados).
select setval('kaze.actions_code_seq',
  coalesce((select max(substring(code from 4)::bigint) from kaze.actions where code ~ '^AC-[0-9]{1,18}$'), 0) + 1,
  false);

-- Estado y revisión de cada paso. Fila ausente = 'todo' con rev 0 (§3.3).
create table kaze.a3_pasos (
  project_id      uuid not null references kaze.projects(id) on delete cascade,
  paso            smallint not null check (paso between 1 and 7),
  estado          text not null default 'todo' check (estado in ('todo','wip','done')),
  rev             integer not null default 0 check (rev >= 0),
  ultimo_guardado uuid,
  updated_at      timestamptz not null default now(),
  updated_by      uuid references kaze.profiles(id) on delete set null,
  primary key (project_id, paso)
);

create table kaze.actividades (
  id          uuid primary key default gen_random_uuid(),
  action_id   uuid not null references kaze.actions(id) on delete cascade,
  orden       integer not null,
  nombre      text not null,
  responsable text,                              -- texto libre: «Soporte TI» no es usuario de Kaze
  inicio      date,
  fin         date,
  peso        integer check (peso between 0 and 100),
  created_at  timestamptz not null default now()
);

create table kaze.cambios_plan (                 -- solo inserción (§3.4)
  id            uuid primary key default gen_random_uuid(),
  action_id     uuid not null references kaze.actions(id) on delete cascade,
  actividad_id  uuid references kaze.actividades(id),   -- no action: no se borra una actividad con cambios (spec §3.3)
  tipo          text not null default 'fecha' check (tipo in ('fecha', 'alta')),
  fin_anterior  date,
  fin_nuevo     date,
  motivo        text not null check (length(trim(motivo)) > 0),
  autorizo      text not null check (length(trim(autorizo)) > 0),
  autor_id      uuid references kaze.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  -- 'fecha' lleva las dos fechas (§4.5); 'alta' es una contramedida que entra al plan con línea base
  -- (§4.3): no tiene fechas y siempre es de la acción, nunca de una actividad.
  constraint cambios_plan_forma check (
    case tipo
      when 'fecha' then fin_anterior is not null and fin_nuevo is not null
      when 'alta' then fin_anterior is null and fin_nuevo is null and actividad_id is null
    end)
);

create table kaze.reuniones (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references kaze.projects(id) on delete cascade,
  fecha       date not null,
  tema        text not null,
  notas       text,
  created_by  uuid references kaze.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table kaze.compromisos (
  id          uuid primary key default gen_random_uuid(),
  reunion_id  uuid not null references kaze.reuniones(id) on delete cascade,
  orden       integer not null,
  texto       text not null,
  responsable text,                              -- texto libre
  hecho       boolean not null default false,
  created_at  timestamptz not null default now()
);

create index on kaze.actividades (action_id);
create index on kaze.cambios_plan (action_id);
create index on kaze.cambios_plan (actividad_id);
create index on kaze.reuniones (project_id);
create index on kaze.compromisos (reunion_id);

-- RLS: las mismas policies de miembro que 20260920000002_kaze_rls.sql (su bucle solo cubrió las tablas
-- que existían entonces).
alter table kaze.a3_pasos     enable row level security;
alter table kaze.actividades  enable row level security;
alter table kaze.cambios_plan enable row level security;
alter table kaze.reuniones    enable row level security;
alter table kaze.compromisos  enable row level security;

do $$
declare t text;
begin
  foreach t in array array['a3_pasos','actividades','reuniones','compromisos'] loop
    execute format($f$
      create policy "miembros_select" on kaze.%1$I for select to authenticated using (kaze.es_miembro());
      create policy "miembros_insert" on kaze.%1$I for insert to authenticated with check (kaze.es_miembro());
      create policy "miembros_update" on kaze.%1$I for update to authenticated using (kaze.es_miembro()) with check (kaze.es_miembro());
      create policy "miembros_delete" on kaze.%1$I for delete to authenticated using (kaze.es_miembro());
    $f$, t);
  end loop;
end $$;

create policy "miembros_select" on kaze.cambios_plan for select to authenticated using (kaze.es_miembro());
-- Nadie registra un cambio a nombre de otro: plan_cambiar_cierre ya pone autor_id = auth.uid().
create policy "miembros_insert" on kaze.cambios_plan for insert to authenticated
  with check (kaze.es_miembro() and autor_id = auth.uid());

-- GRANTs explícitos partiendo de cero, como la migración de Captura: los alter default privileges de
-- 20260920000002 dan permisos a authenticated en tablas nuevas y el proyecto compartido expone tablas
-- nuevas solo. cambios_plan queda en select/insert (solo inserción).
revoke all on kaze.a3_pasos, kaze.actividades, kaze.cambios_plan, kaze.reuniones, kaze.compromisos from anon, public, authenticated;
grant select, insert, update, delete on kaze.a3_pasos, kaze.actividades, kaze.reuniones, kaze.compromisos to authenticated;
grant select, insert on kaze.cambios_plan to authenticated;
grant all on kaze.a3_pasos, kaze.actividades, kaze.cambios_plan, kaze.reuniones, kaze.compromisos to service_role;
-- La sincronización del paso 5 corre como el usuario (security invoker) y toma nextval.
revoke all on sequence kaze.actions_code_seq from anon, public;
grant usage, select on sequence kaze.actions_code_seq to authenticated, service_role;

-- Relleno: marca done los pasos 1…avance_pasos de cada proyecto SIN filas en a3_pasos (§3.5).
-- Idempotente. La llama esta migración (producción) y scripts/seed.ts (local).
create function kaze.a3_rellenar_desde_avance() returns integer
  language sql security invoker set search_path = kaze, pg_temp
as $$
  with ins as (
    insert into kaze.a3_pasos (project_id, paso, estado)
    select p.id, g.n, 'done'
    from kaze.projects p cross join generate_series(1, 7) as g(n)
    where g.n <= p.avance_pasos
      and not exists (select 1 from kaze.a3_pasos x where x.project_id = p.id)
    on conflict do nothing
    returning 1
  )
  select count(*)::int from ins
$$;

-- Explícito: el alter default privileges por esquema NO quita el EXECUTE global de PUBLIC.
revoke execute on function kaze.a3_rellenar_desde_avance() from public, anon, authenticated;
grant execute on function kaze.a3_rellenar_desde_avance() to service_role;

select kaze.a3_rellenar_desde_avance();
