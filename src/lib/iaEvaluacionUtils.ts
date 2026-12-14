/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AlcanceEvaluacionIA,
  CategoriaDocIA,
  DocumentoAdjunto,
  EstadoEvaluacionIA,
  EvaluacionIAMetadata,
  ProcedenciaVariableIA,
  RegistroError,
  StateHistoryItem,
  UserRole,
} from '../types';
import { fechaLocalISO } from '../utils';
import { puntuar } from './motor_neutropenia.mjs';
import type {
  PaqueteModeloNeutropenia,
  RegistroEntradaNeutropenia,
  ValorEntradaNeutropenia,
} from './motor_neutropenia_types';
import {
  construirLineasPdfDesdeVector,
  generarPdfDesdeLineasBytes,
} from './pdfNeutropeniaParser';
import { obtenerDescripcionParametroEs } from './modeloNeutropeniaEs';

export const CATEGORIAS_IA_RELEVANTES: readonly CategoriaDocIA[] = [
  'historia_clinica',
  'resultados_laboratorio',
  'formula_medica',
  'politerapia_monoterapia',
] as const;

export const ETIQUETAS_CATEGORIA_IA: Record<CategoriaDocIA, string> = {
  historia_clinica: 'Historia Clínica',
  resultados_laboratorio: 'Resultados de Laboratorio',
  formula_medica: 'Fórmula Médica',
  politerapia_monoterapia: 'Politerapia o Monoterapia',
};

export const DEMO_IA_RECORD_ID = 'DEMO-IA-FICTICIO-001';
export const UMBRAL_EXPERIMENTAL_DEFAULT = 0.5;

export const MENSAJE_SENAL_POSITIVA_QF =
  'Posible neutropenia: señal IA experimental, requiere revisión';
export const MENSAJE_SIN_SENAL =
  'Sin señal en este modelo; no descarta eventos adversos';

export interface ConfigEstadoIABadge {
  etiqueta: string;
  badgeClass: string;
  descripcion: string;
}

export const CONFIG_ESTADO_IA: Record<EstadoEvaluacionIA, ConfigEstadoIABadge> = {
  sin_evaluar: {
    etiqueta: 'Sin evaluar',
    badgeClass: 'bg-slate-500/10 border-slate-500/30 text-slate-300',
    descripcion: 'Aún no se ha ejecutado extracción o revisión en Laboratorio IA.',
  },
  pendiente_revision: {
    etiqueta: 'Pendiente revisión farmacéutica',
    badgeClass: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
    descripcion: 'Requiere revisión de datos y confirmación explícita de alcance por Químico Farmacéutico o Administrador.',
  },
  datos_insuficientes: {
    etiqueta: 'Datos insuficientes',
    badgeClass: 'bg-orange-500/15 border-orange-500/35 text-orange-300',
    descripcion: 'Faltan variables obligatorias (las 26 deben estar completas sin asumir 0/no).',
  },
  error_lectura: {
    etiqueta: 'Error de lectura',
    badgeClass: 'bg-red-500/15 border-red-500/35 text-red-300',
    descripcion: 'Falló la lectura de al menos un PDF relevante; no afecta la carga del expediente.',
  },
  requiere_OCR: {
    etiqueta: 'Requiere OCR',
    badgeClass: 'bg-rose-500/15 border-rose-500/35 text-rose-300',
    descripcion: 'El PDF relevante no contiene texto seleccionable; se requiere OCR.',
  },
  fuera_de_alcance: {
    etiqueta: 'Fuera de alcance',
    badgeClass: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
    descripcion: 'El expediente no corresponde a DLBCL / R-CHOP ciclo 4 o no cumple alcance.',
  },
  evaluado_senal_positiva: {
    etiqueta: 'Señal IA experimental',
    badgeClass: 'bg-red-500/20 border-red-400/50 text-red-200',
    descripcion: MENSAJE_SENAL_POSITIVA_QF,
  },
  evaluado_sin_senal: {
    etiqueta: 'Sin señal en modelo',
    badgeClass: 'bg-cyan-500/15 border-cyan-500/35 text-cyan-200',
    descripcion: MENSAJE_SIN_SENAL,
  },
};

export interface AlertaIAItem {
  claveIdempotente: string;
  id_registro: string;
  fecha_evento: string;
  hora_evento: string;
  puntaje: number;
  umbral_referencia: number;
  mensaje: string;
  modelo_hash: string;
  documentos_fingerprint: string;
  esDemoFicticio?: boolean;
}

function fnv1a64Hex(texto: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function esCategoriaRelevanteIA(categoria: string): categoria is CategoriaDocIA {
  return (CATEGORIAS_IA_RELEVANTES as readonly string[]).includes(categoria);
}

export function obtenerDocumentosRelevantesIA(
  registro: Pick<RegistroError, CategoriaDocIA>
): Array<{ categoria: CategoriaDocIA; doc: DocumentoAdjunto }> {
  const resultado: Array<{ categoria: CategoriaDocIA; doc: DocumentoAdjunto }> = [];
  for (const cat of CATEGORIAS_IA_RELEVANTES) {
    const lista = (registro[cat] as DocumentoAdjunto[] | undefined) || [];
    for (const doc of lista) {
      resultado.push({ categoria: cat, doc });
    }
  }
  return resultado;
}

/**
 * Calcula un fingerprint determinista de los documentos relevantes del expediente
 * sin incluir texto clínico completo, URLs firmadas ni datos identificables.
 */
export function calcularFingerprintDocumentosIA(
  registro: Pick<RegistroError, CategoriaDocIA>
): string {
  const piezas: string[] = [];
  for (const cat of CATEGORIAS_IA_RELEVANTES) {
    const lista = (registro[cat] as DocumentoAdjunto[] | undefined) || [];
    const ordenados = [...lista].sort((a, b) =>
      `${a.id_documento}:${a.nombre_archivo}`.localeCompare(`${b.id_documento}:${b.nombre_archivo}`)
    );
    for (const d of ordenados) {
      piezas.push(
        [
          cat,
          d.id_documento,
          d.nombre_archivo,
          d.tamano,
          d.fecha_carga,
          d.url ? fnv1a64Hex(d.url) : 'sin_url',
        ].join('|')
      );
    }
  }
  if (piezas.length === 0) return 'fp-sin-documentos-0';
  return `fp-${fnv1a64Hex(piezas.join('||'))}-${piezas.length}`;
}

export function calcularHashModelo(paquete: PaqueteModeloNeutropenia): string {
  const shaObj = paquete.source_sha256;
  if (shaObj && Object.keys(shaObj).length > 0) {
    const ordenado = Object.keys(shaObj)
      .sort()
      .map((k) => `${k}:${shaObj[k].slice(0, 12)}`)
      .join('|');
    return `${paquete.format}#${fnv1a64Hex(ordenado)}`;
  }
  return `${paquete.format}#${fnv1a64Hex(
    `${paquete.input_dimension}:${paquete.layers.length}:${paquete.historical_threshold}`
  )}`;
}

export function obtenerUltimoEventoIA(
  registroOrHistorial: Pick<RegistroError, 'historial_estados'> | StateHistoryItem[]
): StateHistoryItem | null {
  const historial = Array.isArray(registroOrHistorial)
    ? registroOrHistorial
    : registroOrHistorial.historial_estados || [];

  for (let i = historial.length - 1; i >= 0; i--) {
    const item = historial[i];
    if (item?.tipo_evento === 'evaluacion_ia' && item.evaluacion_ia) {
      return item;
    }
  }
  return null;
}

export function esEvaluacionIAInvalidadaPorDocumentos(registro: RegistroError): boolean {
  const ultimo = obtenerUltimoEventoIA(registro);
  if (!ultimo?.evaluacion_ia) return false;
  if (ultimo.evaluacion_ia.invalidado_por_cambio_documental) return true;
  const fpActual = calcularFingerprintDocumentosIA(registro);
  return ultimo.evaluacion_ia.documentos_fingerprint !== fpActual;
}

export function obtenerEstadoIA(registro: RegistroError): EstadoEvaluacionIA {
  const ultimo = obtenerUltimoEventoIA(registro);
  if (!ultimo?.evaluacion_ia) return 'sin_evaluar';

  const ev = ultimo.evaluacion_ia;
  const fpActual = calcularFingerprintDocumentosIA(registro);
  if (
    ev.documentos_fingerprint !== fpActual &&
    (ev.estado_ia === 'evaluado_senal_positiva' ||
      ev.estado_ia === 'evaluado_sin_senal' ||
      ev.confirmacion_qf?.confirmado)
  ) {
    return 'pendiente_revision';
  }
  return ev.estado_ia;
}

export function puedeRolEvaluarYGuardarIA(rol: UserRole): boolean {
  return rol === 'QuimicoFarmaceutico' || rol === 'Administrador';
}

export function construirEventoIA(
  registro: Pick<RegistroError, 'estado_actual'>,
  usuario: string,
  evaluacion: Omit<EvaluacionIAMetadata, 'version' | 'fecha_evento' | 'hora_evento' | 'usuario_evento'>,
  fecha: Date = new Date()
): StateHistoryItem {
  const fechaStr = fechaLocalISO(fecha);
  const horaStr = fecha.toTimeString().split(' ')[0];
  return {
    estado: registro.estado_actual,
    fecha: fechaStr,
    hora: horaStr,
    usuario,
    tipo_evento: 'evaluacion_ia',
    evaluacion_ia: {
      version: 1,
      ...evaluacion,
      fecha_evento: fechaStr,
      hora_evento: horaStr,
      usuario_evento: usuario,
    },
  };
}

export function crearEventoInvalidacionIA(
  registro: RegistroError,
  usuario: string,
  motivo: string,
  origen: EvaluacionIAMetadata['origen'] = 'invalidacion_documental',
  fecha: Date = new Date()
): StateHistoryItem {
  return construirEventoIA(
    registro,
    usuario,
    {
      estado_ia: 'pendiente_revision',
      origen,
      documentos_fingerprint: calcularFingerprintDocumentosIA(registro),
      puntaje: null,
      alerta_qf: false,
      invalidado_por_cambio_documental: true,
      resumen_motivo: motivo,
    },
    fecha
  );
}

export interface ValidacionEvaluacionExpedienteInput {
  paqueteVerificado: boolean;
  paquete: PaqueteModeloNeutropenia | null;
  valores: RegistroEntradaNeutropenia;
  alcance: AlcanceEvaluacionIA;
  confirmacionDatos: boolean;
  rolUsuario: UserRole;
  conflictosCount: number;
  invalidasCount: number;
  requiereOCR: boolean;
  errorLectura: boolean;
}

export type ResultadoValidacionPrecondiciones =
  | {
      ok: true;
      registroNormalizado: RegistroEntradaNeutropenia;
    }
  | {
      ok: false;
      tipoBloqueo:
        | 'permiso'
        | 'paquete'
        | 'ocr'
        | 'lectura'
        | 'conflicto'
        | 'invalido'
        | 'incompleto'
        | 'fuera_de_alcance'
        | 'falta_alcance'
        | 'falta_confirmacion';
      motivo: string;
    };

export function alcanceTieneRechazo(alcance: AlcanceEvaluacionIA): boolean {
  return (
    alcance.es_dlbcl === false ||
    alcance.esquema_r_chop === false ||
    alcance.prediccion_ciclo_4 === false ||
    alcance.predictores_previos_ciclo1 === false
  );
}

export function alcanceEstaConfirmado(alcance: AlcanceEvaluacionIA): boolean {
  return (
    alcance.es_dlbcl === true &&
    alcance.esquema_r_chop === true &&
    alcance.prediccion_ciclo_4 === true &&
    alcance.predictores_previos_ciclo1 === true
  );
}

/**
 * Valida estrictamente las precondiciones para puntuar un expediente real:
 * - Rol QF o Administrador
 * - Paquete verificado (101/101)
 * - Sin error de lectura, sin OCR pendiente, sin conflictos ni valores inválidos
 * - Las 26 variables completas (no null) y válidas contra tipos/categorías exactas
 * - Confirmación explícita de datos y de los 4 criterios de alcance (DLBCL, R-CHOP, ciclo 4, predictores previos/ciclo 1)
 */
export function validarPrecondicionesEvaluacionExpediente(
  input: ValidacionEvaluacionExpedienteInput
): ResultadoValidacionPrecondiciones {
  if (!puedeRolEvaluarYGuardarIA(input.rolUsuario)) {
    return {
      ok: false,
      tipoBloqueo: 'permiso',
      motivo: 'Solo Químico Farmacéutico o Administrador pueden confirmar y puntuar expedientes.',
    };
  }

  if (!input.paqueteVerificado || !input.paquete) {
    return {
      ok: false,
      tipoBloqueo: 'paquete',
      motivo: 'El paquete del modelo local debe aprobar las 101 pruebas de verificación antes de puntuar.',
    };
  }

  if (input.errorLectura) {
    return {
      ok: false,
      tipoBloqueo: 'lectura',
      motivo: 'Existe un error de lectura documental; analice o reintente los PDF antes de evaluar.',
    };
  }

  if (input.requiereOCR) {
    return {
      ok: false,
      tipoBloqueo: 'ocr',
      motivo: 'El expediente contiene PDF sin texto seleccionable (requiere OCR).',
    };
  }

  if (input.conflictosCount > 0) {
    return {
      ok: false,
      tipoBloqueo: 'conflicto',
      motivo: 'Hay conflictos sin resolver entre documentos o páginas.',
    };
  }

  if (input.invalidasCount > 0) {
    return {
      ok: false,
      tipoBloqueo: 'invalido',
      motivo: 'Hay valores con tipo o categoría inválida fuera del catálogo del modelo.',
    };
  }

  if (alcanceTieneRechazo(input.alcance)) {
    return {
      ok: false,
      tipoBloqueo: 'fuera_de_alcance',
      motivo:
        'Fuera de alcance: este modelo experimental aplica exclusivamente a DLBCL en esquema R-CHOP (predicción ciclo 4 con predictores previos/ciclo 1). Jamás puntuar otro cáncer o esquema.',
    };
  }

  if (!alcanceEstaConfirmado(input.alcance)) {
    return {
      ok: false,
      tipoBloqueo: 'falta_alcance',
      motivo:
        'Falta confirmación explícita de alcance (DLBCL, R-CHOP, ciclo 4 y temporalidad previa/ciclo 1).',
    };
  }

  if (!input.confirmacionDatos) {
    return {
      ok: false,
      tipoBloqueo: 'falta_confirmacion',
      motivo: 'El QF debe confirmar explícitamente la revisión de los datos y candidatos.',
    };
  }

  const pp = input.paquete.preprocessor;
  const registroNormalizado: RegistroEntradaNeutropenia = {};
  const faltantes: string[] = [];

  for (const col of input.paquete.input_columns) {
    const val: ValorEntradaNeutropenia = Object.prototype.hasOwnProperty.call(input.valores, col)
      ? input.valores[col]
      : null;

    if (val === null || val === undefined) {
      faltantes.push(col);
      continue;
    }

    const descCol = obtenerDescripcionParametroEs(col);
    const catIdx = pp.categorical.indexOf(col);
    if (catIdx !== -1) {
      const cats = pp.categories[catIdx] ?? [];
      if (!cats.some((c) => Object.is(c, val))) {
        return {
          ok: false,
          tipoBloqueo: 'invalido',
          motivo: `Categoría inválida para "${descCol.etiquetaEs}" (${col}).`,
        };
      }
      registroNormalizado[col] = val;
    } else {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return {
          ok: false,
          tipoBloqueo: 'invalido',
          motivo: `Valor numérico inválido para "${descCol.etiquetaEs}" (${col}).`,
        };
      }
      registroNormalizado[col] = val;
    }
  }

  if (faltantes.length > 0) {
    const listaFaltantesEs = faltantes
      .map((col) => `${obtenerDescripcionParametroEs(col).etiquetaEs} (${col})`)
      .join(', ');
    return {
      ok: false,
      tipoBloqueo: 'incompleto',
      motivo: `Datos insuficientes: faltan ${faltantes.length} de ${input.paquete.input_columns.length} variables obligatorias (${listaFaltantesEs}). No se sustituyen faltantes por 0 ni "no".`,
    };
  }

  return { ok: true, registroNormalizado };
}

export interface EjecutarEvaluacionConfirmadaInput extends ValidacionEvaluacionExpedienteInput {
  registro: RegistroError;
  usuario: string;
  procedenciaResumen: ProcedenciaVariableIA[];
  origen?: EvaluacionIAMetadata['origen'];
  fecha?: Date;
}

export type ResultadoEjecucionConfirmada =
  | { ok: true; evento: StateHistoryItem; puntaje: number }
  | { ok: false; tipoBloqueo: string; motivo: string };

/**
 * Ejecuta puntuar() ÚNICAMENTE tras validar las 26 variables, el paquete verificado,
 * y la confirmación explícita QF de datos y alcance.
 */
export function ejecutarEvaluacionExpedienteConfirmada(
  params: EjecutarEvaluacionConfirmadaInput
): ResultadoEjecucionConfirmada {
  const validacion = validarPrecondicionesEvaluacionExpediente(params);
  if (!validacion.ok) {
    const bloqueo = validacion as Extract<typeof validacion, { ok: false }>;
    return {
      ok: false,
      tipoBloqueo: bloqueo.tipoBloqueo,
      motivo: bloqueo.motivo,
    };
  }

  const paquete = params.paquete!;
  const fecha = params.fecha ?? new Date();
  const fechaStr = fechaLocalISO(fecha);
  const horaStr = fecha.toTimeString().split(' ')[0];
  const puntaje = puntuar(paquete, validacion.registroNormalizado);
  const umbral =
    typeof paquete.historical_threshold === 'number' && Number.isFinite(paquete.historical_threshold)
      ? paquete.historical_threshold
      : UMBRAL_EXPERIMENTAL_DEFAULT;

  const senalPositiva = puntaje >= umbral;
  const estado_ia: EvaluacionIAMetadata['estado_ia'] = senalPositiva
    ? 'evaluado_senal_positiva'
    : 'evaluado_sin_senal';

  const evento = construirEventoIA(
    params.registro,
    params.usuario,
    {
      estado_ia,
      origen: params.origen ?? 'evaluacion_qf',
      documentos_fingerprint: calcularFingerprintDocumentosIA(params.registro),
      modelo_formato: paquete.format,
      modelo_hash: calcularHashModelo(paquete),
      umbral_referencia: umbral,
      puntaje,
      resultado_texto: senalPositiva ? MENSAJE_SENAL_POSITIVA_QF : MENSAJE_SIN_SENAL,
      alerta_qf: senalPositiva,
      alcance: { ...params.alcance },
      confirmacion_qf: {
        confirmado: true,
        usuario: params.usuario,
        fecha: fechaStr,
        hora: horaStr,
      },
      variables_resumen: {
        extraidas: paquete.input_columns.length,
        faltantes: 0,
        conflictos: 0,
        invalidas: 0,
        candidatos_revisar: 0,
      },
      variables_revisadas: validacion.registroNormalizado,
      procedencia_resumen: params.procedenciaResumen.map((p) => ({
        campo: p.campo,
        categoria: p.categoria,
        nombre_archivo: p.nombre_archivo,
        pagina: p.pagina,
        metodo: p.metodo,
      })),
      resumen_motivo: senalPositiva
        ? `Puntaje experimental ${puntaje.toFixed(4)} >= umbral de referencia ${umbral}`
        : `Puntaje experimental ${puntaje.toFixed(4)} < umbral de referencia ${umbral}`,
      invalidado_por_cambio_documental: false,
    },
    fecha
  );

  return { ok: true, evento, puntaje };
}

/**
 * Selector idempotente de alertas internas QF a partir de la última evaluación IA vigente
 * de cada expediente, deduplicado por expediente + fingerprint + modelo.
 */
export function obtenerAlertasIA(errors: RegistroError[]): AlertaIAItem[] {
  const alertas: AlertaIAItem[] = [];
  const vistas = new Set<string>();

  for (const reg of errors) {
    const ultimo = obtenerUltimoEventoIA(reg);
    const ev = ultimo?.evaluacion_ia;
    if (!ev) continue;
    if (ev.estado_ia !== 'evaluado_senal_positiva' || !ev.alerta_qf) continue;
    if (typeof ev.puntaje !== 'number' || !Number.isFinite(ev.puntaje)) continue;

    const fpActual = calcularFingerprintDocumentosIA(reg);
    if (ev.documentos_fingerprint !== fpActual) continue;

    const umbral =
      typeof ev.umbral_referencia === 'number' ? ev.umbral_referencia : UMBRAL_EXPERIMENTAL_DEFAULT;
    if (ev.puntaje < umbral) continue;

    const modeloHash = ev.modelo_hash || ev.modelo_formato || 'modelo-local';
    const claveIdempotente = `${reg.id_registro}::${ev.documentos_fingerprint}::${modeloHash}`;
    if (vistas.has(claveIdempotente)) continue;
    vistas.add(claveIdempotente);

    alertas.push({
      claveIdempotente,
      id_registro: reg.id_registro,
      fecha_evento: ev.fecha_evento || ultimo.fecha,
      hora_evento: ev.hora_evento || ultimo.hora,
      puntaje: ev.puntaje,
      umbral_referencia: umbral,
      mensaje: MENSAJE_SENAL_POSITIVA_QF,
      modelo_hash: modeloHash,
      documentos_fingerprint: ev.documentos_fingerprint,
      esDemoFicticio: reg.id_registro === DEMO_IA_RECORD_ID,
    });
  }

  return alertas;
}

/**
 * Completa exclusivamente un vector sintético de referencia del paquete (por ej. test_vectors[64])
 * con las medianas/modas del preprocesador para pruebas técnicas y demo ficticia.
 * NUNCA debe usarse para imputar datos faltantes de pacientes reales.
 */
export function completarVectorReferenciaSintetico(
  paquete: PaqueteModeloNeutropenia,
  indiceVector: number
): RegistroEntradaNeutropenia {
  const vec = paquete.test_vectors?.[indiceVector];
  if (!vec) {
    throw new Error(`No existe test_vectors[${indiceVector}] en el paquete.`);
  }
  const salida: RegistroEntradaNeutropenia = { ...vec.input };
  paquete.preprocessor.numeric.forEach((col, i) => {
    if (salida[col] === null || salida[col] === undefined) {
      salida[col] = paquete.preprocessor.medians[i];
    }
  });
  paquete.preprocessor.categorical.forEach((col, i) => {
    if (salida[col] === null || salida[col] === undefined) {
      salida[col] = paquete.preprocessor.modes[i];
    }
  });
  return salida;
}

/**
 * Construye un expediente ficticio aislado en memoria (SIN escritura en Supabase)
 * con un PDF sintético real basado en test_vectors[64] completado (caso que supera umbral 0.5)
 * para demostrar el flujo Bandeja -> PDF -> Laboratorio IA -> Alerta QF.
 */
export function construirExpedienteDemoFicticio(
  paquete: PaqueteModeloNeutropenia,
  usuario: string
): {
  registro: RegistroError;
  archivoPdfSintetico: File;
  bytesPdf: Uint8Array;
} {
  // Buscar el primer vector de referencia con score >= historical_threshold (ej. índice 64)
  const umbral = paquete.historical_threshold ?? UMBRAL_EXPERIMENTAL_DEFAULT;
  const idxPositivo = paquete.test_vectors.findIndex((v) => v.keras_score >= umbral);
  const idxUsado = idxPositivo !== -1 ? idxPositivo : 0;

  const vectorSintetico = completarVectorReferenciaSintetico(paquete, idxUsado);
  const lineas = construirLineasPdfDesdeVector(
    paquete,
    vectorSintetico,
    'CASO FICTICIO DEMO / PRUEBA BANDEJA -> IA SIN SIGNIFICADO CLINICO',
    `Vector sintetico de referencia #${idxUsado} (solo demostracion local, sin Supabase).`
  );
  const bytesPdf = generarPdfDesdeLineasBytes(lineas);
  const copiaBytes = new Uint8Array(bytesPdf.byteLength);
  copiaBytes.set(bytesPdf);
  const nombreArchivo = 'demo_ficticio_laboratorio_rchop.pdf';
  const archivoPdfSintetico = new File([copiaBytes.buffer], nombreArchivo, {
    type: 'application/pdf',
  });

  const hoy = fechaLocalISO();
  const ahora = new Date().toTimeString().split(' ')[0];

  const docLab: DocumentoAdjunto = {
    id_documento: 'DOC-DEMO-LAB-001',
    nombre_archivo: nombreArchivo,
    tamano: `${Math.max(1, Math.round(bytesPdf.byteLength / 1024))} KB`,
    fecha_carga: hoy,
    cargado_por: usuario,
    notas: 'PDF sintético en memoria para demo Bandeja -> Laboratorio IA (sin escritura Supabase).',
    es_correccion: false,
  };

  const registro: RegistroError = {
    id_registro: DEMO_IA_RECORD_ID,
    fecha_registro: hoy,
    hora_registro: ahora,
    usuario_registro: usuario,
    nombre_paciente: 'CASO FICTICIO',
    apellidos_paciente: 'DEMO ACADEMICA (SIN DATOS REALES)',
    numero_documento: '0000000000',
    eps: 'DEMO_LOCAL',
    medico: 'DEMO_LOCAL',
    tipo_error: '',
    origen_formula: 'Sala de Quimioterapia',
    observaciones:
      'Caso ficticio local sin escritura en Supabase para comprobar flujo Bandeja -> Laboratorio IA -> Alerta QF.',
    estado_actual: 'ENTREGADO_QF',
    historial_estados: [
      {
        estado: 'ENTREGADO_QF',
        fecha: hoy,
        hora: ahora,
        usuario,
      },
    ],
    historia_clinica: [],
    politerapia_monoterapia: [],
    formula_medica: [],
    consentimiento_informado: [],
    resultados_laboratorio: [docLab],
    resultados_imagenes: [],
    autorizacion_eps: [],
    otros_documentos: [],
  };

  return { registro, archivoPdfSintetico, bytesPdf };
}
