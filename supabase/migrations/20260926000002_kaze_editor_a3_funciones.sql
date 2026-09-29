-- 20260926000002_kaze_editor_a3_funciones.sql — Escrituras del Editor A3 (spec §4).
-- Todas: plpgsql, security invoker (el RLS de es_miembro() decide, como en todo lo demás) y search_path
-- fijo. Se llaman con .rpc() desde el cliente de SESIÓN: a propósito distinto de las funciones de
-- aprobación de Captura, que solo ejecuta service_role. Un autenticado sin fila en kaze.profiles (CMS,
-- HUB) no ve el proyecto: recibe P0002 (KZ001 en plan_cambiar_cierre, que no ve la acción).

-- Pasos 1–5: escribe SOLO la clave de su paso en projects.a3_content, con control optimista por rev.
-- En el paso 5, además, sincroniza actions (§4.3). La guardia de retiro se evalúa ANTES de escribir:
-- en plpgsql devolver un valor no deshace lo ya escrito.
create or replace function kaze.a3_guardar_paso(
  p_project_id uuid, p_paso smallint, p_contenido jsonb,
  p_rev_esperado integer, p_guardado_id uuid, p_tiene_contenido boolean,
  p_motivo text default null, p_autorizo text default null
) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare
  v_clave text := case p_paso when 1 then 'contexto' when 2 then 'actual' when 3 then 'meta'
                              when 4 then 'analisis' when 5 then 'contramedidas' end;
  v_rev integer;
  v_ultimo uuid;
  v_estado text;
  v_deseadas text[];
  v_altas text[];
  v_base boolean := false;
  v_bloqueo text;
  v_cm text;
  v_titulo text;
  v_code text;
  v_action_id uuid;
  -- Mismo recorte que plan_cambiar_cierre (§4.5).
  v_motivo text := btrim(p_motivo, E' \t\n\r\u00A0');
  v_autorizo text := btrim(p_autorizo, E' \t\n\r\u00A0');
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
    if v_ultimo = p_guardado_id then
      return jsonb_build_object('resultado', 'ok', 'rev', v_rev, 'estado', v_estado);
    end if;
    return jsonb_build_object('resultado', 'conflicto', 'rev', v_rev,
      'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
  end if;

  if p_paso = 5 then
    -- Contramedidas con al menos una propuesta al plan. MISMA regla que contramedidasAlPlan en
    -- lib/a3/pick.ts: alPlan solo si es exactamente true, cm solo C1–C5, propuestas no-arreglo = vacío.
    -- Nota para cuando el RLS sea por cliente: estos exists corren con el RLS del invocador, mientras que
    -- la cascada y el unique(code) corren como dueño de la tabla.
    select coalesce(array_agg(distinct x ->> 'cm'), '{}') into v_deseadas
      from jsonb_array_elements(case when jsonb_typeof(p_contenido -> 'propuestas') = 'array'
                                     then p_contenido -> 'propuestas' else '[]'::jsonb end) as x
      where (x -> 'alPlan') = 'true'::jsonb
        and x ->> 'cm' in ('C1', 'C2', 'C3', 'C4', 'C5');

    -- Bloquea SOLO las acciones que se van a retirar (una actividad o nota que llegue a la vez espera a
    -- este commit y luego falla limpia); las que se quedan no frenan a nadie en cada autoguardado.
    perform 1 from kaze.actions
      where project_id = p_project_id and contramedida is not null
        and not (contramedida = any (v_deseadas))
      order by id
      for update;

    -- Con el plan completo (línea base, paso 6 done) no se retira ninguna acción (decisión del usuario,
    -- 2026-09-26): hay que reabrir el paso 6. Agregar sí se puede, pero queda registrado (ver abajo).
    v_base := exists (select 1 from kaze.a3_pasos where project_id = p_project_id and paso = 6 and estado = 'done');
    if v_base then
      select a.contramedida into v_bloqueo
        from kaze.actions a
        where a.project_id = p_project_id and a.contramedida is not null
          and not (a.contramedida = any (v_deseadas))
        order by a.contramedida
        limit 1;
      if v_bloqueo is not null then
        return jsonb_build_object('resultado', 'bloqueado', 'contramedida', v_bloqueo,
          'motivo', 'El plan está completo (línea base): reabre el Paso 6 para retirar ' || v_bloqueo || '.',
          'rev', v_rev,
          'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
      end if;
    end if;

    -- Guardia: solo se retira una acción intacta (estado todo, sin notas, actividades ni cambios).
    -- Responsable, fechas y peso NO cuentan: antes de la línea base esa planificación se puede
    -- descartar (la UI del paso 5 pide confirmación).
    select a.contramedida into v_bloqueo
      from kaze.actions a
      where a.project_id = p_project_id and a.contramedida is not null
        and not (a.contramedida = any (v_deseadas))
        and (coalesce(a.estado, 'todo') <> 'todo'
             or exists (select 1 from kaze.action_notes n where n.action_id = a.id)
             or exists (select 1 from kaze.actividades t where t.action_id = a.id)
             -- Solo los cambios de FECHA son trabajo: la fila 'alta' es el acta de su propia entrada
             -- al plan (§4.3), y si la acción se retira se va con ella en cascada.
             or exists (select 1 from kaze.cambios_plan c where c.action_id = a.id and c.tipo = 'fecha'))
      order by a.contramedida
      limit 1;
    if v_bloqueo is not null then
      -- rev y contenido leídos bajo el mismo bloqueo, como en conflicto: el editor vuelve a esta versión
      -- sin una segunda lectura que pudiera mezclar contenido y rev de momentos distintos.
      return jsonb_build_object('resultado', 'bloqueado', 'contramedida', v_bloqueo,
        'motivo', v_bloqueo || ' ya tiene trabajo; no se puede retirar del plan',
        'rev', v_rev,
        'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
    end if;

    -- Con línea base, una contramedida que ENTRA al plan se permite pero se registra (decisión del
    -- usuario, 2026-09-28): sin motivo ni quién autorizó no se escribe nada y el editor los pide.
    if v_base then
      select coalesce(array_agg(cm order by cm), '{}') into v_altas
        from unnest(v_deseadas) as cm
        where not exists (select 1 from kaze.actions a
                          where a.project_id = p_project_id and a.contramedida = cm);
      if array_length(v_altas, 1) is not null
         and (coalesce(v_motivo, '') = '' or coalesce(v_autorizo, '') = '') then
        return jsonb_build_object('resultado', 'falta_motivo', 'contramedidas', to_jsonb(v_altas),
          'rev', v_rev,
          'contenido', (select a3_content -> v_clave from kaze.projects where id = p_project_id));
      end if;
    end if;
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

  if p_paso = 5 then
    foreach v_cm in array v_deseadas loop
      -- El título manda desde el paso 5 (§4.3). Solo cuenta si es texto (como normalizarContramedidas), con
      -- el mismo recorte que tituloContramedida en lib/a3/pick.ts: espacios, tabuladores, saltos y NBSP
      -- (escrito \u00A0 para que se vea: la base es UTF8, en local y en la alojada).
      v_titulo := coalesce(
        nullif(btrim(case when jsonb_typeof(p_contenido -> 'titulos' -> v_cm) = 'string'
                          then p_contenido -> 'titulos' ->> v_cm end, E' \t\n\r\u00A0'), ''),
        'Contramedida ' || v_cm);
      if exists (select 1 from kaze.actions where project_id = p_project_id and contramedida = v_cm) then
        update kaze.actions set titulo = v_titulo
          where project_id = p_project_id and contramedida = v_cm and titulo is distinct from v_titulo;
      else
        loop
          v_code := 'AC-' || nextval('kaze.actions_code_seq');
          exit when not exists (select 1 from kaze.actions where code = v_code);
        end loop;
        insert into kaze.actions (code, project_id, titulo, estado, contramedida)
          values (v_code, p_project_id, v_titulo, 'todo', v_cm)
          returning id into v_action_id;
        -- Con línea base, el alta va al control de cambios en la misma transacción (§4.3).
        if v_base then
          insert into kaze.cambios_plan (action_id, tipo, motivo, autorizo, autor_id)
            values (v_action_id, 'alta', v_motivo, v_autorizo, auth.uid());
        end if;
      end if;
    end loop;

    -- La guardia de arriba ya garantizó que todas las que se borran están intactas.
    delete from kaze.actions
      where project_id = p_project_id and contramedida is not null
        and not (contramedida = any (v_deseadas));
  end if;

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

revoke execute on function kaze.a3_guardar_paso(uuid, smallint, jsonb, integer, uuid, boolean, text, text) from public, anon;
revoke execute on function kaze.a3_tocar_paso(uuid, smallint) from public, anon;
revoke execute on function kaze.a3_marcar_paso(uuid, smallint, boolean) from public, anon;
grant execute on function kaze.a3_guardar_paso(uuid, smallint, jsonb, integer, uuid, boolean, text, text) to authenticated, service_role;
grant execute on function kaze.a3_tocar_paso(uuid, smallint) to authenticated, service_role;
grant execute on function kaze.a3_marcar_paso(uuid, smallint, boolean) to authenticated, service_role;

-- Paso 6: cambia la fecha de cierre de una acción (vence) o de una actividad (fin). Con el paso 6 done
-- (plan = línea base), cambiar una fecha existente exige motivo y quién autorizó, y queda en
-- cambios_plan en la misma transacción (§4.5). Poner la primera fecha nunca cuenta como cambio.
-- Motivo y autorizo, con el mismo recorte que los títulos del paso 5 (§4.3): espacios, tabuladores,
-- saltos y NBSP. El ok devuelve 'anterior', la fecha leída bajo el bloqueo: con él arma la UI la fila
-- del Control de cambios, aunque otra persona haya movido la fecha mientras tanto.
create or replace function kaze.plan_cambiar_cierre(
  p_action_id uuid, p_fin date default null, p_actividad_id uuid default null,
  p_motivo text default null, p_autorizo text default null
) returns jsonb
  language plpgsql security invoker set search_path = kaze, pg_temp
as $$
declare
  v_project uuid;
  v_anterior date;
  v_base boolean;
  v_registrado boolean := false;
  v_motivo text := btrim(p_motivo, E' \t\n\r\u00A0');
  v_autorizo text := btrim(p_autorizo, E' \t\n\r\u00A0');
begin
  -- for no key update (como el proyecto en a3_guardar_paso): aquí no cambia ninguna clave, y así no se
  -- frenan los insert de actividades, notas o cambios de la acción (su FK toma key share). El retiro
  -- desde el paso 5 (for update) y el borrado de una actividad sí esperan a este commit, y viceversa.
  -- Orden fijo acción → actividad, el mismo del borrado en cascada: sin interbloqueos.
  select project_id, vence into v_project, v_anterior from kaze.actions where id = p_action_id for no key update;
  if not found then raise exception 'acción no encontrada' using errcode = 'KZ001'; end if;

  if p_actividad_id is not null then
    select fin into v_anterior from kaze.actividades
      where id = p_actividad_id and action_id = p_action_id for no key update;
    if not found then raise exception 'actividad no encontrada' using errcode = 'KZ001'; end if;
  end if;

  v_base := exists (select 1 from kaze.a3_pasos where project_id = v_project and paso = 6 and estado = 'done');

  if v_base and v_anterior is not null and p_fin is distinct from v_anterior then
    if p_fin is null then
      return jsonb_build_object('resultado', 'fecha_requerida', 'fin', v_anterior);
    end if;
    if coalesce(v_motivo, '') = '' or coalesce(v_autorizo, '') = '' then
      return jsonb_build_object('resultado', 'falta_motivo', 'fin', v_anterior);
    end if;
    insert into kaze.cambios_plan (action_id, actividad_id, fin_anterior, fin_nuevo, motivo, autorizo, autor_id)
      values (p_action_id, p_actividad_id, v_anterior, p_fin, v_motivo, v_autorizo, auth.uid());
    v_registrado := true;
  end if;

  if p_actividad_id is null then
    update kaze.actions set vence = p_fin where id = p_action_id;
  else
    update kaze.actividades set fin = p_fin where id = p_actividad_id;
  end if;

  return jsonb_build_object('resultado', 'ok', 'fin', p_fin, 'registrado', v_registrado, 'anterior', v_anterior);
end $$;

revoke execute on function kaze.plan_cambiar_cierre(uuid, date, uuid, text, text) from public, anon;
grant execute on function kaze.plan_cambiar_cierre(uuid, date, uuid, text, text) to authenticated, service_role;
