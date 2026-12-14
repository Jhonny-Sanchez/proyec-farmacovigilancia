import { supabase } from './supabaseClient';
import {
  RegistroError,
  Usuario,
  ProgramacionCita,
  VolumenFormulas,
  AuditLog,
  ProtocoloOncologico,
  DocumentoAdjunto,
  StateHistoryItem,
  ErrorStatus,
} from './types';
import {
  obtenerUltimoEventoIA,
  obtenerEstadoIA,
} from './lib/iaEvaluacionUtils';
import { fechaLocalISO } from './utils';

export { obtenerUltimoEventoIA, obtenerEstadoIA };

// ============ NOTIFICACIÓN DE ERRORES DE SINCRONIZACIÓN ============

// Las escrituras son optimistas (la interfaz avanza sin esperar al servidor).
// Cuando una falla, este canal avisa a la interfaz para mostrar el error al
// usuario en pantalla en lugar de dejarlo morir en la consola.
type SyncErrorListener = (mensaje: string) => void;
let syncErrorListener: SyncErrorListener | null = null;

export function onSyncError(listener: SyncErrorListener | null) {
  syncErrorListener = listener;
}

function reportarErrorSync(mensaje: string, error: unknown) {
  console.error(mensaje, error);
  if (syncErrorListener) {
    syncErrorListener(`${mensaje} El dato se conserva en este equipo; verifique su conexión e intente de nuevo.`);
  }
}

// ============ REGISTROS DE ERROR ============

// Traer todos los registros de error desde Supabase.
// Devuelve null si la lectura FALLA (para conservar el respaldo local);
// una lista vacía significa que la base realmente está vacía.
export async function fetchErrores(): Promise<RegistroError[] | null> {
  const { data, error } = await supabase
    .from('registros_error')
    .select('*')
    .order('creado_en', { ascending: false });

  if (error) {
    console.error('Error al leer registros:', error);
    return null;
  }
  return data as RegistroError[];
}

// (No existe un "insertError" suelto a propósito: crear un expediente pasa
// siempre por crearRegistroConIdUnico, que confirma con la base el código
// asignado. El insert "a ciegas" era justamente lo que permitía anunciar un
// guardado que nunca llegaba al servidor.)

// Actualizar un registro existente (cambios de estado, documentos, etc.)
//
// IMPORTANTE: PostgREST NO devuelve error cuando el UPDATE no encuentra
// ninguna fila. Por eso se pide de vuelta la fila afectada: si no llega
// ninguna, el registro no existe en el servidor (quedó solo en este equipo)
// y el usuario debe enterarse en pantalla.
export async function updateError(id: string, camposActualizados: Partial<RegistroError>) {
  const { data, error } = await supabase
    .from('registros_error')
    .update(camposActualizados)
    .eq('id_registro', id)
    .select('id_registro');

  if (error) {
    reportarErrorSync('No se pudo actualizar el registro en el servidor.', error);
    return;
  }
  if (!data || data.length === 0) {
    reportarErrorSync(
      `El registro ${id} no existe en la base de datos del servidor, así que el cambio no quedó guardado allí.`,
      new Error('UPDATE sin filas afectadas')
    );
  }
}

// Igual que updateError pero devuelve si el cambio quedó realmente guardado,
// para que quien llama pueda mostrar éxito o error con certeza.
export async function actualizarRegistroVerificado(
  id: string,
  campos: Partial<RegistroError>
): Promise<{ ok: boolean; mensaje?: string }> {
  const { data, error } = await supabase
    .from('registros_error')
    .update(campos)
    .eq('id_registro', id)
    .select('id_registro');

  if (error) {
    console.error('Error al actualizar registro:', error);
    return { ok: false, mensaje: error.message };
  }
  if (!data || data.length === 0) {
    return {
      ok: false,
      mensaje: `El registro ${id} ya no existe en la base de datos del servidor.`,
    };
  }
  return { ok: true };
}

// ¿Existe este registro en el servidor? Se usa antes de subir archivos, para
// no dejar PDF huérfanos apuntando a un expediente que la base no tiene.
export async function existeRegistro(id: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('registros_error')
    .select('id_registro')
    .eq('id_registro', id)
    .maybeSingle();
  if (error) return false;
  return data !== null;
}

// ============ AUDITORÍA Y EVENTOS IA (APPEND CON CAS) ============

// Código de PostgREST cuando la función invocada no existe todavía.
const FUNCION_INEXISTENTE = 'PGRST202';
const FUNCION_SQL_INEXISTENTE = '42883';
export const MENSAJE_FALTA_RPC_IA = 'Falta aplicar la actualización de guardado IA en Supabase';

function esErrorFuncionRpcIAInexistente(
  error?: { code?: string | null; message?: string | null } | null
): boolean {
  if (!error) return false;
  if (error.code === FUNCION_INEXISTENTE || error.code === FUNCION_SQL_INEXISTENTE) {
    return true;
  }
  const msg = error.message ?? '';
  return (
    /append_evento_ia_cas/i.test(msg) &&
    /(could not find|does not exist|no existe|not found|schema cache)/i.test(msg)
  );
}

export interface RegistroHistorialStore {
  leerHistorial(idRegistro: string): Promise<{
    data: {
      id_registro: string;
      estado_actual: ErrorStatus;
      historial_estados: StateHistoryItem[] | null;
    } | null;
    error?: { message: string; code?: string } | null;
  }>;
  actualizarHistorialSiCoincide(
    idRegistro: string,
    historialEsperado: StateHistoryItem[] | null,
    historialNuevo: StateHistoryItem[]
  ): Promise<{
    data: Array<{
      id_registro: string;
      estado_actual: ErrorStatus;
      historial_estados: StateHistoryItem[];
    }> | null;
    error?: { message: string; code?: string } | null;
  }>;
}

export interface AppendEventoIAResult {
  ok: boolean;
  mensaje?: string;
  estadoActualServidor?: ErrorStatus;
  historialActualizado?: StateHistoryItem[];
  eventoGuardado?: StateHistoryItem;
  intentos?: number;
}

export type SupabaseClienteHistorialRpc = Pick<typeof supabase, 'from' | 'rpc'>;

export function crearSupabaseHistorialStore(
  cliente: SupabaseClienteHistorialRpc = supabase
): RegistroHistorialStore {
  return {
    async leerHistorial(idRegistro) {
      const { data, error } = await cliente
        .from('registros_error')
        .select('id_registro, estado_actual, historial_estados')
        .eq('id_registro', idRegistro)
        .maybeSingle();
      return {
        data: data as {
          id_registro: string;
          estado_actual: ErrorStatus;
          historial_estados: StateHistoryItem[] | null;
        } | null,
        error: error ? { message: error.message, code: error.code } : null,
      };
    },
    async actualizarHistorialSiCoincide(idRegistro, historialEsperado, historialNuevo) {
      const nuevoEvento = historialNuevo[historialNuevo.length - 1];
      if (
        !nuevoEvento ||
        typeof nuevoEvento !== 'object' ||
        nuevoEvento.tipo_evento !== 'evaluacion_ia' ||
        !nuevoEvento.evaluacion_ia ||
        typeof nuevoEvento.evaluacion_ia !== 'object'
      ) {
        return {
          data: null,
          error: {
            message: 'El evento debe incluir tipo_evento="evaluacion_ia" y metadatos evaluacion_ia.',
          },
        };
      }

      const { data, error } = await cliente.rpc('append_evento_ia_cas', {
        p_id_registro: idRegistro,
        p_historial_esperado: historialEsperado,
        p_nuevo_evento: nuevoEvento,
      });

      if (error) {
        if (esErrorFuncionRpcIAInexistente(error)) {
          return {
            data: null,
            error: {
              message: MENSAJE_FALTA_RPC_IA,
              code: error.code || FUNCION_INEXISTENTE,
            },
          };
        }
        return {
          data: null,
          error: { message: error.message, code: error.code },
        };
      }

      const filas = Array.isArray(data) ? data : data ? [data] : [];
      return {
        data: filas as Array<{
          id_registro: string;
          estado_actual: ErrorStatus;
          historial_estados: StateHistoryItem[];
        }>,
        error: null,
      };
    },
  };
}

const supabaseHistorialStore = crearSupabaseHistorialStore(supabase);

function esMismoEventoIA(a: StateHistoryItem | null, b: StateHistoryItem): boolean {
  if (!a || a.tipo_evento !== 'evaluacion_ia' || b.tipo_evento !== 'evaluacion_ia') return false;
  const ea = a.evaluacion_ia;
  const eb = b.evaluacion_ia;
  if (!ea || !eb) return false;
  return (
    ea.estado_ia === eb.estado_ia &&
    ea.origen === eb.origen &&
    ea.documentos_fingerprint === eb.documentos_fingerprint &&
    (ea.modelo_hash ?? '') === (eb.modelo_hash ?? '') &&
    Object.is(ea.puntaje ?? null, eb.puntaje ?? null) &&
    (ea.resumen_motivo ?? '') === (eb.resumen_motivo ?? '')
  );
}

/**
 * Añade un evento de auditoría IA al arreglo `historial_estados` sin alterar
 * documentos, `observaciones` ni `estado_actual`.
 *
 * Lee el historial vigente, estampa el `estado_actual` real del servidor,
 * actualiza ÚNICAMENTE `historial_estados` comparando contra el historial leído
 * (CAS optimista con reintentos para no perder eventos concurrentes) y verifica
 * la respuesta del servidor antes de confirmar el guardado.
 * No dispara ningún análisis automático posterior.
 */
export async function appendEventoIA(
  idRegistro: string,
  nuevoEvento: StateHistoryItem,
  store: RegistroHistorialStore = supabaseHistorialStore,
  maxIntentos = 5
): Promise<AppendEventoIAResult> {
  if (!nuevoEvento.evaluacion_ia || nuevoEvento.tipo_evento !== 'evaluacion_ia') {
    return {
      ok: false,
      mensaje: 'El evento debe incluir tipo_evento="evaluacion_ia" y metadatos evaluacion_ia.',
    };
  }

  for (let intento = 1; intento <= maxIntentos; intento++) {
    const lectura = await store.leerHistorial(idRegistro);
    if (lectura.error) {
      return {
        ok: false,
        mensaje: `No se pudo leer el historial vigente en el servidor: ${lectura.error.message}`,
        intentos: intento,
      };
    }

    if (!lectura.data) {
      return {
        ok: false,
        mensaje: `El registro ${idRegistro} no existe en la base de datos del servidor.`,
        intentos: intento,
      };
    }

    if (
      lectura.data.historial_estados !== null &&
      !Array.isArray(lectura.data.historial_estados)
    ) {
      return {
        ok: false,
        mensaje:
          'Error al guardar evaluación IA en historial_estados: el historial vigente en el servidor no tiene formato de arreglo válido.',
        intentos: intento,
      };
    }

    const historialVigente = Array.isArray(lectura.data.historial_estados)
      ? lectura.data.historial_estados
      : [];
    const estadoRealServidor = lectura.data.estado_actual;

    const eventoNormalizado: StateHistoryItem = {
      ...nuevoEvento,
      estado: estadoRealServidor,
      tipo_evento: 'evaluacion_ia',
    };

    // Idempotencia ante reintentos o eventos idénticos consecutivos
    const ultimoIA = obtenerUltimoEventoIA(historialVigente);
    if (esMismoEventoIA(ultimoIA, eventoNormalizado)) {
      return {
        ok: true,
        estadoActualServidor: estadoRealServidor,
        historialActualizado: historialVigente,
        eventoGuardado: ultimoIA ?? eventoNormalizado,
        intentos: intento,
      };
    }

    const siguienteHistorial = [...historialVigente, eventoNormalizado];
    const esperadoParaCas =
      lectura.data.historial_estados === null ? null : historialVigente;

    const actualizacion = await store.actualizarHistorialSiCoincide(
      idRegistro,
      esperadoParaCas,
      siguienteHistorial
    );

    if (actualizacion.error) {
      if (
        esErrorFuncionRpcIAInexistente(actualizacion.error) ||
        actualizacion.error.message === MENSAJE_FALTA_RPC_IA
      ) {
        return {
          ok: false,
          mensaje: MENSAJE_FALTA_RPC_IA,
          intentos: intento,
        };
      }
      return {
        ok: false,
        mensaje: `Error al guardar evaluación IA en historial_estados: ${actualizacion.error.message}`,
        intentos: intento,
      };
    }

    if (actualizacion.data && actualizacion.data.length > 0) {
      const filaConfirmada = actualizacion.data[0];
      if (!Array.isArray(filaConfirmada.historial_estados)) {
        return {
          ok: false,
          mensaje:
            'Error al guardar evaluación IA en historial_estados: el servidor no devolvió un arreglo historial_estados confirmado.',
          intentos: intento,
        };
      }
      const historialConfirmado = filaConfirmada.historial_estados;
      const eventoConfirmado =
        obtenerUltimoEventoIA(historialConfirmado) ??
        historialConfirmado[historialConfirmado.length - 1];
      return {
        ok: true,
        estadoActualServidor: filaConfirmada.estado_actual,
        historialActualizado: historialConfirmado,
        eventoGuardado: eventoConfirmado,
        intentos: intento,
      };
    }
    // 0 filas afectadas: hubo actualización concurrente entre lectura y RPC; reintentar.
  }

  return {
    ok: false,
    mensaje:
      'No se pudo guardar la evaluación IA por actualizaciones concurrentes en el historial. Intente nuevamente.',
    intentos: maxIntentos,
  };
}

// ============ RESERVA DE ID (ANTICOLISIÓN) ============

// Código de PostgreSQL para violación de clave única (unique_violation).
const CLAVE_DUPLICADA = '23505';

const PREFIJO_ID = 'ERR-2026-';
const CONSECUTIVO_INICIAL = 129;

function componerId(numero: number): string {
  return `${PREFIJO_ID}${String(numero).padStart(6, '0')}`;
}

function numeroDeId(id: string): number | null {
  const m = id.match(/ERR-\d+-(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

// Consecutivo siguiente según lo que hay REALMENTE en el servidor (no según
// la copia local, que puede estar desactualizada frente a otros equipos).
async function siguienteConsecutivoServidor(): Promise<number> {
  const { data, error } = await supabase
    .from('registros_error')
    .select('id_registro')
    .order('id_registro', { ascending: false })
    .limit(1);

  if (error || !data || data.length === 0) return CONSECUTIVO_INICIAL;
  const num = numeroDeId(data[0].id_registro);
  return num === null ? CONSECUTIVO_INICIAL : num + 1;
}

const MAX_INTENTOS_ID = 50;

// Crea el registro en Supabase ANTES de subir ningún PDF y devuelve el ID que
// la base aceptó de verdad.
//
// Este es el arreglo de fondo del problema "los documentos quedan solo
// locales": el ID ya no se calcula con la lista local (dos personas
// registrando a la vez generaban el mismo consecutivo, el segundo INSERT era
// rechazado por clave duplicada y el expediente se perdía con sus PDF
// huérfanos en Storage). Ahora la base de datos es la que adjudica el ID: si
// choca, se reintenta con el siguiente hasta que uno entra.
export async function crearRegistroConIdUnico(
  registro: Omit<RegistroError, 'id_registro'>
): Promise<{ ok: boolean; idAsignado?: string; mensaje?: string }> {
  let consecutivo = await siguienteConsecutivoServidor();

  for (let intento = 0; intento < MAX_INTENTOS_ID; intento++) {
    const idCandidato = componerId(consecutivo);
    const { data, error } = await supabase
      .from('registros_error')
      .insert([{ ...registro, id_registro: idCandidato }])
      .select('id_registro');

    if (!error && data && data.length > 0) {
      return { ok: true, idAsignado: data[0].id_registro };
    }
    if (error && error.code === CLAVE_DUPLICADA) {
      consecutivo++; // otro equipo se adelantó con ese consecutivo
      continue;
    }
    console.error('Error al crear el registro:', error);
    return {
      ok: false,
      mensaje: error?.message || 'La base de datos no confirmó la creación del registro.',
    };
  }

  return {
    ok: false,
    mensaje: 'No fue posible obtener un código de registro libre. Intente nuevamente en unos segundos.',
  };
}

// Eliminar definitivamente un registro (solo Administrador).
// Requiere la política RLS "registros_delete" (ver supabase/setup.sql).
export async function deleteRegistro(id: string): Promise<{ ok: boolean; mensaje?: string }> {
  const { data, error } = await supabase
    .from('registros_error')
    .delete()
    .eq('id_registro', id)
    .select('id_registro');

  if (error) {
    console.error('Error al eliminar el registro:', error);
    return { ok: false, mensaje: error.message };
  }
  if (!data || data.length === 0) {
    return { ok: false, mensaje: `El registro ${id} ya no existe en la base de datos.` };
  }
  return { ok: true };
}

// ============ USUARIOS ============

// Columnas de la cuenta que la aplicación necesita. Se piden por nombre y NO
// con "*" a propósito: cuando la base tiene aplicada la protección de claves,
// la contraseña deja de ser legible y un "select *" fallaría.
const COLUMNAS_USUARIO =
  'id_usuario,nombre_usuario,nombre_completo,rol,estado_cuenta,fecha_creacion,creado_por';

export async function fetchUsuarios(): Promise<Usuario[]> {
  const seguro = await soportaClavesSeguras();
  const columnas = seguro ? COLUMNAS_USUARIO : `${COLUMNAS_USUARIO},contrasena`;

  const { data, error } = await supabase
    .from('usuarios')
    .select(columnas)
    .order('fecha_creacion', { ascending: true });

  if (error) {
    console.error('Error al leer usuarios:', error);
    return [];
  }
  return data as unknown as Usuario[];
}

export async function insertUsuario(nuevoUsuario: Usuario) {
  const seguro = await soportaClavesSeguras();
  // En modo seguro la contraseña nunca viaja como columna: se establece
  // aparte, cifrada por la base de datos (ver establecerClaveComoAdmin).
  const { contrasena, ...sinClave } = nuevoUsuario;
  const fila = seguro ? sinClave : nuevoUsuario;

  const { error } = await supabase.from('usuarios').insert([fila]);
  if (error) reportarErrorSync('No se pudo guardar la cuenta de usuario en el servidor.', error);
}

export async function updateUsuario(id_usuario: string, campos: Partial<Usuario>) {
  const { error } = await supabase.from('usuarios').update(campos).eq('id_usuario', id_usuario);
  if (error) reportarErrorSync('No se pudo actualizar la cuenta de usuario en el servidor.', error);
}

// Eliminar definitivamente una cuenta de usuario (solo Administrador).
// Requiere la política RLS "usuarios_delete" (ver supabase/setup.sql).
// Devuelve true si la eliminación fue aceptada por la base de datos.
export async function deleteUsuario(id_usuario: string): Promise<boolean> {
  const { error } = await supabase.from('usuarios').delete().eq('id_usuario', id_usuario);
  if (error) {
    reportarErrorSync('No se pudo eliminar la cuenta de usuario en el servidor.', error);
    return false;
  }
  return true;
}

// Siembra las cuentas base la primera vez que la tabla está vacía.
// Con la protección de claves instalada la contraseña no es una columna: se
// asigna después, cifrada por la base, con establecerClaveInicial.
export async function seedUsuarios(iniciales: Usuario[]) {
  const seguro = await soportaClavesSeguras();
  const filas = seguro
    ? iniciales.map(({ contrasena, ...resto }) => resto)
    : iniciales;

  const { error } = await supabase
    .from('usuarios')
    .upsert(filas, { onConflict: 'id_usuario', ignoreDuplicates: true });
  if (error) {
    console.error('Error al sembrar usuarios iniciales:', error);
    return;
  }

  if (!seguro) return;
  for (const u of iniciales) {
    if (u.contrasena) await establecerClaveInicial(u.id_usuario, u.contrasena);
  }
}

// ============ SEGURIDAD DE CONTRASEÑAS ============
//
// Diseño original: la contraseña se guardaba en texto plano en la tabla
// `usuarios` y la app la leía para compararla en el navegador. Como la clave
// pública viaja en el paquete de la aplicación, cualquiera podía descargar
// las contraseñas de todo el personal.
//
// Diseño actual: la base guarda solo el resumen criptográfico (bcrypt), la
// columna deja de ser legible y la comprobación ocurre dentro del servidor
// mediante las funciones de supabase/setup.sql.
//
// Mientras ese script no se haya ejecutado, la aplicación detecta que las
// funciones no existen y sigue operando con el método anterior, para no dejar
// a nadie fuera del sistema durante la transición.

type ResultadoSoporteClaves = 'ok' | 'no_soportado' | 'error_red';

let soporteClavesResultado: boolean | null = null;
let soporteClavesEnCurso: Promise<ResultadoSoporteClaves> | null = null;

function esErrorRedSupabase(
  error?: { message?: string | null; code?: string | null } | null
): boolean {
  if (!error) return false;
  const msg = error.message ?? '';
  return !error.code && /failed to fetch|networkerror|load failed|fetch/i.test(msg);
}

async function consultarSoporteClaves(): Promise<ResultadoSoporteClaves> {
  if (soporteClavesResultado !== null) {
    return soporteClavesResultado ? 'ok' : 'no_soportado';
  }
  if (!soporteClavesEnCurso) {
    soporteClavesEnCurso = Promise.resolve(
      supabase.rpc('verificar_credenciales', { p_usuario: '', p_clave: '' })
    )
      .then(({ error }): ResultadoSoporteClaves => {
        if (error) {
          if (error.code === FUNCION_INEXISTENTE || error.code === FUNCION_SQL_INEXISTENTE) {
            soporteClavesResultado = false;
            return 'no_soportado';
          }
          if (esErrorRedSupabase(error)) {
            return 'error_red';
          }
        }
        soporteClavesResultado = true;
        return 'ok';
      })
      .catch((): ResultadoSoporteClaves => 'error_red')
      .finally(() => {
        soporteClavesEnCurso = null;
      });
  }
  return soporteClavesEnCurso;
}

export async function soportaClavesSeguras(): Promise<boolean> {
  const res = await consultarSoporteClaves();
  return res === 'ok';
}

// Comprueba usuario y contraseña contra el servidor. Devuelve `soportado:
// false` cuando la base aún no tiene la protección instalada, para que la
// aplicación recurra al método anterior.
export async function verificarCredenciales(
  nombreUsuario: string,
  clave: string
): Promise<{ soportado: boolean; usuario: Usuario | null; errorConexion?: string }> {
  const soporte = await consultarSoporteClaves();
  if (soporte === 'error_red') {
    return {
      soportado: true,
      usuario: null,
      errorConexion:
        'No se pudo conectar con la base de datos. Verifique su conexión e intente nuevamente.',
    };
  }
  if (soporte === 'no_soportado') return { soportado: false, usuario: null };

  const { data, error } = await supabase.rpc('verificar_credenciales', {
    p_usuario: nombreUsuario,
    p_clave: clave,
  });

  if (error) {
    if (esErrorRedSupabase(error)) {
      soporteClavesResultado = null;
      return {
        soportado: true,
        usuario: null,
        errorConexion:
          'No se pudo conectar con la base de datos. Verifique su conexión e intente nuevamente.',
      };
    }
    if (error.code === FUNCION_INEXISTENTE || error.code === FUNCION_SQL_INEXISTENTE) {
      soporteClavesResultado = false;
      return { soportado: false, usuario: null };
    }
    console.error('Error al verificar credenciales:', error);
    return { soportado: true, usuario: null };
  }
  const filas = (data as Usuario[]) || [];
  return { soportado: true, usuario: filas.length > 0 ? filas[0] : null };
}

// Cambio de la contraseña propia: exige la contraseña actual.
export async function cambiarClavePropia(
  nombreUsuario: string,
  claveActual: string,
  claveNueva: string
): Promise<{ soportado: boolean; ok: boolean; mensaje?: string }> {
  if (!(await soportaClavesSeguras())) return { soportado: false, ok: false };

  const { data, error } = await supabase.rpc('cambiar_clave_propia', {
    p_usuario: nombreUsuario,
    p_clave_actual: claveActual,
    p_clave_nueva: claveNueva,
  });

  if (error) {
    console.error('Error al cambiar la contraseña:', error);
    return { soportado: true, ok: false, mensaje: error.message };
  }
  if (!data) {
    return { soportado: true, ok: false, mensaje: 'La contraseña actual no es correcta.' };
  }
  return { soportado: true, ok: true };
}

// Contraseña inicial de una cuenta recién creada. La base solo la acepta
// mientras la cuenta no tenga contraseña: nunca puede pisar una existente.
export async function establecerClaveInicial(
  idUsuario: string,
  clave: string
): Promise<boolean> {
  if (!(await soportaClavesSeguras())) return false;

  const { data, error } = await supabase.rpc('establecer_clave_inicial', {
    p_id_usuario: idUsuario,
    p_clave: clave,
  });

  if (error || !data) {
    reportarErrorSync(
      'La cuenta se creó pero no se pudo establecer su contraseña inicial. Restablézcala desde Usuarios Sistema.',
      error || new Error('La base de datos rechazó la contraseña inicial')
    );
    return false;
  }
  return true;
}

// Asignación de contraseña a otra cuenta: el Administrador se identifica con
// su propia contraseña, que la base verifica antes de aceptar el cambio.
export async function establecerClaveComoAdmin(
  adminUsuario: string,
  adminClave: string,
  idObjetivo: string,
  claveNueva: string
): Promise<{ soportado: boolean; ok: boolean; mensaje?: string }> {
  if (!(await soportaClavesSeguras())) return { soportado: false, ok: false };

  const { data, error } = await supabase.rpc('establecer_clave_admin', {
    p_admin_usuario: adminUsuario,
    p_admin_clave: adminClave,
    p_id_objetivo: idObjetivo,
    p_clave_nueva: claveNueva,
  });

  if (error) {
    console.error('Error al establecer la contraseña:', error);
    return { soportado: true, ok: false, mensaje: error.message };
  }
  if (!data) {
    return {
      soportado: true,
      ok: false,
      mensaje: 'La base de datos no aceptó el cambio: verifique su propia contraseña de administrador.',
    };
  }
  return { soportado: true, ok: true };
}

// ============ PROGRAMACIÓN DE CITAS ============

export async function fetchProgramaciones(): Promise<ProgramacionCita[] | null> {
  const { data, error } = await supabase
    .from('programaciones_citas')
    .select('*')
    .order('fecha_registro', { ascending: false });

  if (error) {
    console.error('Error al leer programaciones:', error);
    return null;
  }
  return data as ProgramacionCita[];
}

export async function insertProgramacion(nueva: ProgramacionCita) {
  const { error } = await supabase.from('programaciones_citas').insert([nueva]);
  if (error) reportarErrorSync('No se pudo guardar la programación de la cita en el servidor.', error);
}

export async function updateProgramacion(id: string, campos: Partial<ProgramacionCita>) {
  const { error } = await supabase
    .from('programaciones_citas')
    .update(campos)
    .eq('id_programacion', id);
  if (error) reportarErrorSync('No se pudo actualizar la programación de la cita en el servidor.', error);
}

export async function deleteProgramacion(id: string) {
  const { error } = await supabase
    .from('programaciones_citas')
    .delete()
    .eq('id_programacion', id);
  if (error) reportarErrorSync('No se pudo eliminar la programación de la cita en el servidor.', error);
}

// ============ VOLÚMENES DE FÓRMULAS (DENOMINADORES) ============

export async function fetchVolumenes(): Promise<VolumenFormulas[] | null> {
  const { data, error } = await supabase
    .from('volumenes_formulas')
    .select('*')
    .order('fecha', { ascending: true });

  if (error) {
    console.error('Error al leer volúmenes:', error);
    return null;
  }
  return data as VolumenFormulas[];
}

export async function insertVolumen(nuevo: VolumenFormulas) {
  const { error } = await supabase.from('volumenes_formulas').insert([nuevo]);
  if (error) reportarErrorSync('No se pudo guardar el volumen de fórmulas en el servidor.', error);
}

// ============ AUDIT LOG (INMUTABLE) ============

export async function fetchAuditLogs(): Promise<AuditLog[] | null> {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .order('creado_en', { ascending: false })
    .limit(500);

  if (error) {
    console.error('Error al leer audit log:', error);
    return null;
  }
  return data as AuditLog[];
}

export async function insertAuditLog(log: AuditLog) {
  const { error } = await supabase.from('audit_logs').insert([log]);
  if (error) reportarErrorSync('No se pudo guardar el evento de auditoría en el servidor.', error);
}

// ============ CATÁLOGO DE MÉDICOS ============

export async function fetchMedicos(): Promise<string[]> {
  const { data, error } = await supabase
    .from('medicos')
    .select('nombre')
    .order('nombre', { ascending: true });

  if (error) {
    console.error('Error al leer médicos:', error);
    return [];
  }
  return (data as { nombre: string }[]).map((m) => m.nombre);
}

export async function insertMedico(nombre: string) {
  const { error } = await supabase
    .from('medicos')
    .upsert([{ nombre }], { onConflict: 'nombre', ignoreDuplicates: true });
  if (error) reportarErrorSync('No se pudo guardar el médico en el servidor.', error);
}

export async function deleteMedico(nombre: string) {
  const { error } = await supabase.from('medicos').delete().eq('nombre', nombre);
  if (error) reportarErrorSync('No se pudo eliminar el médico en el servidor.', error);
}

// Siembra el catálogo base de médicos la primera vez
export async function seedMedicos(nombres: string[]) {
  const { error } = await supabase
    .from('medicos')
    .upsert(nombres.map((nombre) => ({ nombre })), { onConflict: 'nombre', ignoreDuplicates: true });
  if (error) console.error('Error al sembrar médicos iniciales:', error);
}

// ============ CATÁLOGO DE TIPOS DE ERROR (CLASIFICACIÓN DE HALLAZGO) ============

export async function fetchTiposError(): Promise<string[]> {
  const { data, error } = await supabase
    .from('tipos_error')
    .select('nombre')
    .order('creado_en', { ascending: true });

  if (error) {
    console.error('Error al leer tipos de error:', error);
    return [];
  }
  return (data as { nombre: string }[]).map((t) => t.nombre);
}

export async function insertTipoError(nombre: string) {
  const { error } = await supabase
    .from('tipos_error')
    .upsert([{ nombre }], { onConflict: 'nombre', ignoreDuplicates: true });
  if (error) reportarErrorSync('No se pudo guardar el tipo de error en el servidor.', error);
}

export async function deleteTipoError(nombre: string) {
  const { error } = await supabase.from('tipos_error').delete().eq('nombre', nombre);
  if (error) reportarErrorSync('No se pudo eliminar el tipo de error en el servidor.', error);
}

// Siembra el catálogo base de tipos de error la primera vez
export async function seedTiposError(nombres: string[]) {
  const { error } = await supabase
    .from('tipos_error')
    .upsert(nombres.map((nombre) => ({ nombre })), { onConflict: 'nombre', ignoreDuplicates: true });
  if (error) console.error('Error al sembrar tipos de error iniciales:', error);
}

// ============ RETENCIÓN DOCUMENTAL (PDFs a los 4 meses) ============

const CATEGORIAS_DOCUMENTOS = [
  'historia_clinica',
  'politerapia_monoterapia',
  'formula_medica',
  'consentimiento_informado',
  'resultados_laboratorio',
  'resultados_imagenes',
  'autorizacion_eps',
  'otros_documentos',
] as const;

type CategoriaDoc = (typeof CATEGORIAS_DOCUMENTOS)[number];

const MESES_RETENCION = 4;

// Elimina de Supabase Storage los PDF de registros gestionados en su
// totalidad (estado final) cuya última gestión ocurrió hace más de 4 meses.
// La tarjeta del documento se conserva en el expediente, pero sin archivo y
// con una nota que explica la política. Cada limpieza queda en el audit log.
// La política RLS del bucket solo permite borrar exactamente estos archivos.
export async function limpiarPdfsVencidos(): Promise<void> {
  const { data, error } = await supabase
    .from('registros_error')
    .select('*')
    .eq('estado_actual', 'ENTREGADO_PROGRAMACION');

  if (error || !data) return;

  const limite = new Date();
  limite.setMonth(limite.getMonth() - MESES_RETENCION);

  for (const registro of data as (RegistroError & { creado_en?: string })[]) {
    const transiciones = (registro.historial_estados || []).filter(
      (h) => h.tipo_evento !== 'evaluacion_ia'
    );
    const fechaGestion =
      transiciones.length > 0
        ? transiciones[transiciones.length - 1].fecha
        : registro.creado_en
        ? registro.creado_en.slice(0, 10)
        : null;
    if (!fechaGestion) continue;
    if (new Date(`${fechaGestion}T00:00:00`) > limite) continue;

    // Reunir las rutas de archivos que aún existen en Storage
    const rutas: string[] = [];
    for (const cat of CATEGORIAS_DOCUMENTOS) {
      for (const doc of (registro[cat] as DocumentoAdjunto[]) || []) {
        if (doc.url) rutas.push(doc.url);
      }
    }
    if (rutas.length === 0) continue;

    const { data: eliminados, error: errBorrado } = await supabase.storage
      .from('documentos')
      .remove(rutas);

    if (errBorrado || !eliminados || eliminados.length === 0) {
      // La política RLS aún no lo permite o hubo un fallo: no se toca nada
      console.warn('Retención documental: no se pudieron eliminar los PDF de', registro.id_registro, errBorrado);
      continue;
    }

    const rutasEliminadas = new Set(eliminados.map((f) => f.name));

    const campos: Partial<Record<CategoriaDoc, DocumentoAdjunto[]>> = {};
    for (const cat of CATEGORIAS_DOCUMENTOS) {
      const docs = (registro[cat] as DocumentoAdjunto[]) || [];
      if (docs.some((d) => d.url && rutasEliminadas.has(d.url))) {
        campos[cat] = docs.map((d) =>
          d.url && rutasEliminadas.has(d.url)
            ? {
                ...d,
                url: undefined,
                notas: `${d.notas ? d.notas + ' | ' : ''}Archivo PDF eliminado automáticamente por política de retención (${MESES_RETENCION} meses después de la gestión completa).`,
              }
            : d
        );
      }
    }
    const { error: errActualizacion } = await supabase
      .from('registros_error')
      .update(campos)
      .eq('id_registro', registro.id_registro);
    if (errActualizacion) {
      console.error(
        'Retención documental: los PDF se eliminaron pero no se pudieron actualizar las referencias de',
        registro.id_registro,
        errActualizacion
      );
      continue; // no registrar en auditoría una limpieza incompleta
    }

    const ahora = new Date();
    await insertAuditLog({
      id: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fecha: fechaLocalISO(ahora),
      hora: ahora.toTimeString().split(' ')[0],
      usuario: 'Sistema',
      accion: 'Retención Documental',
      detalle: `Se eliminaron ${rutasEliminadas.size} archivo(s) PDF del registro ${registro.id_registro} por política de retención: ${MESES_RETENCION} meses después de la gestión completa (última gestión: ${fechaGestion}).`,
    });
  }
}

// ============ RECUPERACIÓN DE EXPEDIENTES NO SINCRONIZADOS ============

export interface RegistroRecuperado {
  idOriginal: string;
  idNuevo: string;
  paciente: string;
}

// Acción con la que queda asentada en la auditoría la eliminación de un
// expediente. Debe coincidir con la que escribe App.tsx.
export const ACCION_ELIMINACION = 'Eliminación de Expediente';

// Cédulas de los expedientes que un Administrador eliminó deliberadamente.
// Se leen del detalle del asiento de auditoría, que incluye "C.C. <número>".
async function cedulasDeExpedientesEliminados(): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('detalle')
    .eq('accion', ACCION_ELIMINACION);

  const cedulas = new Set<string>();
  if (error || !data) return cedulas;
  for (const fila of data as { detalle: string }[]) {
    const m = /C\.C\.\s*([0-9]+)/.exec(fila.detalle || '');
    if (m) cedulas.add(m[1]);
  }
  return cedulas;
}

// Red de seguridad: expedientes que quedaron guardados SOLO en este equipo.
//
// Ocurría cuando dos personas registraban al mismo tiempo: ambas generaban el
// mismo código, la base rechazaba el segundo por clave duplicada y ese
// expediente sobrevivía únicamente en el respaldo local del navegador (sus
// PDF sí habían subido, pero sin dueño en la base).
//
// Reglas de prudencia, para no duplicar historia clínica:
//   - Si el servidor ya tiene CUALQUIER registro de esa misma cédula, no se
//     toca nada (el paciente ya está en el sistema; la app nunca crea dos
//     expedientes para la misma persona, los actualiza).
//   - El expediente se reingresa con un código nuevo adjudicado por la base y
//     sus PDF se copian a la carpeta de ese código nuevo. Si alguna copia
//     falla, se conserva la ruta original: el archivo sigue siendo legible.
export async function recuperarRegistrosLocales(
  respaldoLocal: RegistroError[],
  enServidor: RegistroError[]
): Promise<RegistroRecuperado[]> {
  const cedulasEnServidor = new Set(enServidor.map((r) => (r.numero_documento || '').trim()));

  // Expedientes que el Administrador eliminó a propósito: no deben volver.
  // La lista se consulta en la auditoría (que es común a todos los equipos e
  // inmutable) y no en el respaldo local, porque el equipo que conserva la
  // copia puede no ser el mismo desde el que se hizo la eliminación.
  const cedulasEliminadas = await cedulasDeExpedientesEliminados();

  const recuperados: RegistroRecuperado[] = [];

  for (const local of respaldoLocal) {
    const cedula = (local.numero_documento || '').trim();
    if (!cedula || cedulasEnServidor.has(cedula) || cedulasEliminadas.has(cedula)) continue;

    const { historia_clinica, politerapia_monoterapia, formula_medica, consentimiento_informado,
            resultados_laboratorio, resultados_imagenes, autorizacion_eps, otros_documentos,
            id_registro: idOriginal, ...datos } = local;

    // 1. La base adjudica un código libre y confirma la creación.
    const creacion = await crearRegistroConIdUnico({
      ...datos,
      historia_clinica: [],
      politerapia_monoterapia: [],
      formula_medica: [],
      consentimiento_informado: [],
      resultados_laboratorio: [],
      resultados_imagenes: [],
      autorizacion_eps: [],
      otros_documentos: [],
    });
    if (!creacion.ok || !creacion.idAsignado) continue;
    const idNuevo = creacion.idAsignado;
    cedulasEnServidor.add(cedula);

    // 2. Los PDF se reubican bajo el código nuevo.
    const campos: Partial<Record<CategoriaDoc, DocumentoAdjunto[]>> = {};
    for (const cat of CATEGORIAS_DOCUMENTOS) {
      const docs = (local[cat] as DocumentoAdjunto[]) || [];
      campos[cat] = await Promise.all(
        docs.map(async (d) => {
          if (!d.url || !d.url.startsWith(`${idOriginal}/`)) return d;
          const destino = `${idNuevo}/${d.url.slice(idOriginal.length + 1)}`;
          const copiado = await copiarPDF(d.url, destino);
          return copiado ? { ...d, url: destino } : d;
        })
      );
    }
    await actualizarRegistroVerificado(idNuevo, campos);

    recuperados.push({
      idOriginal,
      idNuevo,
      paciente: `${local.nombre_paciente} ${local.apellidos_paciente}`.trim(),
    });
  }

  return recuperados;
}

// ============ PROTOCOLOS ONCOLÓGICOS ============

// Devuelve null si la lectura falla y [] solo cuando el catálogo está vacío
// de verdad: quien llama distingue "no hay nada" (hay que sembrar) de "no se
// pudo leer" (no se debe tocar nada).
export async function fetchProtocolos(): Promise<ProtocoloOncologico[] | null> {
  const { data, error } = await supabase
    .from('protocolos')
    .select('*')
    .order('nombre', { ascending: true });

  if (error) {
    console.error('Error al leer protocolos:', error);
    return null;
  }
  return data as ProtocoloOncologico[];
}

export async function insertProtocolo(protocolo: ProtocoloOncologico) {
  const { error } = await supabase
    .from('protocolos')
    .upsert([protocolo], { onConflict: 'nombre', ignoreDuplicates: true });
  if (error) reportarErrorSync('No se pudo guardar el protocolo en el servidor.', error);
}

export async function deleteProtocolo(nombre: string) {
  const { error } = await supabase.from('protocolos').delete().eq('nombre', nombre);
  if (error) reportarErrorSync('No se pudo eliminar el protocolo en el servidor.', error);
}

// Siembra el catálogo institucional la primera vez (tabla vacía). Se envía por
// lotes: son 74 esquemas con textos largos y una sola petición gigante puede
// ser rechazada por tamaño.
export async function seedProtocolos(protocolos: ProtocoloOncologico[]): Promise<boolean> {
  const TAMANO_LOTE = 20;
  for (let i = 0; i < protocolos.length; i += TAMANO_LOTE) {
    const lote = protocolos.slice(i, i + TAMANO_LOTE);
    const { error } = await supabase
      .from('protocolos')
      .upsert(lote, { onConflict: 'nombre', ignoreDuplicates: true });
    if (error) {
      console.error('Error al sembrar el catálogo de protocolos oncológicos:', error);
      return false;
    }
  }
  return true;
}

// ============ STORAGE DE DOCUMENTOS PDF ============

// Subir un archivo PDF al bucket "documentos" y devolver su ruta
export async function subirPDF(file: File, idRegistro: string, tipo: string): Promise<string | null> {
  // Crear una ruta única: idRegistro/tipo/timestamp_nombre.pdf
  const nombreLimpio = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const ruta = `${idRegistro}/${tipo}/${Date.now()}_${nombreLimpio}`;

  const { error } = await supabase.storage
    .from('documentos')
    .upload(ruta, file, { contentType: file.type || 'application/pdf' });

  if (error) {
    console.error('Error al subir PDF:', error);
    return null;
  }
  return ruta; // Devolvemos la ruta para guardarla en la base de datos
}

// Copiar un PDF dentro del bucket (se usa al recuperar expedientes que
// quedaron sin guardar y hay que reubicar bajo un código nuevo).
export async function copiarPDF(origen: string, destino: string): Promise<boolean> {
  const { error } = await supabase.storage.from('documentos').copy(origen, destino);
  if (error) {
    console.error('Error al copiar PDF:', origen, error);
    return false;
  }
  return true;
}

// Eliminar del bucket los PDF de un registro ya borrado de la base.
// La política RLS "docs_delete_huerfanos" solo lo permite cuando el registro
// dueño de la carpeta ya no existe: primero se borra la fila, luego los
// archivos. Devuelve cuántos archivos se eliminaron.
export async function eliminarPDFs(rutas: string[]): Promise<number> {
  if (rutas.length === 0) return 0;
  const { data, error } = await supabase.storage.from('documentos').remove(rutas);
  if (error) {
    console.error('Error al eliminar PDFs del almacenamiento:', error);
    return 0;
  }
  return data ? data.length : 0;
}

// Obtener un enlace temporal seguro (firmado) para ver/descargar un PDF
export async function obtenerEnlacePDF(ruta: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from('documentos')
    .createSignedUrl(ruta, 300); // 300 segundos = 5 minutos de validez

  if (error) {
    console.error('Error al generar enlace:', error);
    return null;
  }
  return data.signedUrl;
}
