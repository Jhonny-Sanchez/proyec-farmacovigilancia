-- ============================================================
-- Prueba transaccional (ROLLBACK) para public.append_evento_ia_cas
--
-- Alcance seguro:
--   - Se ejecuta dentro de BEGIN ... ROLLBACK.
--   - Inserta únicamente el registro sintético 'ERR-TEST-CAS-ROLLBACK-0001'.
--   - No modifica ni elimina filas reales existentes.
--
-- Cómo ejecutar en Supabase SQL Editor:
--   Pegar todo el archivo y pulsar Run. Al finalizar hace ROLLBACK.
-- ============================================================

begin;

insert into public.registros_error (
  id_registro,
  fecha_registro,
  hora_registro,
  usuario_registro,
  nombre_paciente,
  apellidos_paciente,
  numero_documento,
  eps,
  medico,
  tipo_error,
  origen_formula,
  observaciones,
  estado_actual,
  historial_estados,
  historia_clinica
)
values (
  'ERR-TEST-CAS-ROLLBACK-0001',
  '2026-12-10',
  '12:00:00',
  'test_sql',
  'SINTETICO',
  'PRUEBA_CAS',
  '0000000000',
  'EPS_PRUEBA',
  'MEDICO_PRUEBA',
  'Sin definir',
  'Sala de Quimioterapia',
  'Observación original intacta',
  'ENTREGADO_QF',
  '[]'::jsonb,
  '[{"id_documento":"DOC-TEST-1","nombre_archivo":"hc_sintetica.pdf","tamano":"10 KB","fecha_carga":"2026-12-10","cargado_por":"test_sql","url":"privado/hc.pdf"}]'::jsonb
);

do $$
declare
  v_count integer;
  v_res record;
  v_obs text;
  v_hc jsonb;
  v_estado text;
  v_nullable text;
  v_err_code text;
  v_evento_spoof jsonb := jsonb_build_object(
    'estado', 'CERRADO',
    'fecha', '2026-12-10',
    'hora', '12:01:00',
    'usuario', 'qf_prueba',
    'tipo_evento', 'evaluacion_ia',
    'evaluacion_ia', jsonb_build_object(
      'version', 1,
      'estado_ia', 'pendiente_revision',
      'origen', 'analisis_manual',
      'documentos_fingerprint', 'fp_test_1',
      'puntaje', null,
      'alerta_qf', false,
      'fecha_evento', '2026-12-10',
      'hora_evento', '12:01:00',
      'usuario_evento', 'qf_prueba'
    )
  );
  v_evento_2 jsonb := jsonb_build_object(
    'estado', 'REGISTRADO',
    'fecha', '2026-12-10',
    'hora', '12:02:00',
    'usuario', 'qf_prueba',
    'tipo_evento', 'evaluacion_ia',
    'evaluacion_ia', jsonb_build_object(
      'version', 1,
      'estado_ia', 'evaluado_sin_senal',
      'origen', 'evaluacion_qf',
      'documentos_fingerprint', 'fp_test_1',
      'puntaje', 0.123456,
      'alerta_qf', false,
      'fecha_evento', '2026-12-10',
      'hora_evento', '12:02:00',
      'usuario_evento', 'qf_prueba'
    )
  );
begin
  -- 1. CAS mismatch: null esperado contra '[]' almacenado -> 0 filas y sin escritura
  select count(*) into v_count
    from public.append_evento_ia_cas('ERR-TEST-CAS-ROLLBACK-0001', null, v_evento_spoof);
  if v_count <> 0 then
    raise exception 'Fallo prueba 1: null vs [] devolvió % filas', v_count;
  end if;

  -- 2. Append válido desde '[]'::jsonb con estado cliente falsificado -> servidor estampa estado_actual real
  select * into v_res
    from public.append_evento_ia_cas('ERR-TEST-CAS-ROLLBACK-0001', '[]'::jsonb, v_evento_spoof);
  if v_res.id_registro <> 'ERR-TEST-CAS-ROLLBACK-0001'
     or v_res.estado_actual <> 'ENTREGADO_QF'
     or jsonb_array_length(v_res.historial_estados) <> 1
     or (v_res.historial_estados -> 0 ->> 'estado') <> 'ENTREGADO_QF' then
    raise exception 'Fallo prueba 2: append válido o estampado de estado_actual incorrecto';
  end if;

  -- 3. Verifica preservación de observaciones, historia_clinica y estado_actual
  select r.observaciones, r.historia_clinica, r.estado_actual
    into v_obs, v_hc, v_estado
    from public.registros_error r
   where r.id_registro = 'ERR-TEST-CAS-ROLLBACK-0001';
  if v_obs <> 'Observación original intacta'
     or jsonb_array_length(v_hc) <> 1
     or v_estado <> 'ENTREGADO_QF' then
    raise exception 'Fallo prueba 3: la RPC alteró columnas fuera de historial_estados';
  end if;

  -- 4. CAS obsoleto ('[]'::jsonb cuando ya hay 1 evento) -> 0 filas
  select count(*) into v_count
    from public.append_evento_ia_cas('ERR-TEST-CAS-ROLLBACK-0001', '[]'::jsonb, v_evento_2);
  if v_count <> 0 then
    raise exception 'Fallo prueba 4: CAS obsoleto devolvió % filas', v_count;
  end if;

  -- 5. Segundo append con el historial esperado exacto -> longitud 2 (append-only)
  select * into v_res
    from public.append_evento_ia_cas('ERR-TEST-CAS-ROLLBACK-0001', v_res.historial_estados, v_evento_2);
  if jsonb_array_length(v_res.historial_estados) <> 2
     or (v_res.historial_estados -> 1 ->> 'estado') <> 'ENTREGADO_QF' then
    raise exception 'Fallo prueba 5: append-only no conservó eventos previos';
  end if;

  -- 6. Si la columna admite NULL en este entorno, comprobar también SQL NULL -> append
  select c.is_nullable into v_nullable
    from information_schema.columns c
   where c.table_schema = 'public'
     and c.table_name = 'registros_error'
     and c.column_name = 'historial_estados';
  if v_nullable = 'YES' then
    update public.registros_error
       set historial_estados = null
     where id_registro = 'ERR-TEST-CAS-ROLLBACK-0001';

    select count(*) into v_count
      from public.append_evento_ia_cas('ERR-TEST-CAS-ROLLBACK-0001', '[]'::jsonb, v_evento_spoof);
    if v_count <> 0 then
      raise exception 'Fallo prueba 6a: [] contra SQL NULL devolvió % filas', v_count;
    end if;

    select * into v_res
      from public.append_evento_ia_cas('ERR-TEST-CAS-ROLLBACK-0001', null, v_evento_spoof);
    if jsonb_array_length(v_res.historial_estados) <> 1 then
      raise exception 'Fallo prueba 6b: append sobre SQL NULL falló';
    end if;
  end if;

  -- 7. Validaciones controladas (22023)
  begin
    perform * from public.append_evento_ia_cas('', '[]'::jsonb, v_evento_spoof);
    raise exception 'Fallo prueba 7a: id vacío debió fallar';
  exception when sqlstate '22023' then
    get stacked diagnostics v_err_code = returned_sqlstate;
  end;

  begin
    perform * from public.append_evento_ia_cas('ERR-TEST-CAS-ROLLBACK-0001', '{}'::jsonb, v_evento_spoof);
    raise exception 'Fallo prueba 7b: historial esperado objeto debió fallar';
  exception when sqlstate '22023' then
    get stacked diagnostics v_err_code = returned_sqlstate;
  end;

  begin
    perform * from public.append_evento_ia_cas(
      'ERR-TEST-CAS-ROLLBACK-0001',
      '[]'::jsonb,
      '{"tipo_evento":"transicion"}'::jsonb
    );
    raise exception 'Fallo prueba 7c: evento sin evaluacion_ia debió fallar';
  exception when sqlstate '22023' then
    get stacked diagnostics v_err_code = returned_sqlstate;
  end;

  raise notice 'TODAS LAS PRUEBAS ROLLBACK DE append_evento_ia_cas SUPERADAS (nullable=%).', v_nullable;
end $$;

rollback;
