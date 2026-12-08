-- 20261207120000_kaze_captura_correos.sql — Correos automáticos de la aprobación (§6.8, Task 7.6b).
--
-- Una fila por correo que el ESTADO de una solicitud debe (una invitación por persona, el aviso de
-- cambios, el de aprobación, el de los informados). El despachador (lib/correo/despachar.ts, con la
-- clave de servicio) calcula lo debido, reclama cada clave aquí justo antes de mandarla y anota el
-- resultado. La fila es la memoria del envío: lo enviado no sale dos veces sin forzar.
--
-- La clave de idempotencia del proveedor es solicitud/clave/intentos. Por eso:
--   · un error o forzar suben `intentos` (un envío nuevo de verdad);
--   · un reclamo vencido (el proceso murió entre reclamar y anotar) se reclama CON EL MISMO intento: si el
--     correo sí salió, el proveedor devuelve la respuesta original en vez de mandarlo otra vez.
-- Nada guarda direcciones, códigos ni tokens: salen de aprobacion_personas / la solicitud al mandar. El
-- error es solo un código (nunca el cuerpo de la respuesta del proveedor).

create table kaze.aprobacion_correos (
  id            uuid primary key default gen_random_uuid(),
  solicitud_id  uuid not null references kaze.aprobacion_solicitudes(id) on delete cascade,
  clave         text not null check (clave ~ '^(invitacion:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|cambios|aprobada|informados)$'),
  -- Solo las invitaciones son de una persona, y su clave la nombra.
  persona_id    uuid references kaze.aprobacion_personas(id) on delete cascade,
  estado        text not null default 'reclamado' check (estado in ('reclamado', 'enviado', 'error')),
  error         text check (error in ('config', 'limite', 'rechazado', 'red')),
  intentos      integer not null default 1 check (intentos > 0),
  proveedor_id  text check (length(proveedor_id) <= 200),
  reclamado_at  timestamptz not null default now(),
  enviado_at    timestamptz,
  unique (solicitud_id, clave),
  check ((clave like 'invitacion:%') = (persona_id is not null)),
  check (persona_id is null or clave = 'invitacion:' || persona_id::text),
  check ((estado = 'error') = (error is not null)),
  check (estado <> 'enviado' or enviado_at is not null)
);
-- El cascade desde aprobacion_personas (la búsqueda por solicitud la cubre el unique).
create index on kaze.aprobacion_correos (persona_id);

-- ─── RLS y grants ───────────────────────────────────────────────────────────
-- Los miembros leen (el panel de la pestaña Aprobación); nadie con sesión escribe: solo el servidor con la
-- clave de servicio. Se parte de cero por lo mismo que en 20260924000001 (los alter default privileges de
-- 20260920000002 dan escritura a authenticated sobre toda tabla nueva de kaze).
alter table kaze.aprobacion_correos enable row level security;
create policy "miembros_select" on kaze.aprobacion_correos for select to authenticated using (kaze.es_miembro());
revoke all on kaze.aprobacion_correos from authenticated, anon, public;
grant select on kaze.aprobacion_correos to authenticated;
grant all on kaze.aprobacion_correos to service_role;

-- ─── El reclamo ─────────────────────────────────────────────────────────────
-- Devuelve {id, intentos, reclamado_at} si quien llama ganó el derecho a mandar esa clave AHORA, null si no
-- (ya enviada sin forzar, reclamada hace menos de 5 min, o el estado de la solicitud no la debe), o
-- {error: 'invalido' | 'no_existe'}. Atómico: con varios a la vez, el insert ... on conflict deja pasar a
-- uno solo y los demás esperan su commit y encuentran la fila reclamada.
--   · reclamado hace < 5 min → null, aunque se fuerce (alguien lo está mandando).
--   · reclamado hace ≥ 5 min → se reclama con el MISMO intento (misma clave de idempotencia).
--   · error → se reclama con el intento siguiente y el error se borra (sin forzar: reintentar es lo debido).
--   · enviado → null; forzando, el intento siguiente (enviado_at queda: la última vez que salió).
-- El estado manda también aquí (defensa en profundidad; el despachador ya lo calcula): una invitación solo
-- en revisión, a una persona pendiente de una etapa abierta; el aviso de cambios solo en cambios; los de
-- aprobación solo en aprobada. No bloquea la solicitud (ver la invariante de 20260924000002: nada toma un
-- bloqueo de clave sobre ella; el insert solo la lee con el FOR KEY SHARE de la FK).
create function kaze.aprobacion_correo_reclamar(p_solicitud uuid, p_clave text, p_persona uuid, p_forzar boolean)
returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_estado text; v_per kaze.aprobacion_personas; v_fila kaze.aprobacion_correos;
begin
  -- Forma, antes de tocar nada (cada null con su `is null`: un null no entra a un `if x <> y`).
  if p_solicitud is null or p_clave is null or p_forzar is null
     or p_clave !~ '^(invitacion:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|cambios|aprobada|informados)$'
     or (p_clave like 'invitacion:%') <> (p_persona is not null)
     or (p_persona is not null and p_clave <> 'invitacion:' || p_persona::text) then
    return jsonb_build_object('error', 'invalido');
  end if;

  select estado into v_estado from kaze.aprobacion_solicitudes where id = p_solicitud;
  if v_estado is null then return jsonb_build_object('error', 'no_existe'); end if;

  if p_persona is not null then
    select * into v_per from kaze.aprobacion_personas where id = p_persona and solicitud_id = p_solicitud;
    if v_per.id is null then return jsonb_build_object('error', 'invalido'); end if;
    if v_estado <> 'revision' or v_per.decision <> 'pendiente' then return null; end if;
    if v_per.etapa = 'final' and exists (select 1 from kaze.aprobacion_personas
        where solicitud_id = p_solicitud and etapa = 'vobo' and decision <> 'aprobado') then
      return null;
    end if;
  elsif p_clave = 'cambios' then
    if v_estado <> 'cambios' then return null; end if;
  elsif v_estado <> 'aprobada' then
    return null;
  end if;

  insert into kaze.aprobacion_correos (solicitud_id, clave, persona_id)
    values (p_solicitud, p_clave, p_persona)
    on conflict (solicitud_id, clave) do nothing
    returning * into v_fila;
  if v_fila.id is not null then
    return jsonb_build_object('id', v_fila.id, 'intentos', v_fila.intentos, 'reclamado_at', v_fila.reclamado_at);
  end if;

  select * into v_fila from kaze.aprobacion_correos where solicitud_id = p_solicitud and clave = p_clave for update;
  if v_fila.estado = 'reclamado' then
    if v_fila.reclamado_at > now() - interval '5 minutes' then return null; end if;
    update kaze.aprobacion_correos set reclamado_at = now() where id = v_fila.id returning * into v_fila;
  elsif v_fila.estado = 'error' or (v_fila.estado = 'enviado' and p_forzar) then
    update kaze.aprobacion_correos
      set estado = 'reclamado', error = null, intentos = intentos + 1, reclamado_at = now()
      where id = v_fila.id returning * into v_fila;
  else
    return null;
  end if;
  return jsonb_build_object('id', v_fila.id, 'intentos', v_fila.intentos, 'reclamado_at', v_fila.reclamado_at);
end $$;

-- Como las demás de la aprobación: no espera un bloqueo más de 2 s, y solo service_role la ejecuta (los
-- alter default privileges darían EXECUTE a authenticated, y el esquema kaze está expuesto).
alter function kaze.aprobacion_correo_reclamar(uuid, text, uuid, boolean) set lock_timeout = '2s';
revoke execute on function kaze.aprobacion_correo_reclamar(uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function kaze.aprobacion_correo_reclamar(uuid, text, uuid, boolean) to service_role;
