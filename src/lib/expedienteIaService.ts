/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { obtenerEnlacePDF } from '../dataService';
import { fetchSupabaseConRespaldo } from '../supabaseClient';
import type { CategoriaDocIA, ProcedenciaVariableIA, RegistroError } from '../types';
import {
  calcularFingerprintDocumentosIA,
  calcularHashModelo,
  obtenerDocumentosRelevantesIA,
  UMBRAL_EXPERIMENTAL_DEFAULT,
} from './iaEvaluacionUtils';
import { verificarPaquete } from './motor_neutropenia.mjs';
import type { PaqueteModeloNeutropenia } from './motor_neutropenia_types';
import {
  combinarPaginasDocumentosNeutropenia,
  reconstruirLineasDeItemsPdf,
  type DocumentoPaginasPdfEntrada,
  type ItemTextoPdfMin,
  type PaginaLineasPdf,
  type ResultadoExtraccionMultiDoc,
} from './pdfNeutropeniaParser';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

let paqueteVerificadoCache: PaqueteModeloNeutropenia | null = null;
let promesaPaqueteCache: Promise<PaqueteModeloNeutropenia> | null = null;

export async function obtenerPaqueteVerificadoLocal(
  forzarRecarga = false
): Promise<PaqueteModeloNeutropenia> {
  if (paqueteVerificadoCache && !forzarRecarga) {
    return paqueteVerificadoCache;
  }
  if (promesaPaqueteCache && !forzarRecarga) {
    return promesaPaqueteCache;
  }

  promesaPaqueteCache = (async () => {
    const resp = await fetch('/modelo_web_neutropenia.json', { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`No se pudo cargar /modelo_web_neutropenia.json (HTTP ${resp.status}).`);
    }
    const paquete = (await resp.json()) as PaqueteModeloNeutropenia;
    const verificacion = verificarPaquete(paquete);
    if (verificacion.casos !== 101) {
      throw new Error(
        `Se esperaban 101 pruebas de verificación y se ejecutaron ${verificacion.casos}.`
      );
    }
    paqueteVerificadoCache = paquete;
    return paquete;
  })();

  try {
    return await promesaPaqueteCache;
  } finally {
    promesaPaqueteCache = null;
  }
}

export async function extraerPaginasDesdeBytesPdf(bytes: Uint8Array): Promise<PaginaLineasPdf[]> {
  const tareaCarga = pdfjsLib.getDocument({ data: bytes.slice(0) });
  const pdf = await tareaCarga.promise;

  try {
    const paginas: PaginaLineasPdf[] = [];
    for (let numPagina = 1; numPagina <= pdf.numPages; numPagina++) {
      const pagina = await pdf.getPage(numPagina);
      const contenido = await pagina.getTextContent();
      const lineas = reconstruirLineasDeItemsPdf(contenido.items as ItemTextoPdfMin[]);
      paginas.push({ pagina: numPagina, lineas });
    }
    return paginas;
  } finally {
    await pdf.cleanup();
    await tareaCarga.destroy();
  }
}

export interface ArchivoLocalDocIA {
  categoria: CategoriaDocIA;
  idDocumento: string;
  file?: File;
  bytes?: Uint8Array;
}

export interface AnalizarExpedienteParams {
  registro: RegistroError;
  paquete?: PaqueteModeloNeutropenia | null;
  archivosLocales?: ArchivoLocalDocIA[];
  obtenerEnlacePdfFn?: (ruta: string) => Promise<string | null>;
  descargarBytesPdfFn?: (urlFirmada: string) => Promise<Uint8Array>;
  extraerPaginasFn?: (bytes: Uint8Array) => Promise<PaginaLineasPdf[]>;
}

export interface ResultadoAnalisisExpedienteIA {
  paquete: PaqueteModeloNeutropenia;
  extraccion: ResultadoExtraccionMultiDoc;
  documentos_fingerprint: string;
  modelo_formato: string;
  modelo_hash: string;
  umbral_referencia: number;
  procedenciaResumen: ProcedenciaVariableIA[];
  resumenMotivo: string;
}

async function descargarBytesPdfDefault(urlFirmada: string): Promise<Uint8Array> {
  const resp = await fetchSupabaseConRespaldo(urlFirmada);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} al descargar documento.`);
  }
  const buffer = await resp.arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Extrae y combina localmente las variables disponibles de los PDF relevantes
 * (historia_clinica, resultados_laboratorio, formula_medica, politerapia_monoterapia)
 * de UN expediente específico, reutilizando File en memoria y enlaces firmados existentes.
 */
export async function analizarDocumentosExpediente({
  registro,
  paquete,
  archivosLocales = [],
  obtenerEnlacePdfFn = obtenerEnlacePDF,
  descargarBytesPdfFn = descargarBytesPdfDefault,
  extraerPaginasFn = extraerPaginasDesdeBytesPdf,
}: AnalizarExpedienteParams): Promise<ResultadoAnalisisExpedienteIA> {
  const pkg = paquete ?? (await obtenerPaqueteVerificadoLocal());
  const docsRelevantes = obtenerDocumentosRelevantesIA(registro);
  const mapaLocales = new Map<string, ArchivoLocalDocIA>();
  for (const item of archivosLocales) {
    mapaLocales.set(item.idDocumento, item);
  }

  const documentosEntrada: DocumentoPaginasPdfEntrada[] = [];

  for (const { categoria, doc } of docsRelevantes) {
    const local = mapaLocales.get(doc.id_documento);
    try {
      let bytes: Uint8Array | null = null;
      if (local?.bytes) {
        bytes = local.bytes;
      } else if (local?.file) {
        bytes = new Uint8Array(await local.file.arrayBuffer());
      } else if (doc.url) {
        if (doc.url.startsWith('blob:')) {
          documentosEntrada.push({
            categoria,
            id_documento: doc.id_documento,
            nombre_archivo: doc.nombre_archivo,
            paginas: [],
            errorLectura: 'Documento heredado sin archivo en almacenamiento seguro (blob).',
          });
          continue;
        }
        const enlace = await obtenerEnlacePdfFn(doc.url);
        if (!enlace) {
          documentosEntrada.push({
            categoria,
            id_documento: doc.id_documento,
            nombre_archivo: doc.nombre_archivo,
            paginas: [],
            errorLectura: 'No se pudo obtener enlace temporal seguro del documento.',
          });
          continue;
        }
        bytes = await descargarBytesPdfFn(enlace);
      } else {
        documentosEntrada.push({
          categoria,
          id_documento: doc.id_documento,
          nombre_archivo: doc.nombre_archivo,
          paginas: [],
          errorLectura: 'Documento sin archivo PDF asociado.',
        });
        continue;
      }

      const paginas = await extraerPaginasFn(bytes);
      documentosEntrada.push({
        categoria,
        id_documento: doc.id_documento,
        nombre_archivo: doc.nombre_archivo,
        paginas,
      });
    } catch (err) {
      documentosEntrada.push({
        categoria,
        id_documento: doc.id_documento,
        nombre_archivo: doc.nombre_archivo,
        paginas: [],
        errorLectura: err instanceof Error ? err.message : 'Error de lectura PDF.',
      });
    }
  }

  const extraccion = combinarPaginasDocumentosNeutropenia(pkg, documentosEntrada);

  const procedenciaResumen: ProcedenciaVariableIA[] = [];
  for (const fila of extraccion.filas) {
    const primeraFuente = fila.fuentes?.[0];
    if (!primeraFuente) continue;
    procedenciaResumen.push({
      campo: fila.nombre,
      categoria: primeraFuente.categoria ?? 'historia_clinica',
      nombre_archivo: primeraFuente.nombre_archivo,
      pagina: primeraFuente.pagina,
      metodo: primeraFuente.origenTipo,
      unidad_original: fila.unidadOriginal ?? primeraFuente.unidadOriginal ?? null,
      unidad_normalizada: fila.unidadNormalizada ?? primeraFuente.unidadNormalizada ?? null,
      nota_conversion: fila.notaConversion ?? primeraFuente.notaConversion ?? null,
    });
  }

  const faltantesDetalle = extraccion.filas
    .filter((f) => f.estado === 'faltante')
    .map((f) => {
      const razonCorta =
        f.motivoFaltante && !f.motivoFaltante.startsWith('No documentado')
          ? ` (${f.motivoFaltante})`
          : '';
      return `${f.nombre}${razonCorta}`;
    });
  const conflictosNombres = extraccion.filas
    .filter((f) => f.estado === 'conflicto')
    .map((f) => f.nombre);
  const invalidasNombres = extraccion.filas
    .filter((f) => f.estado === 'invalido')
    .map((f) => f.nombre);

  let resumenMotivo = '';
  if (extraccion.estadoSugerido === 'error_lectura') {
    resumenMotivo = extraccion.errorGeneral || 'Error de lectura en documento PDF relevante.';
  } else if (extraccion.estadoSugerido === 'requiere_OCR') {
    resumenMotivo = `PDF sin texto seleccionable (requiere OCR): ${extraccion.documentosSinTexto.join(', ')}.`;
  } else if (extraccion.estadoSugerido === 'datos_insuficientes') {
    const partes: string[] = [
      `Variables detectadas ${extraccion.noNulasCount}/26; faltan ${extraccion.faltantesCount}: ${faltantesDetalle.join(', ')}.`,
    ];
    if (conflictosNombres.length > 0) {
      partes.push(`Conflictos sin resolver: ${conflictosNombres.join(', ')}.`);
    }
    if (invalidasNombres.length > 0) {
      partes.push(`Valores inválidos: ${invalidasNombres.join(', ')}.`);
    }
    resumenMotivo = partes.join(' ');
  } else if (conflictosNombres.length > 0 || invalidasNombres.length > 0) {
    const partes: string[] = [];
    if (conflictosNombres.length > 0) {
      partes.push(`Conflictos por resolver en: ${conflictosNombres.join(', ')}.`);
    }
    if (invalidasNombres.length > 0) {
      partes.push(`Valores inválidos en: ${invalidasNombres.join(', ')}.`);
    }
    resumenMotivo = `${partes.join(' ')} Pendiente revisión QF.`;
  } else {
    resumenMotivo = `26/26 variables detectadas (${extraccion.candidatosCount} candidatos a confirmar, 0 conflictos); pendiente revisión QF.`;
  }

  return {
    paquete: pkg,
    extraccion,
    documentos_fingerprint: calcularFingerprintDocumentosIA(registro),
    modelo_formato: pkg.format,
    modelo_hash: calcularHashModelo(pkg),
    umbral_referencia: pkg.historical_threshold ?? UMBRAL_EXPERIMENTAL_DEFAULT,
    procedenciaResumen,
    resumenMotivo,
  };
}
