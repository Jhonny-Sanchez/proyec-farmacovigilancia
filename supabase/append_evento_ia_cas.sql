-- ============================================================
-- Migración: RPC atómica CAS para append de evaluación IA en historial_estados
--
-- Problema que resuelve:
--   Evita enviar historial_estados completo en query params GET/PATCH
--   (.eq('historial_estados', JSON.stringify(...))), lo cual provocaba
--   "Warp: Request headers too large" con expedientes de historial extenso.
--
-- Uso:
--   Ejecutar en Supabase -> SQL Editor -> Run (idempotente).
--   No desactiva RLS, no otorga permisos nuevos de tabla y no usa SECURITY DEFINER.
-- ============================================================

create or replace function public.append_evento_ia_cas(
  p_id_registro text,
  p_historial_esperado jsonb,
  p_nuevo_evento jsonb
)
returns table (
  id_registro text,
  estado_actual text,
  historial_estados jsonb
)
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_reg record;
  v_evento_final jsonb;
  v_nuevo_historial jsonb;
begin
  if p_id_registro is null or pg_catalog.btrim(p_id_registro) = '' then
    raise exception 'Identificador de registro inválido para guardado de evaluación IA.'
      using errcode = '22023';
  end if;

  if p_historial_esperado is not null
     and pg_catalog.jsonb_typeof(p_historial_esperado) <> 'array' then
    raise exception 'El historial esperado debe ser un arreglo JSON o NULL.'
      using errcode = '22023';
  end if;

  if p_nuevo_evento is null
     or pg_catalog.jsonb_typeof(p_nuevo_evento) <> 'object'
     or coalesce(p_nuevo_evento ->> 'tipo_evento', '') <> 'evaluacion_ia'
     or not (p_nuevo_evento ? 'evaluacion_ia')
     or pg_catalog.jsonb_typeof(p_nuevo_evento -> 'evaluacion_ia') <> 'object' then
    raise exception 'El nuevo evento debe ser un objeto JSON con tipo_evento="evaluacion_ia" y metadatos evaluacion_ia.'
      using errcode = '22023';
  end if;

  -- Leer y bloquear únicamente la fila visible según RLS vigente
  select r.id_registro, r.estado_actual, r.historial_estados
    into v_reg
    from public.registros_error r
   where r.id_registro = p_id_registro
     for update;

  if not found then
    return;
  end if;

  if v_reg.historial_estados is not null
     and pg_catalog.jsonb_typeof(v_reg.historial_estados) <> 'array' then
    raise exception 'El historial almacenado en el registro no tiene formato arreglo JSON ni NULL.'
      using errcode = '22023';
  end if;

  -- CAS estricto: distingue SQL NULL vs [] y devuelve 0 filas si hubo cambio concurrente
  if v_reg.historial_estados is distinct from p_historial_esperado then
    return;
  end if;

  -- Estampar el estado_actual real de la fila bloqueada y anexar solo un evento
  v_evento_final := p_nuevo_evento || pg_catalog.jsonb_build_object(
    'estado', v_reg.estado_actual,
    'tipo_evento', 'evaluacion_ia'
  );

  v_nuevo_historial := coalesce(v_reg.historial_estados, '[]'::jsonb)
    || pg_catalog.jsonb_build_array(v_evento_final);

  return query
  update public.registros_error r
     set historial_estados = v_nuevo_historial
   where r.id_registro = v_reg.id_registro
     and r.historial_estados is not distinct from p_historial_esperado
  returning r.id_registro, r.estado_actual, r.historial_estados;
end;
$$;

revoke all on function public.append_evento_ia_cas(text, jsonb, jsonb) from public;
grant execute on function public.append_evento_ia_cas(text, jsonb, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
