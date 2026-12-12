-- 20261208120000_kaze_captura_correos_reintentos.sql — Correos automáticos de la aprobación (§6.8, Task 7.6b,
-- fix round 1). Solo cambia kaze.aprobacion_correo_reclamar (20261207120000); la tabla queda igual.
--
-- La clave de idempotencia del proveedor sigue siendo solicitud/clave/intentos. Lo que cambia es CUÁNDO sube `intentos`:
--   · tras un error DUDOSO (`red`: tiempo agotado, corte, 5xx o un 409 de una petición con la misma clave aún en curso;
--     el proveedor pudo haberlo aceptado) o un 429 (`limite`: no lo aceptó), el reintento —automático o forzado— usa el
--     MISMO intento: si el correo sí salió, el proveedor devuelve la respuesta original en vez de mandarlo otra vez
--     (antes subía y podía duplicarlo: C-M1/A-M1);
--   · tras un rechazo SEGURO (`rechazado`: 400/422, un destinatario no válido, o un 409 por reusar la clave con OTRO
--     cuerpo —Task 7.8, 7.8-M2—; `config`: 401/403 o sin configurar: no salió), sube: reusar la vieja repetiría el
--     rechazo guardado (con el 409, hasta que el proveedor la olvidara, ~24 h);
--   · forzar lo ya enviado («Reenviar») sube, pero solo si salió hace más de un minuto: si no, devuelve
--     { error: 'espera' } sin tocar la fila (un miembro no puede mandarlo en bucle: A-M2). El minuto se cuenta desde
--     reclamado_at (el now() de la base al reclamar ese envío), no desde enviado_at, que escribe el reloj del servidor de
--     la app: con más de un minuto de desfase entre los dos relojes, el enfriamiento desaparecía o se alargaba (Task 7.8,
--     7.6b-N4). Un envío se anota a lo sumo ~8 s después de reclamarse.
-- Un reclamo en curso (< 5 min) sigue sin tomarse, ni forzando; uno vencido, con el mismo intento.
create or replace function kaze.aprobacion_correo_reclamar(p_solicitud uuid, p_clave text, p_persona uuid, p_forzar boolean)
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
  elsif v_fila.estado = 'error' then
    update kaze.aprobacion_correos
      set estado = 'reclamado', error = null, reclamado_at = now(),
          intentos = intentos + (case when v_fila.error in ('rechazado', 'config') then 1 else 0 end)
      where id = v_fila.id returning * into v_fila;
  elsif v_fila.estado = 'enviado' and p_forzar then
    if v_fila.reclamado_at > now() - interval '1 minute' then return jsonb_build_object('error', 'espera'); end if;
    update kaze.aprobacion_correos
      set estado = 'reclamado', error = null, intentos = intentos + 1, reclamado_at = now()
      where id = v_fila.id returning * into v_fila;
  else
    return null;
  end if;
  return jsonb_build_object('id', v_fila.id, 'intentos', v_fila.intentos, 'reclamado_at', v_fila.reclamado_at);
end $$;

-- Lo mismo que en 20261207120000 (create or replace conserva los permisos; se repite para que esta migración se lea
-- sola): no espera un bloqueo más de 2 s, y solo service_role la ejecuta.
alter function kaze.aprobacion_correo_reclamar(uuid, text, uuid, boolean) set lock_timeout = '2s';
revoke execute on function kaze.aprobacion_correo_reclamar(uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function kaze.aprobacion_correo_reclamar(uuid, text, uuid, boolean) to service_role;
