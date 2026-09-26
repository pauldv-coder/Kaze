-- 20260926000002_kaze_editor_a3_funciones.sql — Escrituras del Editor A3 (spec §4).
-- Todas: plpgsql, security invoker (el RLS de es_miembro() decide, como en todo lo demás) y search_path
-- fijo. Se llaman con .rpc() desde el cliente de SESIÓN: a propósito distinto de las funciones de
-- aprobación de Captura, que solo ejecuta service_role. Un autenticado sin fila en kaze.profiles (CMS,
-- HUB) no ve el proyecto y recibe P0002.

-- Pasos 1–5: escribe SOLO la clave de su paso en projects.a3_content, con control optimista por rev.
create or replace function kaze.a3_guardar_paso(
  p_project_id uuid, p_paso smallint, p_contenido jsonb,
  p_rev_esperado integer, p_guardado_id uuid, p_tiene_contenido boolean
) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare
  v_clave text := case p_paso when 1 then 'contexto' when 2 then 'actual' when 3 then 'meta'
                              when 4 then 'analisis' when 5 then 'contramedidas' end;
  v_rev integer;
  v_ultimo uuid;
  v_estado text;
begin
  if v_clave is null then
    raise exception 'el paso % no guarda en a3_content', p_paso using errcode = '22023';
  end if;
  if p_contenido is null then
    raise exception 'contenido nulo' using errcode = '22004';
  end if;

  -- for no key update (no for update): serializa los guardados del proyecto sin bloquear los insert de
  -- tablas hijas (su FK toma key share). Con for update, un a3_tocar_paso simultáneo se interbloqueaba.
  perform 1 from kaze.projects where id = p_project_id for no key update;
  if not found then raise exception 'proyecto no encontrado' using errcode = 'P0002'; end if;

  select rev, ultimo_guardado, estado into v_rev, v_ultimo, v_estado
    from kaze.a3_pasos where project_id = p_project_id and paso = p_paso;
  v_rev := coalesce(v_rev, 0);
  v_estado := coalesce(v_estado, 'todo');

  if v_rev is distinct from p_rev_esperado then
    -- Reintento de un guardado que ya había entrado (se perdió la respuesta): éxito sin reescribir.
    -- Contrato: un mismo guardado_id lleva siempre el mismo contenido (lo garantiza la cola del editor,
    -- que reintenta el MISMO documento con el MISMO id); aquí no se puede comprobar.
    if v_ultimo = p_guardado_id then
      return jsonb_build_object('resultado', 'ok', 'rev', v_rev, 'estado', v_estado);
    end if;
    return jsonb_build_object('resultado', 'conflicto', 'rev', v_rev,
      'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
  end if;

  update kaze.projects set a3_content = jsonb_set(a3_content, array[v_clave], p_contenido, true)
    where id = p_project_id;

  insert into kaze.a3_pasos as a (project_id, paso, estado, rev, ultimo_guardado, updated_at, updated_by)
    values (p_project_id, p_paso, case when p_tiene_contenido then 'wip' else 'todo' end,
            1, p_guardado_id, now(), auth.uid())
  on conflict (project_id, paso) do update set
    rev = a.rev + 1,
    ultimo_guardado = excluded.ultimo_guardado,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by,
    estado = case when a.estado = 'todo' and p_tiene_contenido then 'wip' else a.estado end
  returning a.rev, a.estado into v_rev, v_estado;

  return jsonb_build_object('resultado', 'ok', 'rev', v_rev, 'estado', v_estado);
end $$;

-- Toda escritura de fila desde un paso lo pasa a wip si estaba en todo. Nunca degrada un done (§4.4).
create or replace function kaze.a3_tocar_paso(p_project_id uuid, p_paso smallint) returns text
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare v_estado text;
begin
  if p_paso is null or p_paso not between 1 and 7 then
    raise exception 'paso inválido: %', p_paso using errcode = '22023';
  end if;
  perform 1 from kaze.projects where id = p_project_id;
  if not found then raise exception 'proyecto no encontrado' using errcode = 'P0002'; end if;

  insert into kaze.a3_pasos as a (project_id, paso, estado, updated_at, updated_by)
    values (p_project_id, p_paso, 'wip', now(), auth.uid())
  on conflict (project_id, paso) do update set estado = 'wip', updated_at = now(), updated_by = auth.uid()
    where a.estado = 'todo';

  select estado into v_estado from kaze.a3_pasos where project_id = p_project_id and paso = p_paso;
  return v_estado;
end $$;

-- Marcar/reabrir un paso y recalcular avance_pasos en la misma transacción (§4.6).
create or replace function kaze.a3_marcar_paso(p_project_id uuid, p_paso smallint, p_completo boolean)
returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare
  v_estado text := case when p_completo then 'done' else 'wip' end;
  v_avance integer;
begin
  if p_paso is null or p_paso not between 1 and 7 then
    raise exception 'paso inválido: %', p_paso using errcode = '22023';
  end if;
  if p_completo is null then
    raise exception 'completo nulo' using errcode = '22004';
  end if;
  perform 1 from kaze.projects where id = p_project_id for no key update;
  if not found then raise exception 'proyecto no encontrado' using errcode = 'P0002'; end if;

  insert into kaze.a3_pasos as a (project_id, paso, estado, updated_at, updated_by)
    values (p_project_id, p_paso, v_estado, now(), auth.uid())
  on conflict (project_id, paso) do update set
    estado = excluded.estado, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  select count(*) into v_avance from kaze.a3_pasos where project_id = p_project_id and estado = 'done';
  update kaze.projects set avance_pasos = v_avance where id = p_project_id;

  return jsonb_build_object('estado', v_estado, 'avance_pasos', v_avance);
end $$;

revoke execute on function kaze.a3_guardar_paso(uuid, smallint, jsonb, integer, uuid, boolean) from public, anon;
revoke execute on function kaze.a3_tocar_paso(uuid, smallint) from public, anon;
revoke execute on function kaze.a3_marcar_paso(uuid, smallint, boolean) from public, anon;
grant execute on function kaze.a3_guardar_paso(uuid, smallint, jsonb, integer, uuid, boolean) to authenticated, service_role;
grant execute on function kaze.a3_tocar_paso(uuid, smallint) to authenticated, service_role;
grant execute on function kaze.a3_marcar_paso(uuid, smallint, boolean) to authenticated, service_role;
