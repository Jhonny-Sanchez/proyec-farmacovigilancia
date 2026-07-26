-- ============================================================
-- Registro Farmacovigilancia en Oncología
-- Script de configuración de Supabase: tablas nuevas + RLS
--
-- CÓMO EJECUTARLO:
--   Panel de Supabase → SQL Editor → New query → pegar todo → Run
--   Es idempotente: se puede ejecutar varias veces sin dañar datos.
-- ============================================================

-- ============ 1. TABLAS ============

-- Tabla principal (en instalaciones existentes ya está creada; esto solo
-- aplica al montar el sistema en un proyecto de Supabase nuevo).
create table if not exists registros_error (
  id_registro text primary key,
  fecha_registro text not null,
  hora_registro text not null,
  usuario_registro text not null,
  nombre_paciente text not null,
  apellidos_paciente text not null,
  numero_documento text not null,
  eps text not null,
  medico text not null,
  tipo_error text,
  origen_formula text not null,
  observaciones text,
  estado_actual text not null,
  historial_estados jsonb not null default '[]'::jsonb,
  telefono_fijo text,
  numero_celular text,
  celular_contacto_adicional_1 text,
  celular_contacto_adicional_2 text,
  historia_clinica jsonb not null default '[]'::jsonb,
  politerapia_monoterapia jsonb not null default '[]'::jsonb,
  formula_medica jsonb not null default '[]'::jsonb,
  consentimiento_informado jsonb not null default '[]'::jsonb,
  resultados_laboratorio jsonb not null default '[]'::jsonb,
  resultados_imagenes jsonb not null default '[]'::jsonb,
  autorizacion_eps jsonb not null default '[]'::jsonb,
  otros_documentos jsonb not null default '[]'::jsonb,
  cantidad_ciclos integer,
  dias_administracion text,
  creado_en timestamptz not null default now()
);

create table if not exists usuarios (
  id_usuario text primary key,
  nombre_usuario text not null,
  nombre_completo text not null,
  contrasena text not null,
  rol text not null,
  estado_cuenta text not null,
  fecha_creacion text not null,
  creado_por text not null,
  creado_en timestamptz not null default now()
);

create table if not exists programaciones_citas (
  id_programacion text primary key,
  id_registro text not null,
  nombre_paciente text not null,
  apellidos_paciente text not null,
  numero_documento text not null,
  eps text not null,
  ciclo_actual integer not null,
  dia_aplicacion integer not null,
  fecha_aplicacion text not null,
  hora_aplicacion text,
  telefono_contacto_1 text,
  telefono_contacto_2 text,
  telefono_contacto_3 text,
  medicamento text,
  observaciones text,
  estado_programacion text not null,
  fecha_registro text not null,
  programado_por text not null,
  confirmacion_paciente text,
  motivo_desacuerdo text,
  sms_enviado boolean,
  whatsapp_enviado boolean,
  creado_en timestamptz not null default now()
);

create table if not exists volumenes_formulas (
  id text primary key,
  fecha text not null,
  eps text not null,
  medico text not null,
  cantidad_formulas_validadas integer not null,
  registrado_por text not null,
  creado_en timestamptz not null default now()
);

create table if not exists audit_logs (
  id text primary key,
  fecha text not null,
  hora text not null,
  usuario text not null,
  accion text not null,
  detalle text not null,
  creado_en timestamptz not null default now()
);

create table if not exists medicos (
  nombre text primary key,
  creado_en timestamptz not null default now()
);

create table if not exists tipos_error (
  nombre text primary key,
  creado_en timestamptz not null default now()
);

create table if not exists protocolos (
  nombre text primary key,
  patologia text,                     -- patología / tipo de cáncer
  medicamentos text not null,         -- quimioterapia con su dosis teórica
  premedicacion text,                 -- pre-medicación (dosis / frecuencia)
  frecuencia_aplicacion text not null,
  cantidad_ciclos text not null,      -- texto libre: "8 ciclos, cada 21 días"
  observaciones text,
  creado_por text not null,
  fecha_creacion text not null,
  creado_en timestamptz not null default now()
);

-- ============ 1b. REPARACIONES DE ESQUEMA ============
-- Si alguna tabla fue creada por una versión anterior sin la columna
-- creado_en, se agrega aquí (no afecta a las que ya la tienen).
alter table registros_error add column if not exists creado_en timestamptz not null default now();
alter table usuarios add column if not exists creado_en timestamptz not null default now();
alter table programaciones_citas add column if not exists creado_en timestamptz not null default now();
alter table volumenes_formulas add column if not exists creado_en timestamptz not null default now();
alter table audit_logs add column if not exists creado_en timestamptz not null default now();
alter table medicos add column if not exists creado_en timestamptz not null default now();
alter table tipos_error add column if not exists creado_en timestamptz not null default now();
alter table protocolos add column if not exists creado_en timestamptz not null default now();

-- Protocolos oncológicos: campos del documento institucional de protocolos
-- (patología y pre-medicación) y ciclos como texto libre, porque el protocolo
-- los expresa así ("8 ciclos, cada 21 días", "No especificado").
alter table protocolos add column if not exists patologia text;
alter table protocolos add column if not exists premedicacion text;
alter table protocolos alter column cantidad_ciclos type text using cantidad_ciclos::text;

-- ============ 2. RLS: ROW LEVEL SECURITY ============
-- Principio: la clave pública (anon) solo puede hacer lo que la app
-- necesita. Todo lo demás queda bloqueado.

-- Activar RLS en las 6 tablas
alter table registros_error enable row level security;
alter table usuarios enable row level security;
alter table programaciones_citas enable row level security;
alter table volumenes_formulas enable row level security;
alter table audit_logs enable row level security;
alter table medicos enable row level security;
alter table tipos_error enable row level security;
alter table protocolos enable row level security;

-- Eliminar TODAS las políticas existentes de estas tablas (incluidas
-- políticas viejas "permitir todo" creadas por configuraciones previas)
do $$
declare pol record;
begin
  for pol in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('registros_error','usuarios','programaciones_citas',
                        'volumenes_formulas','audit_logs','medicos','tipos_error','protocolos')
  loop
    execute format('drop policy %I on %I', pol.policyname, pol.tablename);
  end loop;
end $$;

-- ---- registros_error: leer, crear, actualizar y eliminar. ----
-- La eliminación es una atribución exclusiva del Administrador dentro de la
-- aplicación (retirar expedientes creados por error o duplicados). Queda
-- siempre registrada en audit_logs, que es inmutable.
create policy "registros_select" on registros_error for select to anon, authenticated using (true);
create policy "registros_insert" on registros_error for insert to anon, authenticated with check (true);
create policy "registros_update" on registros_error for update to anon, authenticated using (true) with check (true);
create policy "registros_delete" on registros_error for delete to anon, authenticated using (true);

-- ---- usuarios: leer, crear, actualizar y eliminar (gestión del Administrador
-- desde la app: bajas de personal retirado). La cuenta principal queda
-- protegida por su identificador USR-001, no por su nombre de usuario: así
-- el Administrador puede renombrarla sin perder esa protección. ----
create policy "usuarios_select" on usuarios for select to anon, authenticated using (true);
create policy "usuarios_insert" on usuarios for insert to anon, authenticated with check (true);
create policy "usuarios_update" on usuarios for update to anon, authenticated using (true) with check (true);
create policy "usuarios_delete" on usuarios for delete to anon, authenticated using (id_usuario <> 'USR-001');

-- ---- programaciones_citas: operación completa (la app permite eliminar citas). ----
create policy "prog_select" on programaciones_citas for select to anon, authenticated using (true);
create policy "prog_insert" on programaciones_citas for insert to anon, authenticated with check (true);
create policy "prog_update" on programaciones_citas for update to anon, authenticated using (true) with check (true);
create policy "prog_delete" on programaciones_citas for delete to anon, authenticated using (true);

-- ---- volumenes_formulas: leer y crear. Sin modificar ni borrar. ----
create policy "vol_select" on volumenes_formulas for select to anon, authenticated using (true);
create policy "vol_insert" on volumenes_formulas for insert to anon, authenticated with check (true);

-- ---- audit_logs: INMUTABLE. Solo leer y agregar; imposible editar o borrar. ----
create policy "audit_select" on audit_logs for select to anon, authenticated using (true);
create policy "audit_insert" on audit_logs for insert to anon, authenticated with check (true);

-- ---- medicos: catálogo administrable. ----
create policy "medicos_select" on medicos for select to anon, authenticated using (true);
create policy "medicos_insert" on medicos for insert to anon, authenticated with check (true);
create policy "medicos_delete" on medicos for delete to anon, authenticated using (true);

-- ---- tipos_error: catálogo administrable (clasificación de hallazgo). ----
create policy "tipos_select" on tipos_error for select to anon, authenticated using (true);
create policy "tipos_insert" on tipos_error for insert to anon, authenticated with check (true);
create policy "tipos_delete" on tipos_error for delete to anon, authenticated using (true);

-- ---- protocolos: catálogo administrable de protocolos oncológicos. ----
create policy "protocolos_select" on protocolos for select to anon, authenticated using (true);
create policy "protocolos_insert" on protocolos for insert to anon, authenticated with check (true);
create policy "protocolos_delete" on protocolos for delete to anon, authenticated using (true);

-- ============ 2b. PROTECCIÓN DE CONTRASEÑAS ============
-- ANTES: la contraseña se guardaba en texto plano y la aplicación la leía
-- para compararla en el navegador. Como la clave pública viaja dentro del
-- paquete de la aplicación, cualquiera podía descargar las contraseñas de
-- todo el personal con una sola petición.
--
-- AHORA: la base guarda únicamente el resumen criptográfico (bcrypt), la
-- columna no se puede leer desde la aplicación y la comprobación ocurre
-- dentro del servidor. La aplicación detecta sola si este bloque ya se
-- ejecutó; mientras no lo esté, sigue funcionando con el método anterior.

create extension if not exists pgcrypto with schema extensions;

-- pgcrypto vive normalmente en el esquema "extensions", pero en proyectos
-- antiguos puede estar en "public". Se incluyen ambos en la ruta de búsqueda
-- y las funciones crypt/gen_salt se invocan sin calificar, para que el script
-- funcione en cualquiera de los dos casos.
set search_path = extensions, public;

alter table usuarios add column if not exists contrasena_hash text;

-- Conversión de las contraseñas existentes (solo mientras exista la columna
-- en texto plano). Nadie pierde el acceso: siguen siendo las mismas claves.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'usuarios' and column_name = 'contrasena'
  ) then
    execute $sql$
      update public.usuarios
         set contrasena_hash = crypt(contrasena, gen_salt('bf', 10))
       where contrasena_hash is null and contrasena is not null
    $sql$;
  end if;
end $$;

-- Comprobar usuario y contraseña. Devuelve la cuenta (sin datos secretos)
-- solo si la contraseña coincide. Con parámetros vacíos no devuelve nada:
-- la aplicación la usa así para saber si esta protección ya está instalada.
create or replace function public.verificar_credenciales(p_usuario text, p_clave text)
returns table (
  id_usuario text,
  nombre_usuario text,
  nombre_completo text,
  rol text,
  estado_cuenta text,
  fecha_creacion text,
  creado_por text
)
language sql
stable
security definer
set search_path = extensions, public
as $$
  select u.id_usuario, u.nombre_usuario, u.nombre_completo, u.rol,
         u.estado_cuenta, u.fecha_creacion, u.creado_por
    from public.usuarios u
   where coalesce(p_usuario, '') <> ''
     and coalesce(p_clave, '') <> ''
     and lower(u.nombre_usuario) = lower(btrim(p_usuario))
     and u.contrasena_hash is not null
     and u.contrasena_hash = crypt(p_clave, u.contrasena_hash);
$$;

-- Cambio de la contraseña propia: exige acertar la contraseña actual.
create or replace function public.cambiar_clave_propia(
  p_usuario text, p_clave_actual text, p_clave_nueva text
) returns boolean
language plpgsql
security definer
set search_path = extensions, public
as $$
declare
  v_id text;
begin
  if length(coalesce(p_clave_nueva, '')) < 6 then
    return false;
  end if;

  select u.id_usuario into v_id
    from public.usuarios u
   where lower(u.nombre_usuario) = lower(btrim(p_usuario))
     and u.estado_cuenta = 'Activo'
     and u.contrasena_hash is not null
     and u.contrasena_hash = crypt(p_clave_actual, u.contrasena_hash);

  if v_id is null then
    return false;
  end if;

  update public.usuarios
     set contrasena_hash = crypt(p_clave_nueva, gen_salt('bf', 10))
   where id_usuario = v_id;
  return true;
end $$;

-- Contraseña inicial de una cuenta recién creada. Solo funciona cuando la
-- cuenta todavía no tiene contraseña: nunca puede sobrescribir una existente.
create or replace function public.establecer_clave_inicial(
  p_id_usuario text, p_clave text
) returns boolean
language plpgsql
security definer
set search_path = extensions, public
as $$
begin
  if length(coalesce(p_clave, '')) < 6 then
    return false;
  end if;

  update public.usuarios
     set contrasena_hash = crypt(p_clave, gen_salt('bf', 10))
   where id_usuario = p_id_usuario
     and contrasena_hash is null;
  return found;
end $$;

-- Restablecimiento de la contraseña de OTRA cuenta. El Administrador debe
-- identificarse con su propia contraseña, que la base verifica aquí dentro.
create or replace function public.establecer_clave_admin(
  p_admin_usuario text, p_admin_clave text, p_id_objetivo text, p_clave_nueva text
) returns boolean
language plpgsql
security definer
set search_path = extensions, public
as $$
declare
  v_admin boolean;
begin
  if length(coalesce(p_clave_nueva, '')) < 6 then
    return false;
  end if;

  select true into v_admin
    from public.usuarios u
   where lower(u.nombre_usuario) = lower(btrim(p_admin_usuario))
     and u.rol = 'Administrador'
     and u.estado_cuenta = 'Activo'
     and u.contrasena_hash is not null
     and u.contrasena_hash = crypt(p_admin_clave, u.contrasena_hash);

  if v_admin is not true then
    return false;
  end if;

  update public.usuarios
     set contrasena_hash = crypt(p_clave_nueva, gen_salt('bf', 10))
   where id_usuario = p_id_objetivo;
  return found;
end $$;

revoke all on function public.verificar_credenciales(text, text) from public;
revoke all on function public.cambiar_clave_propia(text, text, text) from public;
revoke all on function public.establecer_clave_inicial(text, text) from public;
revoke all on function public.establecer_clave_admin(text, text, text, text) from public;
grant execute on function public.verificar_credenciales(text, text) to anon, authenticated;
grant execute on function public.cambiar_clave_propia(text, text, text) to anon, authenticated;
grant execute on function public.establecer_clave_inicial(text, text) to anon, authenticated;
grant execute on function public.establecer_clave_admin(text, text, text, text) to anon, authenticated;

-- La columna en texto plano ya no hace falta: las claves viven cifradas.
alter table usuarios drop column if exists contrasena;

-- Permisos por COLUMNA: el resumen de la contraseña deja de ser legible y
-- deja de ser escribible directamente. Solo las funciones de arriba pueden
-- tocarlo. (Hay que retirar primero el permiso de tabla completa, porque
-- ese permiso abarca todas las columnas.)
revoke select, insert, update on public.usuarios from anon, authenticated;
grant select (id_usuario, nombre_usuario, nombre_completo, rol, estado_cuenta,
              fecha_creacion, creado_por, creado_en)
  on public.usuarios to anon, authenticated;
grant insert (id_usuario, nombre_usuario, nombre_completo, rol, estado_cuenta,
              fecha_creacion, creado_por)
  on public.usuarios to anon, authenticated;
grant update (nombre_usuario, nombre_completo, rol, estado_cuenta)
  on public.usuarios to anon, authenticated;
grant delete on public.usuarios to anon, authenticated;

-- ============ 3. STORAGE (bucket "documentos") ============
-- Subir y leer ya están permitidos; el borrado general sigue bloqueado.
-- Si el bucket llegara a recrearse, las políticas equivalentes son:
--   subir:  create policy "docs_upload" on storage.objects for insert to anon
--             with check (bucket_id = 'documentos');
--   leer:   create policy "docs_read" on storage.objects for select to anon
--             using (bucket_id = 'documentos');

-- RETENCIÓN DOCUMENTAL: la aplicación puede borrar del bucket ÚNICAMENTE
-- los PDF de registros gestionados en su totalidad (estado final) cuya
-- última gestión ocurrió hace más de 4 meses. Todo otro borrado se niega.
drop policy if exists "docs_delete_retencion" on storage.objects;
create policy "docs_delete_retencion" on storage.objects for delete to anon, authenticated
using (
  bucket_id = 'documentos'
  and exists (
    select 1
    from public.registros_error r
    where r.id_registro = (storage.foldername(name))[1]
      and r.estado_actual = 'ENTREGADO_PROGRAMACION'
      and coalesce(
            (r.historial_estados -> -1 ->> 'fecha')::date,
            r.creado_en::date
          ) < (now() - interval '4 months')::date
  )
);

-- BORRADO DE EXPEDIENTES: cuando el Administrador elimina un registro, sus
-- PDF quedan sin dueño y esta política permite retirarlos del bucket. La
-- condición es deliberadamente estricta —la carpeta no debe corresponder a
-- ningún registro vivo—, así que mientras un expediente exista sus
-- documentos son imposibles de borrar. También sirve para limpiar los
-- archivos huérfanos que dejó el fallo de códigos duplicados.
drop policy if exists "docs_delete_huerfanos" on storage.objects;
create policy "docs_delete_huerfanos" on storage.objects for delete to anon, authenticated
using (
  bucket_id = 'documentos'
  and not exists (
    select 1
    from public.registros_error r
    where r.id_registro = (storage.foldername(name))[1]
  )
);

-- ============ VERIFICACIÓN (va de última a propósito) ============
-- El editor de Supabase solo muestra el resultado de la ÚLTIMA consulta, así
-- que esta comprobación cierra el script. Debe verse una tabla con las 10
-- cuentas y clave_cifrada = true en todas, y politicas_ok = true.
select
  u.nombre_usuario,
  u.rol,
  u.estado_cuenta,
  (u.contrasena_hash is not null) as clave_cifrada,
  (
    select count(*) = 8
    from pg_tables t
    where t.schemaname = 'public'
      and t.rowsecurity
      and t.tablename in ('registros_error','usuarios','programaciones_citas',
                          'volumenes_formulas','audit_logs','medicos',
                          'tipos_error','protocolos')
  ) as rls_en_las_8_tablas,
  (
    select count(*) = 2
    from pg_policies p
    where p.schemaname = 'storage'
      and p.tablename = 'objects'
      and p.policyname in ('docs_delete_retencion','docs_delete_huerfanos')
  ) as politicas_de_borrado_ok,
  (
    select count(*) = 1
    from pg_policies p
    where p.schemaname = 'public'
      and p.tablename = 'registros_error'
      and p.policyname = 'registros_delete'
  ) as borrado_de_expedientes_ok
from usuarios u
order by u.fecha_creacion;
