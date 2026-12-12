-- 20260924000002_kaze_captura_funciones.sql — Escrituras de la aprobación y del número de versión (§4.2).
-- Todas: security invoker y search_path fijo. Las que cambian la solicitud o el proceso los bloquean y
-- validan BAJO ese bloqueo: el proceso con `for update`; la solicitud con `for no key update`, que
-- excluye a las demás que la cambian pero no al FOR KEY SHARE con que la FK de aprobacion_intentos la
-- lee (grabar un intento fallido no espera a nadie; ninguna cambia la clave de una solicitud).
-- aprobacion_identificar solo lee la solicitud y serializa sus intentos con un advisory lock por
-- proceso. Solo service_role las ejecuta; los alter default privileges de 20260920000002 dan EXECUTE a
-- authenticated y el esquema kaze está expuesto: sin el revoke, cualquier autenticado del ecosistema
-- (CMS, HUB) podría llamarlas por RPC.
--
-- Argumentos: un null no se cuela por un `if x <> y` / `if x not in (...)` (la condición da null y
-- plpgsql no entra al if). Por eso cada argumento se valida con su `is null` explícito ANTES de
-- compararlo, y lo que no depende del estado de la base se valida antes de tomar el bloqueo.
-- Los errores de forma (que solo puede provocar un servidor con un bug) devuelven 'invalido' en vez
-- de romper con una excepción del insert, de un cast, de una FK o de un unique.
--
-- Toda función que sube procesos.rev pone también ultimo_guardado = null (§5.3). guardarProceso toma
-- un guardado como reintento propio solo si ultimo_guardado es su guardadoId; sin esta limpieza, el
-- reintento de un guardado que entró ANTES de un envío o de una versión nueva respondería ok con el
-- rev nuevo, y el editor seguiría sin saber que la versión quedó bloqueada o que el documento cambió.

create function kaze.aprobacion_enviar(
  p_proceso uuid, p_version text, p_rev integer, p_con_vobo boolean, p_token text,
  p_fotografia jsonb, p_svg text, p_remitente_nombre text, p_remitente_correo text,
  p_enviada_por uuid, p_personas jsonb
) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_rev int; v_num int; v_ronda int; v_sol uuid;
begin
  -- Forma y tamaño (§6.5: SVG y fotografía hasta 2 MB). Cada término que puede dar null va junto a
  -- otro que da true cuando el argumento es null, así que el `or` nunca queda en null.
  if p_version is null or p_version not in ('asis', 'tobe') or p_rev is null or p_con_vobo is null
     or p_token is null or p_token !~ '^[A-Za-z0-9_-]{32}$'          -- = TOKEN_RE (lib/aprobar/hash.ts)
     or jsonb_typeof(p_fotografia) is distinct from 'object' or pg_column_size(p_fotografia) > 2097152
     or coalesce(octet_length(p_svg), 0) > 2097152
     or coalesce(trim(p_remitente_nombre), '') = '' or length(p_remitente_nombre) > 200
     or coalesce(trim(p_remitente_correo), '') = '' or length(p_remitente_correo) > 320
     or jsonb_typeof(p_personas) is distinct from 'array' then
    return jsonb_build_object('error', 'invalido');
  end if;
  if jsonb_array_length(p_personas) not between 1 and 100 then return jsonb_build_object('error', 'invalido'); end if;
  -- Cada persona, un objeto completo y acotado. codigo_hash se RECALCULA aquí y debe coincidir con el
  -- recibido (= normalizarCodigo + hashCodigo de lib/aprobar/hash.ts, para códigos ASCII): identificar
  -- busca por él, así que no puede discrepar del código que viaja en el correo. `is not true` atrapa
  -- tanto el false como el null de un campo ausente.
  if exists (select 1 from jsonb_array_elements(p_personas) x
             where (jsonb_typeof(x) = 'object'
                    and coalesce(x->>'etapa', '') in ('vobo', 'final')
                    and jsonb_typeof(x->'orden') = 'number' and x->>'orden' ~ '^[0-9]{1,9}$'
                    and jsonb_typeof(x->'contacto_num') = 'number' and x->>'contacto_num' ~ '^[0-9]{1,9}$'
                    and jsonb_typeof(x->'nombre') = 'string' and trim(x->>'nombre') <> '' and length(x->>'nombre') <= 200
                    and coalesce(jsonb_typeof(x->'cargo'), 'null') in ('null', 'string') and coalesce(length(x->>'cargo'), 0) <= 200
                    and coalesce(jsonb_typeof(x->'area'), 'null') in ('null', 'string') and coalesce(length(x->>'area'), 0) <= 200
                    and coalesce(jsonb_typeof(x->'correo'), 'null') in ('null', 'string') and coalesce(length(x->>'correo'), 0) <= 320
                    and jsonb_typeof(x->'codigo') = 'string' and length(x->>'codigo') <= 40
                    and regexp_replace(upper(x->>'codigo'), '[^A-Z0-9]', '', 'g') <> ''
                    and x->>'codigo_hash' = encode(sha256(convert_to(
                          regexp_replace(upper(x->>'codigo'), '[^A-Z0-9]', '', 'g'), 'UTF8')), 'hex')
                   ) is not true) then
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
  -- Una persona por contacto y un código por persona (unique (solicitud_id, contacto_num) y
  -- (solicitud_id, codigo_hash)): con dos personas del mismo hash, identificar elegiría una al azar.
  if exists (select 1 from jsonb_array_elements(p_personas) x
             group by (x->>'contacto_num')::int having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(p_personas) x
                group by x->>'codigo_hash' having count(*) > 1) then
    return jsonb_build_object('error', 'repetidos');
  end if;
  -- Lo que chocaría con la FK del remitente o con el unique del token: invalido, no una excepción.
  if (p_enviada_por is not null and not exists (select 1 from kaze.profiles where id = p_enviada_por))
     or exists (select 1 from kaze.aprobacion_solicitudes where enlace_token = p_token) then
    return jsonb_build_object('error', 'invalido');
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

  update kaze.procesos set rev = rev + 1, ultimo_guardado = null where id = p_proceso returning rev into v_rev;
  return jsonb_build_object('solicitud', v_sol, 'ronda', v_ronda, 'numero', v_num, 'rev', v_rev);
end $$;

create function kaze.aprobacion_identificar(p_token text, p_codigo_hash text, p_ip_hash text) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_sol uuid; v_estado text; v_proceso uuid; v_ip int; v_total int; v_per uuid;
begin
  -- Sin ip_hash no hay intento que registrar (la columna es not null).
  if p_codigo_hash is null or coalesce(p_ip_hash, '') = '' then return jsonb_build_object('error', 'invalido'); end if;
  -- Sin `for update`: identificar no cambia la solicitud. Bloquearla hacía esperar (hasta el lock_timeout)
  -- a quien escribe su código mientras otro responde o el analista retira, sin proteger nada: el conteo y
  -- el insert de intentos los serializa el advisory lock de abajo, y aprobacion_registrar revalida estado,
  -- etapa y persona bajo su propio bloqueo. Un estado leído justo antes de un retiro solo deja entrar a
  -- una página que, al releer, ya no muestra nada.
  select id, estado, proceso_id into v_sol, v_estado, v_proceso
    from kaze.aprobacion_solicitudes where enlace_token = p_token;
  if v_sol is null then return jsonb_build_object('error', 'enlace'); end if;
  if v_estado <> 'revision' then return jsonb_build_object('error', 'cerrada', 'estado', v_estado); end if;

  -- Ventanas deslizantes de 15 min POR PROCESO: 10 fallidos por IP, 50 en total (§6.5). Las solicitudes
  -- abiertas de un proceso (As-Is y To-Be) comparten personas y códigos: repartir los intentos entre
  -- ellas no debe duplicar el cupo. Un advisory lock por proceso serializa conteo e insert: sin él, dos
  -- intentos a la vez contarían lo mismo y pasarían los dos del tope.
  perform pg_advisory_xact_lock(hashtextextended(v_proceso::text, 0));
  select count(*) filter (where i.ip_hash = p_ip_hash), count(*) into v_ip, v_total
    from kaze.aprobacion_intentos i join kaze.aprobacion_solicitudes s on s.id = i.solicitud_id
    where s.proceso_id = v_proceso and not i.ok and i.created_at > now() - interval '15 minutes';
  -- Rechazado por el límite: no se graba (no alarga la ventana).
  if v_ip >= 10 or v_total >= 50 then return jsonb_build_object('error', 'intentos'); end if;

  select id into v_per from kaze.aprobacion_personas where solicitud_id = v_sol and codigo_hash = p_codigo_hash;
  if v_per is null then
    -- Solo los fallidos se graban: son los que cuentan, y un acierto no necesita dejar ip_hash.
    -- Su FK lee la solicitud con FOR KEY SHARE, compatible con el for no key update de registrar, retirar
    -- y crear_version_siguiente: no los espera. Solo esperaría un bloqueo de clave (un for update directo
    -- o un delete de la solicitud), acotado por el lock_timeout; mientras tanto retendría el advisory lock
    -- y los demás intentos del proceso, también los aciertos, esperarían detrás.
    insert into kaze.aprobacion_intentos (solicitud_id, ip_hash, ok) values (v_sol, p_ip_hash, false);
    return jsonb_build_object('error', 'codigo');
  end if;
  return jsonb_build_object('solicitud', v_sol, 'persona', v_per);
end $$;

create function kaze.aprobacion_registrar(
  p_solicitud uuid, p_persona uuid, p_decision text, p_comentario text, p_via text,
  p_registrada_por uuid, p_fecha timestamptz
) returns text
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_estado text; v_enviada timestamptz; v_per kaze.aprobacion_personas; v_nuevo text;
        v_dia date; v_ultimo_vobo timestamptz;
begin
  -- for no key update: excluye a otro registro, al retiro y a la versión siguiente, no a la FK de los
  -- intentos (ver la cabecera).
  select estado, enviada_at into v_estado, v_enviada from kaze.aprobacion_solicitudes where id = p_solicitud for no key update;
  if v_estado is null then return 'no_existe'; end if;
  if v_estado <> 'revision' then return 'cerrada'; end if;
  select * into v_per from kaze.aprobacion_personas where id = p_persona and solicitud_id = p_solicitud;
  if v_per.id is null then return 'persona'; end if;
  if v_per.decision <> 'pendiente' then return 'ya_respondio'; end if;
  -- Por el enlace responde la persona, ahora y sin registrador; a mano, siempre queda quién lo registró
  -- (y debe existir en profiles: invalido, no la excepción de la FK).
  if p_decision is null or p_decision not in ('aprobado', 'cambios')
     or p_via is null or p_via not in ('enlace', 'manual')
     or (p_via = 'enlace' and (p_fecha is not null or p_registrada_por is not null))
     or (p_via = 'manual' and (p_registrada_por is null
                               or not exists (select 1 from kaze.profiles where id = p_registrada_por))) then
    return 'invalido';
  end if;
  if p_decision = 'cambios' and length(trim(coalesce(p_comentario, ''))) = 0 then return 'comentario'; end if;
  if length(coalesce(p_comentario, '')) > 4000 then return 'comentario_largo'; end if;
  if v_per.etapa = 'final' and exists (select 1 from kaze.aprobacion_personas
      where solicitud_id = p_solicitud and etapa = 'vobo' and decision <> 'aprobado') then
    return 'etapa';
  end if;
  -- Fecha declarada del registro a mano (solo llega por 'manual'), por DÍA de Bogotá: no antes del día
  -- del envío, no después de hoy y, para la etapa final, no antes del día del último visto bueno.
  if p_fecha is not null then
    if not isfinite(p_fecha) then return 'fecha'; end if;
    v_dia := (p_fecha at time zone 'America/Bogota')::date;
    if v_dia < (v_enviada at time zone 'America/Bogota')::date
       or v_dia > (now() at time zone 'America/Bogota')::date then
      return 'fecha';
    end if;
    if v_per.etapa = 'final' then
      select max(respondida_at) into v_ultimo_vobo from kaze.aprobacion_personas
        where solicitud_id = p_solicitud and etapa = 'vobo';
      if v_dia < (v_ultimo_vobo at time zone 'America/Bogota')::date then return 'fecha'; end if;
    end if;
  end if;

  update kaze.aprobacion_personas
    set decision = p_decision, comentario = nullif(trim(coalesce(p_comentario, '')), ''),
        respondida_at = coalesce(p_fecha, now()), via = p_via, registrada_por = p_registrada_por,
        registrada_at = now()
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
  select estado into v_estado from kaze.aprobacion_solicitudes where id = p_solicitud for no key update;
  if v_estado is null then return 'no_existe'; end if;
  if v_estado <> 'revision' then return 'no_abierta'; end if;
  update kaze.aprobacion_solicitudes set estado = 'retirada', cerrada_at = now() where id = p_solicitud;
  return 'ok';
end $$;

-- p_tobe: solo para crear el To-Be. Es el MODELO To-Be (el servidor lo arma con crearTobe sobre el
-- As-Is guardado; el rev garantiza que ese As-Is no cambió) y se escribe solo en versiones.tobe.
create function kaze.crear_version_siguiente(p_proceso uuid, p_version text, p_rev integer, p_tobe jsonb)
returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_rev int; v_asis int; v_tobe int; v_versiones text; v_estado text;
begin
  -- Antes de todo: sin esta guardia, p_version null caía hasta el final y subía el rev y el número
  -- del To-Be sin retirar su solicitud abierta; y p_rev null se saltaba la comparación de rev.
  if p_version is null or p_version not in ('asis', 'tobe') or p_rev is null then
    return jsonb_build_object('error', 'invalido');
  end if;
  select rev, numero_asis, numero_tobe, jsonb_typeof(documento->'versiones')
    into v_rev, v_asis, v_tobe, v_versiones from kaze.procesos where id = p_proceso for update;
  if not found then return jsonb_build_object('error', 'no_existe'); end if;
  if v_rev <> p_rev then return jsonb_build_object('error', 'rev', 'rev', v_rev); end if;
  if p_version = 'tobe' and v_tobe is null then
    -- Nunca reescribe el resto del documento (As-Is, nombre, código). Sin `versiones` en el documento,
    -- jsonb_set no escribiría nada y sin error: el To-Be quedaría numerado y vacío. También 'documento'.
    if jsonb_typeof(p_tobe) is distinct from 'object' or v_versiones is distinct from 'object' then
      return jsonb_build_object('error', 'documento');
    end if;
    update kaze.procesos set numero_tobe = 1, documento = jsonb_set(documento, '{versiones,tobe}', p_tobe), rev = rev + 1,
        ultimo_guardado = null
      where id = p_proceso returning rev into v_rev;
    return jsonb_build_object('numero', 1, 'rev', v_rev);
  end if;
  -- La versión siguiente solo se crea desde `revision` o `aprobado` («Crear As-Is v2 para editar»,
  -- como en el prototipo, §5.7). Estado derivado (§6.2): la solicitud de ronda más alta del número
  -- actual; sin solicitud, o retirada, es borrador. Se bloquea también esa solicitud (for no key update,
  -- como registrar y retirar, que la bloquean a ella y no al proceso): sin este bloqueo, un retiro
  -- concurrente la dejaría en borrador entre la lectura y el cambio de número.
  select estado into v_estado from kaze.aprobacion_solicitudes
    where proceso_id = p_proceso and version = p_version
      and numero = case p_version when 'asis' then v_asis else v_tobe end
    order by ronda desc limit 1 for no key update;
  if v_estado is null or v_estado not in ('revision', 'aprobada') then
    return jsonb_build_object('error', 'estado');
  end if;
  update kaze.aprobacion_solicitudes set estado = 'retirada', cerrada_at = now()
    where proceso_id = p_proceso and version = p_version and estado = 'revision';
  if p_version = 'asis' then
    update kaze.procesos set numero_asis = numero_asis + 1, rev = rev + 1, ultimo_guardado = null
      where id = p_proceso returning rev, numero_asis into v_rev, v_asis;
    return jsonb_build_object('numero', v_asis, 'rev', v_rev);
  end if;
  update kaze.procesos set numero_tobe = numero_tobe + 1, rev = rev + 1, ultimo_guardado = null
    where id = p_proceso returning rev, numero_tobe into v_rev, v_tobe;
  return jsonb_build_object('numero', v_tobe, 'rev', v_rev);
end $$;

-- La página pública, el registro y el retiro no esperan un bloqueo más de 2 s: mejor un error (55P03) que
-- una petición colgada (el authenticator de PostgREST trae lock_timeout = 8s). identificar no bloquea la
-- solicitud, pero puede esperar el advisory lock de su proceso y, al grabar un fallido, la FK si alguien
-- tiene la solicitud con un bloqueo de clave. retirar bloquea la solicitud como registrar (fix round 1 de
-- la 7.2–7.4, A-M8). enviar y crear_version_siguiente bloquean el proceso (for update): tampoco esperan
-- más (revisión de seguridad de la 7.8, 7.3); la capa lanza y la acción devuelve su genérico.
alter function kaze.aprobacion_enviar(uuid, text, integer, boolean, text, jsonb, text, text, text, uuid, jsonb) set lock_timeout = '2s';
alter function kaze.aprobacion_identificar(text, text, text) set lock_timeout = '2s';
alter function kaze.aprobacion_registrar(uuid, uuid, text, text, text, uuid, timestamptz) set lock_timeout = '2s';
alter function kaze.aprobacion_retirar(uuid) set lock_timeout = '2s';
alter function kaze.crear_version_siguiente(uuid, text, integer, jsonb) set lock_timeout = '2s';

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
