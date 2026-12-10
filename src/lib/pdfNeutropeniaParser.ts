/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import type { CategoriaDocIA } from '../types';
import type {
  PaqueteModeloNeutropenia,
  RegistroEntradaNeutropenia,
  ValorEntradaNeutropenia,
} from './motor_neutropenia_types';

export const MENSAJE_PDF_SIN_TEXTO_OCR = 'Se requiere OCR; esta demo admite PDF con texto';

export type EstadoVariablePdf =
  | 'extraido'
  | 'candidato_revisar'
  | 'faltante'
  | 'conflicto'
  | 'invalido';

export type OrigenVariablePdf = 'clave_exacta' | 'alias_field' | 'candidato_etiqueta';

export interface PaginaLineasPdf {
  pagina: number;
  lineas: string[];
}

export interface FuenteVariablePdf {
  categoria?: CategoriaDocIA;
  id_documento?: string;
  nombre_archivo: string;
  pagina: number;
  fragmento: string;
  valor: ValorEntradaNeutropenia;
  origenTipo: OrigenVariablePdf;
}

export interface FilaExtraccionVariablePdf {
  orden: number;
  nombre: string;
  alias: string;
  valor: ValorEntradaNeutropenia;
  pagina: number | null;
  fragmentoFuente: string | null;
  estado: EstadoVariablePdf;
  detalleError: string | null;
  origenTipo?: OrigenVariablePdf | null;
  fuentes?: FuenteVariablePdf[];
}

export interface ResultadoExtraccionPdf {
  totalPaginas: number;
  textoDetectado: boolean;
  errorGeneral: string | null;
  filas: FilaExtraccionVariablePdf[];
  encontradasCount: number;
  candidatosCount: number;
  noNulasCount: number;
  faltantesCount: number;
  conflictosCount: number;
  invalidasCount: number;
  registro: RegistroEntradaNeutropenia;
  puedeRevisarYUsar: boolean;
  coincideVectorReferencia: boolean;
}

export interface DocumentoPaginasPdfEntrada {
  categoria: CategoriaDocIA;
  id_documento: string;
  nombre_archivo: string;
  paginas: PaginaLineasPdf[];
  errorLectura?: string | null;
}

export interface ResultadoExtraccionMultiDoc {
  totalDocumentos: number;
  documentosConTexto: number;
  documentosSinTexto: string[];
  documentosConError: Array<{ nombre_archivo: string; error: string }>;
  requiereOCR: boolean;
  errorLectura: boolean;
  errorGeneral: string | null;
  filas: FilaExtraccionVariablePdf[];
  encontradasCount: number;
  candidatosCount: number;
  noNulasCount: number;
  faltantesCount: number;
  conflictosCount: number;
  invalidasCount: number;
  registro: RegistroEntradaNeutropenia;
  estadoSugerido: 'error_lectura' | 'requiere_OCR' | 'datos_insuficientes' | 'pendiente_revision';
}

export interface ItemTextoPdfMin {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
  width?: number;
}

/**
 * Reconstruye líneas legibles de una página de PDF a partir de los items devueltos por pdfjs-dist.
 */
export function reconstruirLineasDeItemsPdf(items: ItemTextoPdfMin[]): string[] {
  const lineas: string[] = [];
  let lineaActual = '';
  let ultimoY: number | null = null;
  let ultimoFinX: number | null = null;

  const cerrarLinea = () => {
    const limpia = lineaActual.replace(/\s+$/g, '');
    if (limpia.length > 0) {
      lineas.push(limpia);
    }
    lineaActual = '';
    ultimoFinX = null;
  };

  for (const item of items) {
    const str = typeof item.str === 'string' ? item.str : '';
    const y = Array.isArray(item.transform) && item.transform.length >= 6 ? item.transform[5] : null;
    const x = Array.isArray(item.transform) && item.transform.length >= 6 ? item.transform[4] : null;
    const width = typeof item.width === 'number' ? item.width : 0;

    if (y !== null && ultimoY !== null && Math.abs(y - ultimoY) > 2.5 && lineaActual.length > 0) {
      cerrarLinea();
    }

    if (str.length > 0) {
      if (
        lineaActual.length > 0 &&
        x !== null &&
        ultimoFinX !== null &&
        x - ultimoFinX > 1.5 &&
        !lineaActual.endsWith(' ') &&
        !str.startsWith(' ')
      ) {
        lineaActual += ' ';
      }
      lineaActual += str;
    }

    if (y !== null) {
      ultimoY = y;
    }
    if (x !== null) {
      ultimoFinX = x + width;
    }

    if (item.hasEOL) {
      cerrarLinea();
      ultimoY = null;
    }
  }

  cerrarLinea();
  return lineas;
}

/**
 * Construye las líneas del PDF ficticio de demostración a partir de un vector de entrada.
 * Usa alias estables field_0..field_25 = JSON.stringify(valor) para evitar que Helvetica corrompa
 * caracteres Unicode presentes en las claves originales de input_columns (como （, ）, ，, ℃).
 */
export function construirLineasPdfDesdeVector(
  paquete: PaqueteModeloNeutropenia,
  vectorInput: RegistroEntradaNeutropenia,
  titulo = 'CASO FICTICIO / PRUEBA TÉCNICA SIN SIGNIFICADO CLÍNICO',
  subtitulo = 'Demostración local: R-CHOP Ciclo 4. No usar en decisiones clínicas.'
): string[] {
  const lineas: string[] = [
    titulo,
    subtitulo,
    'Formato estable (alias field_0..field_25 = JSON.stringify(valor)):',
  ];

  paquete.input_columns.forEach((col, index) => {
    const valor = Object.prototype.hasOwnProperty.call(vectorInput, col) ? vectorInput[col] : null;
    lineas.push(`field_${index} = ${JSON.stringify(valor)}`);
  });

  return lineas;
}

/**
 * Construye las líneas del PDF ficticio de demostración a partir de test_vectors[0].input.
 */
export function construirLineasPdfDemo(paquete: PaqueteModeloNeutropenia): string[] {
  const vectorRef = paquete.test_vectors?.[0]?.input;
  if (!vectorRef) {
    throw new Error('El paquete no contiene test_vectors[0].input para generar el PDF.');
  }

  return construirLineasPdfDesdeVector(
    paquete,
    vectorRef,
    'CASO FICTICIO / PRUEBA TÉCNICA SIN SIGNIFICADO CLÍNICO',
    'Demostración local: R-CHOP Ciclo 4 (test_vectors[0].input). No usar en decisiones clínicas.'
  );
}

/**
 * Genera los bytes reales de un PDF con jsPDF a partir de líneas arbitrarias.
 */
export function generarPdfDesdeLineasBytes(lineasBase: string[]): Uint8Array {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const margenX = 14;
  const margenSuperior = 16;
  const margenInferior = 16;
  const anchoUtil = doc.internal.pageSize.getWidth() - margenX * 2;
  const altoPagina = doc.internal.pageSize.getHeight();
  const interlineado = 5.2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  let y = margenSuperior;

  const primera = lineasBase[0] ?? 'DOCUMENTO SINTÉTICO';
  const tituloEnvuelto = doc.splitTextToSize(primera, anchoUtil) as string[];
  for (const lineaTitulo of tituloEnvuelto) {
    doc.text(lineaTitulo, margenX, y);
    y += 5.5;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);

  for (let i = 1; i < lineasBase.length; i++) {
    const fragmentos = doc.splitTextToSize(lineasBase[i], anchoUtil) as string[];
    for (const fragmento of fragmentos) {
      if (y + interlineado > altoPagina - margenInferior) {
        doc.addPage();
        y = margenSuperior;
      }
      doc.text(fragmento, margenX, y);
      y += interlineado;
    }
    if (i === 2) {
      y += 2;
    }
  }

  return new Uint8Array(doc.output('arraybuffer'));
}

/**
 * Genera los bytes reales de un PDF con jsPDF (fuente Helvetica pequeña, ajuste de ancho y múltiples páginas).
 */
export function generarPdfFicticioBytes(paquete: PaqueteModeloNeutropenia): Uint8Array {
  return generarPdfDesdeLineasBytes(construirLineasPdfDemo(paquete));
}

/**
 * Genera y descarga en el navegador el PDF ficticio de demostración.
 */
export function descargarPdfFicticioDemo(
  paquete: PaqueteModeloNeutropenia,
  nombreArchivo = 'caso_ficticio_rchop_demo.pdf'
): void {
  const bytes = generarPdfFicticioBytes(paquete);
  const copia = new Uint8Array(bytes.byteLength);
  copia.set(bytes);
  const blob = new Blob([copia.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombreArchivo;
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface CoincidenciaClave {
  colName: string;
  valorRaw: string;
  origenTipo: OrigenVariablePdf;
}

const REGEX_ALIAS_ESTABLE = /^(field_([0-9]|[1-9][0-9]+))\s*=(.*)$/;
const REGEX_NUMERO_FINITO = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

// Etiquetas directas permitidas SOLO como candidatos a revisar (sin asumir unidades ni ciclo)
const REGEX_CANDIDATO_EDAD =
  /^edad(?:\s*\([^)]*\))?\s*(?::|=|\s)\s*([+-]?(?:\d+\.?\d*|\.\d+))(?:\s*(?:años?|anos?|a\.?))?$/i;
const REGEX_CANDIDATO_ECOG =
  /^(?:ps\s+)?ecog\s*(?::|=|\s)\s*([+-]?(?:\d+\.?\d*|\.\d+))$/i;
const REGEX_CANDIDATO_LDH =
  /^ldh(?:\s*(?:serica|sérica|basal|total))?(?:\s*\([^)]*\))?\s*(?::|=|\s)\s*([+-]?(?:\d+\.?\d*|\.\d+))(?:\s*(?:u\/l|ui\/l))?$/i;

function detectarCoincidenciasEnLinea(
  linea: string,
  columnasOrdenadasDesc: Array<{ nombre: string; indice: number }>,
  inputColumns: string[]
): CoincidenciaClave[] {
  const lineaTrim = linea.trim();
  if (!lineaTrim) return [];

  // 1. Verificar únicamente los alias estables field_0..field_25
  const matchAlias = REGEX_ALIAS_ESTABLE.exec(lineaTrim);
  if (matchAlias) {
    const idx = Number(matchAlias[2]);
    if (Number.isInteger(idx) && idx >= 0 && idx < inputColumns.length) {
      return [
        {
          colName: inputColumns[idx],
          valorRaw: matchAlias[3],
          origenTipo: 'alias_field',
        },
      ];
    }
    return [];
  }

  // 2. Verificar claves exactas de paquete.input_columns (las más largas primero)
  for (const col of columnasOrdenadasDesc) {
    if (lineaTrim.startsWith(col.nombre)) {
      const resto = lineaTrim.slice(col.nombre.length);
      const matchIgual = /^\s*=(.*)$/.exec(resto);
      if (matchIgual) {
        return [
          {
            colName: col.nombre,
            valorRaw: matchIgual[1],
            origenTipo: 'clave_exacta',
          },
        ];
      }
    }
  }

  // 3. Etiquetas directas Edad / ECOG / LDH exclusivamente como candidatos a revisar
  const segmentos = lineaTrim
    .split(/[;|]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const candidatos: CoincidenciaClave[] = [];
  for (const seg of segmentos) {
    const mEdad = REGEX_CANDIDATO_EDAD.exec(seg);
    if (mEdad && inputColumns.includes('age')) {
      candidatos.push({
        colName: 'age',
        valorRaw: mEdad[1],
        origenTipo: 'candidato_etiqueta',
      });
      continue;
    }

    const mEcog = REGEX_CANDIDATO_ECOG.exec(seg);
    if (mEcog && inputColumns.includes('ecog')) {
      candidatos.push({
        colName: 'ecog',
        valorRaw: mEcog[1],
        origenTipo: 'candidato_etiqueta',
      });
      continue;
    }

    const mLdh = REGEX_CANDIDATO_LDH.exec(seg);
    if (mLdh && inputColumns.includes('ldh')) {
      candidatos.push({
        colName: 'ldh',
        valorRaw: mLdh[1],
        origenTipo: 'candidato_etiqueta',
      });
    }
  }

  return candidatos;
}

function parsearYValidarValor(
  paquete: PaqueteModeloNeutropenia,
  colName: string,
  valorRaw: string
): { ok: true; valor: ValorEntradaNeutropenia } | { ok: false; error: string } {
  const v = valorRaw.trim();
  if (v === '' || v === 'null') {
    return { ok: true, valor: null };
  }

  const catIdx = paquete.preprocessor.categorical.indexOf(colName);
  const esCategorico = catIdx !== -1;

  if (esCategorico) {
    const categorias = paquete.preprocessor.categories[catIdx] ?? [];
    let parsed: unknown;

    if (v.startsWith('"')) {
      try {
        parsed = JSON.parse(v);
      } catch {
        return {
          ok: false,
          error: `Sintaxis de texto inválida en "${colName}": ${v}`,
        };
      }
      if (typeof parsed !== 'string' && typeof parsed !== 'number') {
        return {
          ok: false,
          error: `Tipo inválido en "${colName}": se esperaba texto o número.`,
        };
      }
    } else if (REGEX_NUMERO_FINITO.test(v)) {
      const num = Number(v);
      if (!Number.isFinite(num)) {
        return {
          ok: false,
          error: `Número no finito en "${colName}": ${v}`,
        };
      }
      parsed = num;
    } else {
      parsed = v;
    }

    const valida = categorias.some((cat) => Object.is(cat, parsed));
    if (!valida) {
      return {
        ok: false,
        error: `Categoría o tipo inválido para "${colName}": ${JSON.stringify(parsed)}.`,
      };
    }

    return { ok: true, valor: parsed as string | number };
  }

  // Campo numérico: rechazar comillas/texto y exigir número finito exacto
  if (v.startsWith('"')) {
    return {
      ok: false,
      error: `Tipo numérico inválido para "${colName}": se recibió texto (${v}).`,
    };
  }

  if (!REGEX_NUMERO_FINITO.test(v)) {
    return {
      ok: false,
      error: `Valor numérico inválido para "${colName}": ${v}.`,
    };
  }

  const numero = Number(v);
  if (!Number.isFinite(numero)) {
    return {
      ok: false,
      error: `Número fuera de rango para "${colName}": ${v}.`,
    };
  }

  return { ok: true, valor: numero };
}

function crearFilasIniciales(paquete: PaqueteModeloNeutropenia): FilaExtraccionVariablePdf[] {
  return paquete.input_columns.map((nombre, orden) => ({
    orden,
    nombre,
    alias: `field_${orden}`,
    valor: null,
    pagina: null,
    fragmentoFuente: null,
    estado: 'faltante',
    detalleError: null,
    origenTipo: null,
    fuentes: [],
  }));
}

function aplicarPaginasSobreFilas(
  paquete: PaqueteModeloNeutropenia,
  paginas: PaginaLineasPdf[],
  filas: FilaExtraccionVariablePdf[],
  indicePorNombre: Map<string, number>,
  columnasOrdenadasDesc: Array<{ nombre: string; indice: number }>,
  metaDocumento?: { categoria?: CategoriaDocIA; id_documento?: string; nombre_archivo: string }
): void {
  const etiquetaArchivo = metaDocumento?.nombre_archivo;

  for (const paginaObj of paginas) {
    for (const linea of paginaObj.lineas) {
      const coincidencias = detectarCoincidenciasEnLinea(
        linea,
        columnasOrdenadasDesc,
        paquete.input_columns
      );
      if (coincidencias.length === 0) continue;

      for (const coincidencia of coincidencias) {
        const idxFila = indicePorNombre.get(coincidencia.colName);
        if (idxFila === undefined) continue;

        const fila = filas[idxFila];
        const fragmento = linea.trim();
        const validacion = parsearYValidarValor(
          paquete,
          coincidencia.colName,
          coincidencia.valorRaw
        );

        const origenDocTexto = etiquetaArchivo
          ? `${etiquetaArchivo}, Pág. ${paginaObj.pagina}`
          : `Pág. ${paginaObj.pagina}`;

        if ('error' in validacion) {
          if (fila.estado !== 'conflicto') {
            fila.estado = 'invalido';
            fila.pagina = paginaObj.pagina;
            fila.fragmentoFuente = fragmento;
            fila.detalleError = validacion.error;
            fila.origenTipo = coincidencia.origenTipo;
          }
          continue;
        }

        const nuevaFuente: FuenteVariablePdf = {
          categoria: metaDocumento?.categoria,
          id_documento: metaDocumento?.id_documento,
          nombre_archivo: etiquetaArchivo ?? 'documento.pdf',
          pagina: paginaObj.pagina,
          fragmento,
          valor: validacion.valor,
          origenTipo: coincidencia.origenTipo,
        };
        fila.fuentes = [...(fila.fuentes ?? []), nuevaFuente];

        const esCandidato = coincidencia.origenTipo === 'candidato_etiqueta';

        if (fila.estado === 'faltante') {
          fila.valor = validacion.valor;
          fila.pagina = paginaObj.pagina;
          fila.fragmentoFuente = fragmento;
          fila.origenTipo = coincidencia.origenTipo;
          if (esCandidato) {
            fila.estado = 'candidato_revisar';
            fila.detalleError =
              'Candidato por etiqueta directa (sin asumir unidades ni ciclo); requiere revisión QF.';
          } else {
            fila.estado = 'extraido';
          }
        } else if (fila.estado === 'extraido' || fila.estado === 'candidato_revisar') {
          if (!Object.is(fila.valor, validacion.valor)) {
            const fuentePrevia = fila.fuentes[0];
            const origenPrevio = fuentePrevia
              ? etiquetaArchivo
                ? `${fuentePrevia.nombre_archivo}, Pág. ${fuentePrevia.pagina}`
                : `Pág. ${fuentePrevia.pagina}`
              : `Pág. ${fila.pagina}`;
            fila.estado = 'conflicto';
            fila.detalleError = `Conflicto: ${JSON.stringify(fila.valor)} (${origenPrevio}) vs ${JSON.stringify(validacion.valor)} (${origenDocTexto})`;
            fila.fragmentoFuente = `${fila.fragmentoFuente} | ${fragmento}`;
          } else if (fila.estado === 'candidato_revisar' && !esCandidato) {
            // Una clave exacta posterior confirma el mismo valor candidato
            fila.estado = 'extraido';
            fila.origenTipo = coincidencia.origenTipo;
            fila.detalleError = null;
          }
        } else if (fila.estado === 'invalido') {
          fila.estado = 'conflicto';
          fila.detalleError = `${fila.detalleError ?? 'Valor inválido'} | También aparece en ${origenDocTexto}`;
          fila.fragmentoFuente = `${fila.fragmentoFuente ?? ''} | ${fragmento}`;
        }
      }
    }
  }
}

/**
 * Parsea texto extraído de páginas de PDF usando claves exactas de input_columns,
 * alias estables field_0..field_25 y etiquetas directas Edad/ECOG/LDH (solo como candidatos).
 */
export function parsearPaginasPdfNeutropenia(
  paquete: PaqueteModeloNeutropenia,
  paginas: PaginaLineasPdf[]
): ResultadoExtraccionPdf {
  const textoDetectado = paginas.some((p) => p.lineas.some((l) => l.trim().length > 0));

  const columnasOrdenadasDesc = paquete.input_columns
    .map((nombre, indice) => ({ nombre, indice }))
    .sort((a, b) => b.nombre.length - a.nombre.length);

  const filas = crearFilasIniciales(paquete);

  const indicePorNombre = new Map<string, number>();
  paquete.input_columns.forEach((nombre, idx) => indicePorNombre.set(nombre, idx));

  if (!textoDetectado) {
    const registroVacio: RegistroEntradaNeutropenia = {};
    for (const nombre of paquete.input_columns) {
      registroVacio[nombre] = null;
    }
    return {
      totalPaginas: paginas.length,
      textoDetectado: false,
      errorGeneral: MENSAJE_PDF_SIN_TEXTO_OCR,
      filas,
      encontradasCount: 0,
      candidatosCount: 0,
      noNulasCount: 0,
      faltantesCount: filas.length,
      conflictosCount: 0,
      invalidasCount: 0,
      registro: registroVacio,
      puedeRevisarYUsar: false,
      coincideVectorReferencia: false,
    };
  }

  aplicarPaginasSobreFilas(paquete, paginas, filas, indicePorNombre, columnasOrdenadasDesc);

  const registro: RegistroEntradaNeutropenia = {};
  let encontradasCount = 0;
  let candidatosCount = 0;
  let noNulasCount = 0;
  let faltantesCount = 0;
  let conflictosCount = 0;
  let invalidasCount = 0;

  for (const fila of filas) {
    if (fila.estado === 'extraido') {
      encontradasCount += 1;
      registro[fila.nombre] = fila.valor;
      if (fila.valor !== null) {
        noNulasCount += 1;
      }
    } else if (fila.estado === 'candidato_revisar') {
      candidatosCount += 1;
      registro[fila.nombre] = fila.valor;
      if (fila.valor !== null) {
        noNulasCount += 1;
      }
    } else if (fila.estado === 'faltante') {
      faltantesCount += 1;
      registro[fila.nombre] = null;
    } else if (fila.estado === 'conflicto') {
      conflictosCount += 1;
      registro[fila.nombre] = null;
    } else {
      invalidasCount += 1;
      registro[fila.nombre] = null;
    }
  }

  const puedeRevisarYUsar =
    textoDetectado &&
    conflictosCount === 0 &&
    invalidasCount === 0 &&
    noNulasCount > 0;

  const refInput = paquete.test_vectors?.[0]?.input;
  const coincideVectorReferencia =
    puedeRevisarYUsar &&
    candidatosCount === 0 &&
    Boolean(refInput) &&
    faltantesCount === 0 &&
    encontradasCount === paquete.input_columns.length &&
    paquete.input_columns.every((col) => Object.is(registro[col], refInput[col]));

  return {
    totalPaginas: paginas.length,
    textoDetectado: true,
    errorGeneral: null,
    filas,
    encontradasCount,
    candidatosCount,
    noNulasCount,
    faltantesCount,
    conflictosCount,
    invalidasCount,
    registro,
    puedeRevisarYUsar,
    coincideVectorReferencia,
  };
}

/**
 * Combina múltiples PDF de un expediente (historia clínica, laboratorio, fórmula, politerapia),
 * conservando fuente/archivo/página por variable, detectando conflictos entre archivos y
 * distinguiendo error_lectura, requiere_OCR, datos_insuficientes y pendiente_revision.
 */
export function combinarPaginasDocumentosNeutropenia(
  paquete: PaqueteModeloNeutropenia,
  documentos: DocumentoPaginasPdfEntrada[]
): ResultadoExtraccionMultiDoc {
  const filas = crearFilasIniciales(paquete);
  const indicePorNombre = new Map<string, number>();
  paquete.input_columns.forEach((nombre, idx) => indicePorNombre.set(nombre, idx));
  const columnasOrdenadasDesc = paquete.input_columns
    .map((nombre, indice) => ({ nombre, indice }))
    .sort((a, b) => b.nombre.length - a.nombre.length);

  let documentosConTexto = 0;
  const documentosSinTexto: string[] = [];
  const documentosConError: Array<{ nombre_archivo: string; error: string }> = [];

  for (const doc of documentos) {
    if (doc.errorLectura) {
      documentosConError.push({
        nombre_archivo: doc.nombre_archivo,
        error: doc.errorLectura,
      });
      continue;
    }

    const tieneTexto = doc.paginas.some((p) => p.lineas.some((l) => l.trim().length > 0));
    if (!tieneTexto) {
      documentosSinTexto.push(doc.nombre_archivo);
      continue;
    }

    documentosConTexto += 1;
    aplicarPaginasSobreFilas(paquete, doc.paginas, filas, indicePorNombre, columnasOrdenadasDesc, {
      categoria: doc.categoria,
      id_documento: doc.id_documento,
      nombre_archivo: doc.nombre_archivo,
    });
  }

  const registro: RegistroEntradaNeutropenia = {};
  let encontradasCount = 0;
  let candidatosCount = 0;
  let noNulasCount = 0;
  let faltantesCount = 0;
  let conflictosCount = 0;
  let invalidasCount = 0;

  for (const fila of filas) {
    if (fila.estado === 'extraido') {
      encontradasCount += 1;
      registro[fila.nombre] = fila.valor;
      if (fila.valor !== null) noNulasCount += 1;
    } else if (fila.estado === 'candidato_revisar') {
      candidatosCount += 1;
      registro[fila.nombre] = fila.valor;
      if (fila.valor !== null) noNulasCount += 1;
    } else if (fila.estado === 'faltante') {
      faltantesCount += 1;
      registro[fila.nombre] = null;
    } else if (fila.estado === 'conflicto') {
      conflictosCount += 1;
      registro[fila.nombre] = null;
    } else {
      invalidasCount += 1;
      registro[fila.nombre] = null;
    }
  }

  const errorLectura = documentosConError.length > 0;
  const requiereOCR =
    !errorLectura && documentosSinTexto.length > 0;

  let estadoSugerido: ResultadoExtraccionMultiDoc['estadoSugerido'];
  let errorGeneral: string | null = null;

  if (errorLectura) {
    estadoSugerido = 'error_lectura';
    errorGeneral = `Error de lectura en ${documentosConError.map((d) => d.nombre_archivo).join(', ')}`;
  } else if (requiereOCR) {
    estadoSugerido = 'requiere_OCR';
    errorGeneral = MENSAJE_PDF_SIN_TEXTO_OCR;
  } else if (documentos.length === 0 || faltantesCount > 0 || noNulasCount === 0) {
    estadoSugerido = 'datos_insuficientes';
  } else {
    estadoSugerido = 'pendiente_revision';
  }

  return {
    totalDocumentos: documentos.length,
    documentosConTexto,
    documentosSinTexto,
    documentosConError,
    requiereOCR,
    errorLectura,
    errorGeneral,
    filas,
    encontradasCount,
    candidatosCount,
    noNulasCount,
    faltantesCount,
    conflictosCount,
    invalidasCount,
    registro,
    estadoSugerido,
  };
}
