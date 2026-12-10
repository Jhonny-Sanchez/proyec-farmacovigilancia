/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import type {
  PaqueteModeloNeutropenia,
  RegistroEntradaNeutropenia,
  ValorEntradaNeutropenia,
} from './motor_neutropenia_types';

export const MENSAJE_PDF_SIN_TEXTO_OCR = 'Se requiere OCR; esta demo admite PDF con texto';

export type EstadoVariablePdf = 'extraido' | 'faltante' | 'conflicto' | 'invalido';

export interface PaginaLineasPdf {
  pagina: number;
  lineas: string[];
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
}

export interface ResultadoExtraccionPdf {
  totalPaginas: number;
  textoDetectado: boolean;
  errorGeneral: string | null;
  filas: FilaExtraccionVariablePdf[];
  encontradasCount: number;
  noNulasCount: number;
  faltantesCount: number;
  conflictosCount: number;
  invalidasCount: number;
  registro: RegistroEntradaNeutropenia;
  puedeRevisarYUsar: boolean;
  coincideVectorReferencia: boolean;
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
 * Construye las líneas del PDF ficticio de demostración a partir de test_vectors[0].input.
 * Usa alias estables field_0..field_25 = JSON.stringify(valor) para evitar que Helvetica corrompa
 * caracteres Unicode presentes en las claves originales de input_columns (como （, ）, ，, ℃).
 */
export function construirLineasPdfDemo(paquete: PaqueteModeloNeutropenia): string[] {
  const vectorRef = paquete.test_vectors?.[0]?.input;
  if (!vectorRef) {
    throw new Error('El paquete no contiene test_vectors[0].input para generar el PDF.');
  }

  const lineas: string[] = [
    'CASO FICTICIO / PRUEBA TÉCNICA SIN SIGNIFICADO CLÍNICO',
    'Demostración local: R-CHOP Ciclo 4 (test_vectors[0].input). No usar en decisiones clínicas.',
    'Formato estable (alias field_0..field_25 = JSON.stringify(valor)):',
  ];

  paquete.input_columns.forEach((col, index) => {
    const valor = Object.prototype.hasOwnProperty.call(vectorRef, col) ? vectorRef[col] : null;
    lineas.push(`field_${index} = ${JSON.stringify(valor)}`);
  });

  return lineas;
}

/**
 * Genera los bytes reales de un PDF con jsPDF (fuente Helvetica pequeña, ajuste de ancho y múltiples páginas).
 */
export function generarPdfFicticioBytes(paquete: PaqueteModeloNeutropenia): Uint8Array {
  const lineasBase = construirLineasPdfDemo(paquete);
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

  const tituloEnvuelto = doc.splitTextToSize(lineasBase[0], anchoUtil) as string[];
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
}

const REGEX_ALIAS_ESTABLE = /^(field_([0-9]|[1-9][0-9]+))\s*=(.*)$/;
const REGEX_NUMERO_FINITO = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function detectarClaveYValorEnLinea(
  linea: string,
  columnasOrdenadasDesc: Array<{ nombre: string; indice: number }>,
  inputColumns: string[]
): CoincidenciaClave | null {
  const lineaTrim = linea.trim();
  if (!lineaTrim) return null;

  // 1. Verificar únicamente los alias estables field_0..field_25
  const matchAlias = REGEX_ALIAS_ESTABLE.exec(lineaTrim);
  if (matchAlias) {
    const idx = Number(matchAlias[2]);
    if (Number.isInteger(idx) && idx >= 0 && idx < inputColumns.length) {
      return {
        colName: inputColumns[idx],
        valorRaw: matchAlias[3],
      };
    }
    return null;
  }

  // 2. Verificar claves exactas de paquete.input_columns (las más largas primero para manejar '=' interno)
  for (const col of columnasOrdenadasDesc) {
    if (lineaTrim.startsWith(col.nombre)) {
      const resto = lineaTrim.slice(col.nombre.length);
      const matchIgual = /^\s*=(.*)$/.exec(resto);
      if (matchIgual) {
        return {
          colName: col.nombre,
          valorRaw: matchIgual[1],
        };
      }
    }
  }

  return null;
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

/**
 * Parsea texto extraído de páginas de PDF usando únicamente claves exactas de input_columns
 * y los alias estables field_0..field_25. Detecta PDF sin texto (OCR), conflictos y tipos inválidos.
 */
export function parsearPaginasPdfNeutropenia(
  paquete: PaqueteModeloNeutropenia,
  paginas: PaginaLineasPdf[]
): ResultadoExtraccionPdf {
  const textoDetectado = paginas.some((p) => p.lineas.some((l) => l.trim().length > 0));

  const columnasOrdenadasDesc = paquete.input_columns
    .map((nombre, indice) => ({ nombre, indice }))
    .sort((a, b) => b.nombre.length - a.nombre.length);

  const filas: FilaExtraccionVariablePdf[] = paquete.input_columns.map((nombre, orden) => ({
    orden,
    nombre,
    alias: `field_${orden}`,
    valor: null,
    pagina: null,
    fragmentoFuente: null,
    estado: 'faltante',
    detalleError: null,
  }));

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
      noNulasCount: 0,
      faltantesCount: filas.length,
      conflictosCount: 0,
      invalidasCount: 0,
      registro: registroVacio,
      puedeRevisarYUsar: false,
      coincideVectorReferencia: false,
    };
  }

  for (const paginaObj of paginas) {
    for (const linea of paginaObj.lineas) {
      const coincidencia = detectarClaveYValorEnLinea(
        linea,
        columnasOrdenadasDesc,
        paquete.input_columns
      );
      if (!coincidencia) continue;

      const idxFila = indicePorNombre.get(coincidencia.colName);
      if (idxFila === undefined) continue;

      const fila = filas[idxFila];
      const fragmento = linea.trim();
      const validacion = parsearYValidarValor(paquete, coincidencia.colName, coincidencia.valorRaw);

      if ('error' in validacion) {
        if (fila.estado !== 'conflicto') {
          fila.estado = 'invalido';
          fila.pagina = paginaObj.pagina;
          fila.fragmentoFuente = fragmento;
          fila.detalleError = validacion.error;
        }
        continue;
      }

      if (fila.estado === 'faltante') {
        fila.valor = validacion.valor;
        fila.pagina = paginaObj.pagina;
        fila.fragmentoFuente = fragmento;
        fila.estado = 'extraido';
      } else if (fila.estado === 'extraido') {
        if (!Object.is(fila.valor, validacion.valor)) {
          fila.estado = 'conflicto';
          fila.detalleError = `Conflicto: ${JSON.stringify(fila.valor)} (Pág. ${fila.pagina}) vs ${JSON.stringify(validacion.valor)} (Pág. ${paginaObj.pagina})`;
          fila.fragmentoFuente = `${fila.fragmentoFuente} | ${fragmento}`;
        }
      } else if (fila.estado === 'invalido') {
        fila.estado = 'conflicto';
        fila.detalleError = `${fila.detalleError ?? 'Valor inválido'} | También aparece en Pág. ${paginaObj.pagina}`;
        fila.fragmentoFuente = `${fila.fragmentoFuente ?? ''} | ${fragmento}`;
      }
    }
  }

  const registro: RegistroEntradaNeutropenia = {};
  let encontradasCount = 0;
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
    noNulasCount,
    faltantesCount,
    conflictosCount,
    invalidasCount,
    registro,
    puedeRevisarYUsar,
    coincideVectorReferencia,
  };
}
