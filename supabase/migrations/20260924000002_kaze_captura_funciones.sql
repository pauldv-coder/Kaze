-- 20260924000002_kaze_captura_funciones.sql — Escrituras de la aprobación y del número de versión (§4.2).
-- Todas: security invoker, search_path fijo, bloqueo (for update) de la fila que protegen y validación
-- BAJO ese bloqueo. Solo service_role las ejecuta; los alter default privileges de 20260920000002 dan
-- EXECUTE a authenticated y el esquema kaze está expuesto: sin el revoke, cualquier autenticado del
-- ecosistema (CMS, HUB) podría llamarlas por RPC.
--
-- Argumentos: un null no se cuela por un `if x <> y` / `if x not in (...)` (la condición da null y
-- plpgsql no entra al if). Por eso cada argumento se valida con su `is null` explícito ANTES de
-- compararlo, y lo que no depende del estado de la base se valida antes de tomar el bloqueo.
-- Los errores de forma (que solo puede provocar un servidor con un bug) devuelven 'invalido' en vez
-- de romper con una excepción del insert o de un cast.

create function kaze.aprobacion_enviar(
  p_proceso uuid, p_version text, p_rev integer, p_con_vobo boolean, p_token text,
  p_fotografia jsonb, p_svg text, p_remitente_nombre text, p_remitente_correo text,
  p_enviada_por uuid, p_personas jsonb
) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_rev int; v_num int; v_ronda int; v_sol uuid;
begin
  if p_version is null or p_version not in ('asis', 'tobe') or p_rev is null or p_con_vobo is null
     or p_token is null or p_token !~ '^[A-Za-z0-9_-]{32}$'          -- = TOKEN_RE (lib/aprobar/hash.ts)
     or p_fotografia is null or jsonb_typeof(p_fotografia) <> 'object'
     or coalesce(trim(p_remitente_nombre), '') = '' or coalesce(trim(p_remitente_correo), '') = ''
     or p_personas is null or jsonb_typeof(p_personas) <> 'array' then
    return jsonb_build_object('error', 'invalido');
  end if;
  -- Cada persona es un objeto completo: etapa válida, orden y contacto_num enteros, nombre y código
  -- no vacíos, y codigo_hash con forma de sha256 en hex (aprobacion_identificar busca por él).
  if exists (select 1 from jsonb_array_elements(p_personas) x
             where jsonb_typeof(x) <> 'object'
                or coalesce(x->>'etapa', '') not in ('vobo', 'final')
                or jsonb_typeof(x->'orden') is distinct from 'number'
                or coalesce(x->>'orden', '') !~ '^[0-9]{1,9}$'
                or jsonb_typeof(x->'contacto_num') is distinct from 'number'
                or coalesce(x->>'contacto_num', '') !~ '^[0-9]{1,9}$'
                or jsonb_typeof(x->'nombre') is distinct from 'string' or trim(x->>'nombre') = ''
                or jsonb_typeof(x->'codigo') is distinct from 'string' or trim(x->>'codigo') = ''
                or jsonb_typeof(x->'codigo_hash') is distinct from 'string'
                or coalesce(x->>'codigo_hash', '') !~ '^[0-9a-f]{64}$') then
    return jsonb_build_object('error', 'invalido');
  end if;
  -- Sin visto bueno no viaja nadie de la etapa vobo (personasDeSeleccion no los manda): si llegaran,
  -- aprobacion_registrar exigiría su visto bueno a una solicitud marcada con_vobo = false.
  if not p_con_vobo and exists (select 1 from jsonb_array_elements(p_personas) x where x->>'etapa' = 'vobo') then
    return jsonb_build_object('error', 'invalido');
  end if;

  select rev, case p_version when 'asis' then numero_asis else numero_tobe end
    into v_rev, v_num from kaze.procesos where id = p_proceso for update;
  if not found then return jsonb_build_object('error', 'no_existe'); end if;
  if v_num is null then return jsonb_build_object('error', 'sin_version'); end if;
  if v_rev <> p_rev then return jsonb_build_object('error', 'rev', 'rev', v_rev); end if;
  if exists (select 1 from kaze.aprobacion_solicitudes
             where proceso_id = p_proceso and version = p_version and estado = 'revision') then
    return jsonb_build_object('error', 'abierta');
  end if;
  -- Una versión aprobada está bloqueada (§5.4) y solo se prepara el envío desde borrador o cambios
  -- (§6.1): otra ronda sobre el mismo número la sacaría de `aprobado` (el estado se deriva de la ronda
  -- más alta, §6.2) y, retirada después, dejaría editar lo que ya se aprobó con ese número.
  if exists (select 1 from kaze.aprobacion_solicitudes
             where proceso_id = p_proceso and version = p_version and numero = v_num and estado = 'aprobada') then
    return jsonb_build_object('error', 'aprobada');
  end if;
  if not exists (select 1 from jsonb_array_elements(p_personas) x where x->>'etapa' = 'final') then
    return jsonb_build_object('error', 'sin_final');
  end if;
  if p_con_vobo and not exists (select 1 from jsonb_array_elements(p_personas) x where x->>'etapa' = 'vobo') then
    return jsonb_build_object('error', 'vobo_vacio');
  end if;
  -- Una persona por contacto (unique (solicitud_id, contacto_num)) y un código por persona: con dos
  -- personas del mismo codigo_hash, aprobacion_identificar elegiría una al azar.
  if exists (select 1 from jsonb_array_elements(p_personas) x
             group by (x->>'contacto_num')::int having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(p_personas) x
                group by x->>'codigo_hash' having count(*) > 1) then
    return jsonb_build_object('error', 'repetidos');
  end if;

  select coalesce(max(ronda), 0) + 1 into v_ronda from kaze.aprobacion_solicitudes
    where proceso_id = p_proceso and version = p_version and numero = v_num;

  insert into kaze.aprobacion_solicitudes (proceso_id, version, numero, ronda, enlace_token, con_vobo,
      fotografia, diagrama_svg, remitente_nombre, remitente_correo, enviada_por)
    values (p_proceso, p_version, v_num, v_ronda, p_token, p_con_vobo, p_fotografia, p_svg,
      p_remitente_nombre, p_remitente_correo, p_enviada_por)
    returning id into v_sol;

  insert into kaze.aprobacion_personas (solicitud_id, etapa, orden, contacto_num, nombre, cargo, area, correo, codigo, codigo_hash)
    select v_sol, x.etapa, x.orden, x.contacto_num, x.nombre, x.cargo, x.area, x.correo, x.codigo, x.codigo_hash
    from jsonb_to_recordset(p_personas) as x(etapa text, orden int, contacto_num int, nombre text, cargo text,
      area text, correo text, codigo text, codigo_hash text);

  update kaze.procesos set rev = rev + 1 where id = p_proceso returning rev into v_rev;
  return jsonb_build_object('solicitud', v_sol, 'ronda', v_ronda, 'numero', v_num, 'rev', v_rev);
end $$;

create function kaze.aprobacion_identificar(p_token text, p_codigo_hash text, p_ip_hash text) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_sol uuid; v_estado text; v_ip int; v_total int; v_per kaze.aprobacion_personas;
begin
  -- Sin ip_hash no hay intento que registrar (la columna es not null).
  if p_codigo_hash is null or coalesce(p_ip_hash, '') = '' then return jsonb_build_object('error', 'invalido'); end if;
  select id, estado into v_sol, v_estado from kaze.aprobacion_solicitudes where enlace_token = p_token for update;
  if v_sol is null then return jsonb_build_object('error', 'enlace'); end if;
  if v_estado <> 'revision' then return jsonb_build_object('error', 'cerrada', 'estado', v_estado); end if;

  -- Ventanas deslizantes de 15 min: 10 fallidos por IP, 50 por solicitud (§6.5).
  select count(*) filter (where ip_hash = p_ip_hash), count(*) into v_ip, v_total
    from kaze.aprobacion_intentos
    where solicitud_id = v_sol and not ok and created_at > now() - interval '15 minutes';
  if v_ip >= 10 or v_total >= 50 then return jsonb_build_object('error', 'intentos'); end if;

  select * into v_per from kaze.aprobacion_personas where solicitud_id = v_sol and codigo_hash = p_codigo_hash;
  insert into kaze.aprobacion_intentos (solicitud_id, ip_hash, ok) values (v_sol, p_ip_hash, v_per.id is not null);
  if v_per.id is null then return jsonb_build_object('error', 'codigo'); end if;
  return jsonb_build_object('solicitud', v_sol, 'persona', v_per.id);
end $$;

create function kaze.aprobacion_registrar(
  p_solicitud uuid, p_persona uuid, p_decision text, p_comentario text, p_via text,
  p_registrada_por uuid, p_fecha timestamptz
) returns text
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_estado text; v_per kaze.aprobacion_personas; v_nuevo text;
begin
  select estado into v_estado from kaze.aprobacion_solicitudes where id = p_solicitud for update;
  if v_estado is null then return 'no_existe'; end if;
  if v_estado <> 'revision' then return 'cerrada'; end if;
  select * into v_per from kaze.aprobacion_personas where id = p_persona and solicitud_id = p_solicitud;
  if v_per.id is null then return 'persona'; end if;
  if v_per.decision <> 'pendiente' then return 'ya_respondio'; end if;
  -- Por el enlace responde la persona, ahora y sin registrador; a mano, siempre queda quién lo registró.
  if p_decision is null or p_decision not in ('aprobado', 'cambios')
     or p_via is null or p_via not in ('enlace', 'manual')
     or (p_via = 'enlace' and (p_fecha is not null or p_registrada_por is not null))
     or (p_via = 'manual' and p_registrada_por is null) then
    return 'invalido';
  end if;
  if p_decision = 'cambios' and length(trim(coalesce(p_comentario, ''))) = 0 then return 'comentario'; end if;
  if length(coalesce(p_comentario, '')) > 4000 then return 'comentario_largo'; end if;
  if v_per.etapa = 'final' and exists (select 1 from kaze.aprobacion_personas
      where solicitud_id = p_solicitud and etapa = 'vobo' and decision <> 'aprobado') then
    return 'etapa';
  end if;

  update kaze.aprobacion_personas
    set decision = p_decision, comentario = nullif(trim(coalesce(p_comentario, '')), ''),
        respondida_at = coalesce(p_fecha, now()), via = p_via, registrada_por = p_registrada_por
    where id = p_persona;

  if p_decision = 'cambios' then v_nuevo := 'cambios';
  elsif not exists (select 1 from kaze.aprobacion_personas where solicitud_id = p_solicitud and decision <> 'aprobado') then
    v_nuevo := 'aprobada';
  end if;
  if v_nuevo is not null then
    update kaze.aprobacion_solicitudes set estado = v_nuevo, cerrada_at = now() where id = p_solicitud;
  end if;
  return 'ok';
end $$;

create function kaze.aprobacion_retirar(p_solicitud uuid) returns text
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_estado text;
begin
  select estado into v_estado from kaze.aprobacion_solicitudes where id = p_solicitud for update;
  if v_estado is null then return 'no_existe'; end if;
  if v_estado <> 'revision' then return 'no_abierta'; end if;
  update kaze.aprobacion_solicitudes set estado = 'retirada', cerrada_at = now() where id = p_solicitud;
  return 'ok';
end $$;

-- p_documento: solo para crear el To-Be (el servidor lo arma con crearTobe sobre el documento guardado).
create function kaze.crear_version_siguiente(p_proceso uuid, p_version text, p_rev integer, p_documento jsonb)
returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_rev int; v_asis int; v_tobe int; v_estado text;
begin
  -- Antes de todo: sin esta guardia, p_version null caía hasta el final y subía el rev y el número
  -- del To-Be sin retirar su solicitud abierta; y p_rev null se saltaba la comparación de rev.
  if p_version is null or p_version not in ('asis', 'tobe') or p_rev is null then
    return jsonb_build_object('error', 'invalido');
  end if;
  select rev, numero_asis, numero_tobe into v_rev, v_asis, v_tobe from kaze.procesos where id = p_proceso for update;
  if not found then return jsonb_build_object('error', 'no_existe'); end if;
  if v_rev <> p_rev then return jsonb_build_object('error', 'rev', 'rev', v_rev); end if;
  if p_version = 'tobe' and v_tobe is null then
    if p_documento is null or jsonb_typeof(p_documento) <> 'object'
       or jsonb_typeof(p_documento->'versiones'->'tobe') is distinct from 'object' then
      return jsonb_build_object('error', 'documento');
    end if;
    update kaze.procesos set numero_tobe = 1, documento = p_documento, rev = rev + 1 where id = p_proceso returning rev into v_rev;
    return jsonb_build_object('numero', 1, 'rev', v_rev);
  end if;
  -- La versión siguiente solo se crea desde `revision` o `aprobado` («Crear As-Is v2 para editar»,
  -- como en el prototipo, §5.7). Estado derivado (§6.2): la solicitud de ronda más alta del número
  -- actual; sin solicitud, o retirada, es borrador. Se bloquea también esa solicitud: registrar y
  -- retirar la bloquean a ella (no al proceso), y sin este `for update` un retiro concurrente la
  -- dejaría en borrador entre la lectura y el cambio de número.
  select estado into v_estado from kaze.aprobacion_solicitudes
    where proceso_id = p_proceso and version = p_version
      and numero = case p_version when 'asis' then v_asis else v_tobe end
    order by ronda desc limit 1 for update;
  if v_estado is null or v_estado not in ('revision', 'aprobada') then
    return jsonb_build_object('error', 'estado');
  end if;
  update kaze.aprobacion_solicitudes set estado = 'retirada', cerrada_at = now()
    where proceso_id = p_proceso and version = p_version and estado = 'revision';
  if p_version = 'asis' then
    update kaze.procesos set numero_asis = numero_asis + 1, rev = rev + 1 where id = p_proceso returning rev, numero_asis into v_rev, v_asis;
    return jsonb_build_object('numero', v_asis, 'rev', v_rev);
  end if;
  update kaze.procesos set numero_tobe = numero_tobe + 1, rev = rev + 1 where id = p_proceso returning rev, numero_tobe into v_rev, v_tobe;
  return jsonb_build_object('numero', v_tobe, 'rev', v_rev);
end $$;

revoke execute on function
  kaze.aprobacion_enviar(uuid, text, integer, boolean, text, jsonb, text, text, text, uuid, jsonb),
  kaze.aprobacion_identificar(text, text, text),
  kaze.aprobacion_registrar(uuid, uuid, text, text, text, uuid, timestamptz),
  kaze.aprobacion_retirar(uuid),
  kaze.crear_version_siguiente(uuid, text, integer, jsonb)
  from public, anon, authenticated;
grant execute on function
  kaze.aprobacion_enviar(uuid, text, integer, boolean, text, jsonb, text, text, text, uuid, jsonb),
  kaze.aprobacion_identificar(text, text, text),
  kaze.aprobacion_registrar(uuid, uuid, text, text, text, uuid, timestamptz),
  kaze.aprobacion_retirar(uuid),
  kaze.crear_version_siguiente(uuid, text, integer, jsonb)
  to service_role;
