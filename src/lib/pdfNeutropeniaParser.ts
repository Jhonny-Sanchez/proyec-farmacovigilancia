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

/**
 * Referencia documental pública de codificación y unidades de variables originales:
 * Mendeley Data DOI: 10.17632/jzsrvtbwsn.1 (data_dictionary.csv,
 * SHA256: 79f877a422bf8dc8910c8af3a12af30b1916ab4739f5ebbb374f4070401c9a0b).
 * Nota: documenta codificaciones/unidades del conjunto fuente; no implica validación clínica.
 */
export const DATA_DICTIONARY_MENDELEY_REF =
  'diccionario de datos de origen (Mendeley Data DOI: 10.17632/jzsrvtbwsn.1, SHA256: 79f877a422bf8dc8910c8af3a12af30b1916ab4739f5ebbb374f4070401c9a0b)';

export type EstadoVariablePdf =
  | 'extraido'
  | 'candidato_revisar'
  | 'faltante'
  | 'conflicto'
  | 'invalido';

export type OrigenVariablePdf =
  | 'clave_exacta'
  | 'alias_field'
  | 'candidato_etiqueta'
  | 'candidato_narrativo'
  | 'candidato_tabla'
  | 'candidato_derivado';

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
  valorOriginal?: string | number | null;
  unidadOriginal?: string | null;
  unidadNormalizada?: string | null;
  notaConversion?: string | null;
  codigoDiccionario?: string | null;
  evidenciaContexto?: string | null;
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
  motivoFaltante?: string | null;
  origenTipo?: OrigenVariablePdf | null;
  valorOriginal?: string | number | null;
  unidadOriginal?: string | null;
  unidadNormalizada?: string | null;
  notaConversion?: string | null;
  codigoDiccionario?: string | null;
  evidenciaContexto?: string | null;
  fuentes?: FuenteVariablePdf[];
}

export interface EvidenciaAlcancePdf {
  dlbcl: string | null;
  rchop: string | null;
  cicloObjetivo: string | null;
  temporalidad: string | null;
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
  evidenciaAlcance?: EvidenciaAlcancePdf;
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
  evidenciaAlcance?: EvidenciaAlcancePdf;
}

export interface ItemTextoPdfMin {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
  width?: number;
}

/**
 * Reconstruye líneas legibles de una página de PDF a partir de los items devueltos por pdfjs-dist.
 * Separa celdas tabulares distantes horizontalmente con ' | ' para preservar tablas.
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

    if (str.trim().length > 0) {
      if (lineaActual.length > 0 && x !== null && ultimoFinX !== null) {
        const gap = x - ultimoFinX;
        if (
          gap > 10 &&
          !/\|\s*$/.test(lineaActual) &&
          !str.trimStart().startsWith('|')
        ) {
          lineaActual += ' | ';
        } else if (gap > 1.5 && !lineaActual.endsWith(' ') && !str.startsWith(' ')) {
          lineaActual += ' ';
        }
      }
      lineaActual += str;
      if (y !== null) {
        ultimoY = y;
      }
      if (x !== null) {
        ultimoFinX = x + width;
      }
    } else if (str.length > 0 && lineaActual.length > 0 && !lineaActual.endsWith(' ') && width <= 10) {
      lineaActual += ' ';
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
    const texto = lineasBase[i];
    if (texto.trim() === '') {
      y += interlineado * 0.6;
      continue;
    }
    const fragmentos = doc.splitTextToSize(texto, anchoUtil) as string[];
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
  valorOriginal?: string | number | null;
  unidadOriginal?: string | null;
  unidadNormalizada?: string | null;
  notaConversion?: string | null;
  codigoDiccionario?: string | null;
  evidenciaContexto?: string | null;
  fragmentoOverride?: string;
}

type EstadoCicloSeccion = 'neutral' | 'cycle1' | 'other_cycle';

const REGEX_ALIAS_ESTABLE = /^(field_([0-9]|[1-9][0-9]+))\s*=(.*)$/;
const REGEX_NUMERO_FINITO = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

// Etiquetas directas simples (compatibilidad con parser previo)
const REGEX_CANDIDATO_EDAD_SIMPLE =
  /^edad(?:\s*\([^)]*\))?\s*(?::|=|\s)\s*([+-]?(?:\d+\.?\d*|\.\d+))(?:\s*(?:años?|anos?|a\.?))?$/i;
const REGEX_CANDIDATO_ECOG_SIMPLE =
  /^(?:ps\s+)?ecog\s*(?::|=|\s)\s*([+-]?(?:\d+\.?\d*|\.\d+))$/i;
const REGEX_CANDIDATO_LDH_SIMPLE =
  /^ldh(?:\s*(?:serica|sérica|basal|total))?(?:\s*\([^)]*\))?\s*(?::|=|\s)\s*([+-]?(?:\d+[.,]?\d*|[.,]\d+))(?:\s*(?:u\/l|ui\/l|iu\/l))?$/i;

// Códigos documentados por el diccionario de datos original (Mendeley DOI 10.17632/jzsrvtbwsn.1)
const COD_YES_NO = '1 = Sí, 2 = No (diccionario Mendeley DOI 10.17632/jzsrvtbwsn.1)';
const COD_GENDER = '1 = Masculino, 2 = Femenino (diccionario Mendeley DOI 10.17632/jzsrvtbwsn.1)';
const COD_EBV =
  '1 = Positivo, 2 = Negativo, NA = No realizado (diccionario Mendeley DOI 10.17632/jzsrvtbwsn.1)';

function normalizarNumeroDecimalStr(raw: string): number | null {
  let s = raw.trim().replace(/\s+/g, '');
  if (!s) return null;
  if (/^\d+,\d+$/.test(s)) {
    s = s.replace(',', '.');
  } else if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d+,\d+\.\d+$/.test(s)) {
    s = s.replace(/,/g, '');
  }
  if (!REGEX_NUMERO_FINITO.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function redondearPrecision(n: number): number {
  return Number(n.toFixed(6));
}

function registrarMotivoFaltante(
  motivosPorCol: Map<string, string>,
  colName: string,
  motivo: string
): void {
  if (!motivosPorCol.has(colName)) {
    motivosPorCol.set(colName, motivo);
  }
}

function esEncabezadoTabla(linea: string): boolean {
  const l = linea.trim().toLowerCase();
  if (!l) return false;
  return /^(?:analito|par[aá]metro|prueba|examen|determinaci[oó]n|variable)\s*(?:\||;|\t|\s{2,})\s*(?:resultado|valor|medici[oó]n)/i.test(
    l
  );
}

function detectarEncabezadoCiclo(linea: string): EstadoCicloSeccion | null {
  const l = linea.trim();
  if (!l) return null;

  // Encabezados explícitos de Primer Ciclo / Ciclo 1
  if (
    /^(?:laboratorios?|paracl[ií]nicos?|resultados?|anal[ií]tica|ex[aá]menes|evoluci[oó]n|resumen)(?:\s+de)?(?:\s*[-–:|]\s*|\s+)(?:primer\s+ciclo|1er\s+ciclo|ciclo\s*(?:1|i)(?!\d)|c1\b)/i.test(
      l
    ) ||
    /^(?:primer\s+ciclo|1er\s+ciclo|ciclo\s*1(?!\d))\s*(?:[-–:|].*)?$/i.test(l)
  ) {
    if (l.split(/\s+/).length <= 10 || /[-–:|]/.test(l)) {
      return 'cycle1';
    }
  }

  // Encabezados explícitos de otros ciclos (2..6) o post-desenlace
  if (
    /^(?:laboratorios?|paracl[ií]nicos?|resultados?|anal[ií]tica|ex[aá]menes|evoluci[oó]n|resumen)(?:\s+de)?(?:\s*[-–:|]\s*|\s+)(?:segundo|tercer|cuarto|quinto|sexto|ciclo\s*(?:[2-9]|ii|iii|iv|v|vi)\b|c[2-9]\b|desenlace|post[-\s]?tratamiento)/i.test(
      l
    ) ||
    /^(?:segundo|tercer|cuarto|quinto|sexto)\s+ciclo\s*[:|-]?$/i.test(l) ||
    /^ciclo\s*[2-9]\s*[:|-]?$/i.test(l)
  ) {
    return 'other_cycle';
  }

  // Encabezados neutros no vinculados a ciclo (reinician contexto de ciclo)
  if (
    /^(?:examen\s+f[ií]sico|signos\s+vitales|plan(?:\s+de\s+manejo)?|recomendaciones|signos\s+de\s+alarma|indicaciones|antecedentes(?:\s+familiares|\s+personales)?|motivo\s+de\s+consulta|enfermedad\s+actual|diagn[oó]stico|resumen\s+cl[ií]nico)\s*[:|-]?$/i.test(
      l
    )
  ) {
    return 'neutral';
  }

  return null;
}

function esLineaEstructuralTablaOClave(
  linea: string,
  columnasOrdenadasDesc: Array<{ nombre: string; indice: number }>
): 'kv' | 'header' | 'tabla' | 'prose' {
  const t = linea.trim();
  if (!t) return 'prose';
  if (REGEX_ALIAS_ESTABLE.test(t)) return 'kv';
  for (const col of columnasOrdenadasDesc) {
    if (t.startsWith(col.nombre) && /^\s*=/.test(t.slice(col.nombre.length))) {
      return 'kv';
    }
  }
  if (detectarEncabezadoCiclo(t) !== null) return 'header';
  if (esEncabezadoTabla(t)) return 'header';
  if (t.includes('|') || t.includes('\t')) return 'tabla';
  return 'prose';
}

function removerFrasesMetaCicloObjetivo(texto: string): string {
  return texto
    .replace(
      /\b(?:consulta\s+)?previ[oa]\s+al\s+(?:cuarto|4[°º]?)\s+ciclo\b/gi,
      ' '
    )
    .replace(/\bantes\s+del\s+(?:cuarto\s+)?ciclo\s*4\b/gi, ' ')
    .replace(/\bpara\s+(?:el\s+)?(?:cuarto\s+ciclo|ciclo\s*4)\b/gi, ' ')
    .replace(/\bcandidat[oa]\s+a\s+(?:cuarto\s+ciclo|ciclo\s*4)\b/gi, ' ')
    .replace(/\bobjetivo\s*[:=]?\s*.*?(?:cuarto\s+ciclo|ciclo\s*4)\b/gi, ' ')
    .replace(/\bha\s+recibido\s+(?:tres|3)\s+ciclos\b/gi, ' ');
}

function detectarCicloInline(texto: string): EstadoCicloSeccion | null {
  const limpio = removerFrasesMetaCicloObjetivo(texto);
  const tieneCiclo1 =
    /\b(?:primer\s+ciclo|1er\s+ciclo|1°\s+ciclo|ciclo\s*(?:1|i)(?!\d)|c1\b|post[-\s]?c1\b)\b/i.test(
      limpio
    );
  const tieneOtroCiclo =
    /\b(?:segundo|tercer|cuarto|quinto|sexto)\s+ciclo\b/i.test(limpio) ||
    /\bciclo\s*(?:[2-9]|ii|iii|iv|v|vi)\b/i.test(limpio) ||
    /\b(?:c[2-9]|post[-\s]?c[2-9]|desenlace\s+final|seguimiento\s+tard[ií]o)\b/i.test(limpio);

  if (tieneCiclo1 && !tieneOtroCiclo) return 'cycle1';
  if (tieneOtroCiclo && !tieneCiclo1) return 'other_cycle';
  if (tieneCiclo1 && tieneOtroCiclo) return 'other_cycle'; // Ambiguo/mixto: no asumir ciclo 1
  return null;
}

function detectarReferenciaBasal(texto: string): boolean {
  return /\b(?:basal|al\s+diagn[oó]stico|inicial|pre[-\s]?tratamiento|previo\s+a\s+quimioterapia)\b/i.test(
    texto
  );
}

function esClausulaCondicionalOAlarma(clausula: string): boolean {
  const t = clausula.trim();
  if (!t) return false;
  if (
    /^(?:signos?\s+de\s+alarma|recomendaci[oó]n(?:es)?|indicaci[oó]n(?:es)?|plan\s+de\s+contingencia|educaci[oó]n\s+al\s+paciente|pautas?\s+de\s+alarma)\b/i.test(
      t
    )
  ) {
    return true;
  }
  return /\b(?:acudir\s+a\s+urgencias|consultar\s+(?:de\s+inmediato\s+)?si|en\s+caso\s+de\s+(?:presentar|fiebre|infecci[oó]n|sangrado)|si\s+(?:presenta|aparece|desarrolla|llega\s+a)|vigilar\s+(?:aparici[oó]n\s+de|si)|riesgo\s+(?:futuro|potencial|latente)\s+de|riesgo\s+de\s+(?:neutropenia|infecci[oó]n|fiebre|sepsis)|se\s+recomienda\s+(?:repetir|control|vigilar|suspender)|meta\s+terap[eé]utica|umbral\s+de\s+(?:alarma|transfusi[oó]n|suspensi[oó]n)|si\s+anc\s*<|si\s+plaquetas\s*<)\b/i.test(
    t
  );
}

function esClausulaHistoriaFamiliar(clausula: string): boolean {
  return /\b(?:antecedentes?\s+familiares?|historia\s+familiar|familiar(?:es)?\s+(?:de|con|sin)|madre|padre|hermano|hermana|abuelo|abuela|t[ií]o|t[ií]a)\b/i.test(
    clausula
  );
}

function sanitizarClausulaParaExtraccion(clausula: string): string {
  return clausula
    // Identificaciones y documentos administrativos
    .replace(
      /\b(?:cc|c\.c\.|ti|t\.i\.|ce|c\.e\.|dni|nit|nuip|pasaporte)\s*[:.#-]?\s*\d[\d.\s-]{2,}\d/gi,
      ' '
    )
    .replace(
      /\b(?:id\s*historia|historia\s*(?:cl[ií]nica|n[o°.]?)?|nro\.?\s*historia|hc\s*#?)\s*[:.#-]?\s*\d[\d-]*/gi,
      ' '
    )
    .replace(
      /\b(?:tel[eé]fono|tel|cel(?:ular)?|fax|ext(?:ensi[oó]n)?)\s*[:.#-]?\s*[\d\s()+-]{5,}/gi,
      ' '
    )
    .replace(/\bfecha(?:\s+de\s+[a-záéíóú]+)?\s*[:=]?\s*\d{1,4}[-/]\d{1,2}[-/]\d{1,4}\b/gi, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, ' ')
    .replace(/\b\d{4}-\d{1,2}-\d{1,2}\b/g, ' ')
    // Signos vitales y antropometría actuales (sin tocar "fiebre superior a 38 °C")
    .replace(/\bta\s*[:=]?\s*\d{2,3}\s*\/\s*\d{2,3}\b/gi, ' ')
    .replace(/\b(?:fc|fr|sato2|spo2)\s*[:=]?\s*\d+(?:[.,]\d+)?\s*%?/gi, ' ')
    .replace(
      /\b(?:temperatura|temp|t°)\s*[:=]?\s*\d{2}(?:[.,]\d+)?(?:\s*°?\s*c)?\b/gi,
      ' '
    )
    .replace(/\bpeso\s*[:=]?\s*\d+(?:[.,]\d+)?(?:\s*kg)?\b/gi, ' ')
    .replace(/\btalla\s*[:=]?\s*\d+(?:[.,]\d+)?(?:\s*(?:cm|m))?\b/gi, ' ')
    .replace(/\bsuperficie(?:\s+corporal)?\s*[:=]?\s*\d+(?:[.,]\d+)?(?:\s*m2)?\b/gi, ' ');
}

function evaluarNegacionEnContexto(textoPrevio: string, negacionClausula: boolean): boolean {
  const previo = textoPrevio.toLowerCase();
  const idxAfirmacion = Math.max(
    previo.lastIndexOf('pero sí'),
    previo.lastIndexOf('pero si'),
    previo.lastIndexOf('sin embargo'),
    previo.lastIndexOf('aunque sí'),
    previo.lastIndexOf('aunque si')
  );
  const tramo = idxAfirmacion !== -1 ? previo.slice(idxAfirmacion) : previo;

  const tieneNegacionLocal =
    /(?:^|[,;.\s])(?:no\s+(?:presenta|refiere|tiene|padece|reporta|evidencia|muestra|document[oó]|tuvo|hubo)|niega(?:\s+antecedente(?:s)?(?:\s+personal(?:es)?)?(?:\s+de)?)?|sin(?:\s+antecedente(?:s)?(?:\s+personal(?:es)?)?(?:\s+de)?)?|ausencia\s+de|negativ[oa]\s+para|descarta|no\s+antecedente\s+de)\b[^.;]*$/i.test(
      tramo
    );

  if (tieneNegacionLocal) return true;
  if (idxAfirmacion !== -1) return false;
  return negacionClausula;
}

interface ConversionUnidadResultado {
  ok: true;
  valorNormalizado: number;
  unidadOriginal: string;
  unidadNormalizada: string;
  notaConversion: string;
}

interface ConversionUnidadError {
  ok: false;
  motivo: string;
}

function normalizarUnidadLaboratorio(
  tipoAnalito:
    | 'hb_alb'
    | 'conteo_1e9'
    | 'rbc_1e12'
    | 'enzima_ul'
    | 'crp_mgl'
    | 'b2m_ngml',
  valorBruto: number,
  unidadRaw: string | null | undefined,
  permitirSinUnidad: boolean
): ConversionUnidadResultado | ConversionUnidadError {
  const u = (unidadRaw ?? '').trim();
  const uNorm = u.toLowerCase().replace(/\s+/g, '');

  if (!uNorm) {
    if (permitirSinUnidad && tipoAnalito === 'enzima_ul') {
      return {
        ok: true,
        valorNormalizado: valorBruto,
        unidadOriginal: 'sin unidad explícita',
        unidadNormalizada: 'U/L',
        notaConversion:
          `Sin unidad explícita en PDF; no se convirtió. Unidad esperada U/L según ${DATA_DICTIONARY_MENDELEY_REF}.`,
      };
    }
    return {
      ok: false,
      motivo: 'Valor detectado sin unidad explícita; se evita asumir o convertir sin evidencia.',
    };
  }

  if (tipoAnalito === 'hb_alb') {
    if (/^(?:g\/l|gr\/l|g\/litro)$/.test(uNorm)) {
      return {
        ok: true,
        valorNormalizado: valorBruto,
        unidadOriginal: u,
        unidadNormalizada: 'g/L',
        notaConversion: `Unidad g/L conforme a ${DATA_DICTIONARY_MENDELEY_REF}.`,
      };
    }
    if (/^(?:g\/dl|gr\/dl|g%)$/.test(uNorm)) {
      const conv = redondearPrecision(valorBruto * 10);
      return {
        ok: true,
        valorNormalizado: conv,
        unidadOriginal: u,
        unidadNormalizada: 'g/L',
        notaConversion: `Convertido ${valorBruto} ${u} -> ${conv} g/L (x10 según unidad g/L en ${DATA_DICTIONARY_MENDELEY_REF}).`,
      };
    }
    return { ok: false, motivo: `Unidad no reconocida para g/L: "${u}".` };
  }

  if (tipoAnalito === 'conteo_1e9') {
    if (
      /^(?:x?10\^?9\/l|10\*9\/l|10e9\/l|10⁹\/l|g\/l|k\/[uµ]l|x?10\^?3\/(?:[uµ]|mc)?l|x?10\^?3\/mm3|miles\/(?:[uµ]l|mm3))$/.test(
        uNorm
      )
    ) {
      return {
        ok: true,
        valorNormalizado: valorBruto,
        unidadOriginal: u,
        unidadNormalizada: 'x10^9/L',
        notaConversion: `Unidad ${u} equivalente a x10^9/L conforme a ${DATA_DICTIONARY_MENDELEY_REF}.`,
      };
    }
    if (
      /^(?:c[eé]lulas?\/(?:[uµ]l|microlitro|microlitros|mm3|mm³)|c[eé]l\/(?:[uµ]l|mm3)|\/(?:[uµ]l|mcl|mm3|mm³)|x?10\^?6\/l)$/.test(
        uNorm
      )
    ) {
      const conv = redondearPrecision(valorBruto * 0.001);
      return {
        ok: true,
        valorNormalizado: conv,
        unidadOriginal: u,
        unidadNormalizada: 'x10^9/L',
        notaConversion: `Convertido ${valorBruto} ${u} -> ${conv} x10^9/L (/1000 según unidad x10^9/L en ${DATA_DICTIONARY_MENDELEY_REF}).`,
      };
    }
    return { ok: false, motivo: `Unidad no reconocida para x10^9/L: "${u}".` };
  }

  if (tipoAnalito === 'rbc_1e12') {
    if (
      /^(?:x?10\^?12\/l|10\*12\/l|10e12\/l|t\/l|x?10\^?6\/(?:[uµ]l|mm3)|millones\/(?:[uµ]l|mm3)|m\/[uµ]l)$/.test(
        uNorm
      )
    ) {
      return {
        ok: true,
        valorNormalizado: valorBruto,
        unidadOriginal: u,
        unidadNormalizada: 'x10^12/L',
        notaConversion: `Unidad ${u} equivalente a x10^12/L conforme a ${DATA_DICTIONARY_MENDELEY_REF}.`,
      };
    }
    if (/^(?:c[eé]lulas?\/(?:[uµ]l|microlitro|mm3)|\/(?:[uµ]l|mm3))$/.test(uNorm)) {
      const conv = redondearPrecision(valorBruto * 1e-6);
      return {
        ok: true,
        valorNormalizado: conv,
        unidadOriginal: u,
        unidadNormalizada: 'x10^12/L',
        notaConversion: `Convertido ${valorBruto} ${u} -> ${conv} x10^12/L (según ${DATA_DICTIONARY_MENDELEY_REF}).`,
      };
    }
    return { ok: false, motivo: `Unidad no reconocida para x10^12/L: "${u}".` };
  }

  if (tipoAnalito === 'enzima_ul') {
    if (/^(?:u\/l|ui\/l|iu\/l)$/.test(uNorm)) {
      return {
        ok: true,
        valorNormalizado: valorBruto,
        unidadOriginal: u,
        unidadNormalizada: 'U/L',
        notaConversion: `Unidad U/L conforme a ${DATA_DICTIONARY_MENDELEY_REF}.`,
      };
    }
    return { ok: false, motivo: `Unidad no reconocida para U/L: "${u}".` };
  }

  if (tipoAnalito === 'crp_mgl') {
    if (/^mg\/l$/.test(uNorm)) {
      return {
        ok: true,
        valorNormalizado: valorBruto,
        unidadOriginal: u,
        unidadNormalizada: 'mg/L',
        notaConversion: `Unidad mg/L conforme a ${DATA_DICTIONARY_MENDELEY_REF}.`,
      };
    }
    if (/^mg\/dl$/.test(uNorm)) {
      const conv = redondearPrecision(valorBruto * 10);
      return {
        ok: true,
        valorNormalizado: conv,
        unidadOriginal: u,
        unidadNormalizada: 'mg/L',
        notaConversion: `Convertido ${valorBruto} ${u} -> ${conv} mg/L (x10 según unidad mg/L en ${DATA_DICTIONARY_MENDELEY_REF}).`,
      };
    }
    return { ok: false, motivo: `Unidad no reconocida para mg/L: "${u}".` };
  }

  // b2m_ngml: data_dictionary.csv usa ng/mL (equivalencia exacta 1 microgramo/L = 1 ng/mL)
  if (/^ng\/ml$/.test(uNorm)) {
    return {
      ok: true,
      valorNormalizado: valorBruto,
      unidadOriginal: u,
      unidadNormalizada: 'ng/mL',
      notaConversion: `Unidad ng/mL conforme a ${DATA_DICTIONARY_MENDELEY_REF}.`,
    };
  }
  if (/^(?:microgramos?\/l|[uµ]g\/l|mcg\/l)$/.test(uNorm)) {
    return {
      ok: true,
      valorNormalizado: valorBruto,
      unidadOriginal: u,
      unidadNormalizada: 'ng/mL',
      notaConversion: `Equivalencia exacta 1 ${u} = 1 ng/mL (unidad ng/mL en ${DATA_DICTIONARY_MENDELEY_REF}).`,
    };
  }
  if (/^mg\/l$/.test(uNorm)) {
    const conv = redondearPrecision(valorBruto * 1000);
    return {
      ok: true,
      valorNormalizado: conv,
      unidadOriginal: u,
      unidadNormalizada: 'ng/mL',
      notaConversion: `Convertido ${valorBruto} mg/L -> ${conv} ng/mL (x1000 según unidad ng/mL en ${DATA_DICTIONARY_MENDELEY_REF}).`,
    };
  }
  if (/^mg\/dl$/.test(uNorm)) {
    const conv = redondearPrecision(valorBruto * 10000);
    return {
      ok: true,
      valorNormalizado: conv,
      unidadOriginal: u,
      unidadNormalizada: 'ng/mL',
      notaConversion: `Convertido ${valorBruto} mg/dL -> ${conv} ng/mL (x10000 según unidad ng/mL en ${DATA_DICTIONARY_MENDELEY_REF}).`,
    };
  }
  return { ok: false, motivo: `Unidad no reconocida para ng/mL: "${u}".` };
}

function detectarEvidenciaAlcanceEnTexto(
  texto: string,
  archivo: string,
  pagina: number,
  alcance: EvidenciaAlcancePdf
): void {
  const cita = `${archivo} (pág. ${pagina}): "${texto.trim().slice(0, 140)}"`;
  if (!alcance.dlbcl) {
    if (
      /\b(?:linfoma\s+difuso\s+de\s+c[eé]lulas\s+b\s+grandes|diffuse\s+large\s+b[-\s]*cell\s+lymphoma|dlbcl|ldcbg)\b/i.test(
        texto
      )
    ) {
      alcance.dlbcl = cita;
    }
  }
  if (!alcance.rchop) {
    if (/\b(?:r[-\s]?chop(?:-?21)?)\b/i.test(texto)) {
      alcance.rchop = cita;
    }
  }
  if (!alcance.cicloObjetivo) {
    if (
      /\b(?:previ[oa]\s+al\s+cuarto\s+ciclo|antes\s+del\s+(?:cuarto\s+)?ciclo\s*4|cuarto\s+ciclo|ciclo\s*4)\b/i.test(
        texto
      )
    ) {
      alcance.cicloObjetivo = cita;
    }
  }
  if (!alcance.temporalidad) {
    if (/\b(?:primer\s+ciclo|ciclo\s*1(?!\d)|basal)\b/i.test(texto)) {
      alcance.temporalidad = cita;
    }
  }
}

function extraerCandidatosDeUnidadClinica(
  textoOriginal: string,
  inputColumns: string[],
  paquete: PaqueteModeloNeutropenia,
  cicloEfectivo: EstadoCicloSeccion,
  esTabla: boolean,
  motivosPorCol: Map<string, string>
): CoincidenciaClave[] {
  const resultado: CoincidenciaClave[] = [];
  const t = sanitizarClausulaParaExtraccion(textoOriginal);
  if (!t.trim()) return resultado;

  const tieneCol = (col: string) => inputColumns.includes(col);
  const metodo: OrigenVariablePdf = esTabla ? 'candidato_tabla' : 'candidato_narrativo';
  const etiquetaContexto =
    cicloEfectivo === 'cycle1'
      ? esTabla
        ? 'Primer ciclo (sección/tabla)'
        : 'Primer ciclo'
      : cicloEfectivo === 'other_cycle'
        ? 'Otro ciclo / post-desenlace'
        : detectarReferenciaBasal(t)
          ? 'Basal'
          : 'Contexto clínico general';

  // 1. Etiquetas directas simples (compatibilidad con filas cortas)
  const segsSimples = t
    .split(/[;|]/)
    .map((s) => s.trim())
    .filter(Boolean);
  let capturadoSimple = false;
  for (const seg of segsSimples) {
    const mEdad = REGEX_CANDIDATO_EDAD_SIMPLE.exec(seg);
    if (mEdad && tieneCol('age')) {
      const n = normalizarNumeroDecimalStr(mEdad[1]);
      if (n !== null && n >= 0 && n <= 120) {
        resultado.push({
          colName: 'age',
          valorRaw: String(n),
          origenTipo: 'candidato_etiqueta',
          valorOriginal: mEdad[1],
          unidadOriginal: 'años',
          unidadNormalizada: 'años',
          evidenciaContexto: etiquetaContexto,
        });
        capturadoSimple = true;
        continue;
      }
    }
    const mEcog = REGEX_CANDIDATO_ECOG_SIMPLE.exec(seg);
    if (mEcog && tieneCol('ecog')) {
      const n = normalizarNumeroDecimalStr(mEcog[1]);
      if (n !== null && n >= 0 && n <= 5 && cicloEfectivo !== 'other_cycle') {
        resultado.push({
          colName: 'ecog',
          valorRaw: String(n),
          origenTipo: 'candidato_etiqueta',
          valorOriginal: mEcog[1],
          codigoDiccionario: `Escala ECOG 0..5 (${DATA_DICTIONARY_MENDELEY_REF})`,
          evidenciaContexto: etiquetaContexto,
        });
        capturadoSimple = true;
        continue;
      }
    }
    const mLdh = REGEX_CANDIDATO_LDH_SIMPLE.exec(seg);
    if (mLdh && tieneCol('ldh')) {
      const n = normalizarNumeroDecimalStr(mLdh[1]);
      if (n !== null) {
        if (cicloEfectivo === 'other_cycle') {
          registrarMotivoFaltante(
            motivosPorCol,
            'ldh',
            'LDH detectada en otro ciclo (no basal ni ciclo 1); descartada para evitar fuga temporal.'
          );
        } else {
          const uMatch = seg.match(/\b(u\/l|ui\/l|iu\/l)\b/i);
          const conv = normalizarUnidadLaboratorio('enzima_ul', n, uMatch?.[1] ?? null, true);
          if (conv.ok === true) {
            resultado.push({
              colName: 'ldh',
              valorRaw: String(conv.valorNormalizado),
              origenTipo: 'candidato_etiqueta',
              valorOriginal: mLdh[1],
              unidadOriginal: conv.unidadOriginal,
              unidadNormalizada: conv.unidadNormalizada,
              notaConversion: conv.notaConversion,
              evidenciaContexto: cicloEfectivo === 'cycle1' ? 'Primer ciclo' : 'Basal',
            });
            capturadoSimple = true;
          }
        }
      }
    }
  }
  if (capturadoSimple && segsSimples.length === resultado.length && !esTabla) {
    return resultado;
  }

  const yaAgregado = (col: string) => resultado.some((r) => r.colName === col);

  // Ignorar cláusulas condicionales, recomendaciones, signos de alarma o riesgo futuro para mediciones/síntomas
  const esCondicional = esClausulaCondicionalOAlarma(t);
  const esFamiliar = esClausulaHistoriaFamiliar(t);

  // 2. Sexo / Género (gender（1=male，2=female）)
  const colGender = inputColumns.find((c) => c.startsWith('gender'));
  if (colGender && !yaAgregado(colGender) && !esFamiliar) {
    if (
      /\b(?:sexo|g[eé]nero)\s*(?:\||:|=|\s)\s*(?:masculino|hombre|var[oó]n|m\b)\b/i.test(t) ||
      /\bpaciente\s+(?:masculino|hombre|var[oó]n)\b/i.test(t)
    ) {
      resultado.push({
        colName: colGender,
        valorRaw: '1',
        origenTipo: metodo,
        codigoDiccionario: COD_GENDER,
        evidenciaContexto: 'Demográfico basal',
      });
    } else if (
      /\b(?:sexo|g[eé]nero)\s*(?:\||:|=|\s)\s*(?:femenino|femenina|mujer|f\b)\b/i.test(t) ||
      /\bpaciente\s+(?:femenin[oa]|mujer)\b/i.test(t)
    ) {
      resultado.push({
        colName: colGender,
        valorRaw: '2',
        origenTipo: metodo,
        codigoDiccionario: COD_GENDER,
        evidenciaContexto: 'Demográfico basal',
      });
    }
  }

  // 3. Edad (age)
  if (tieneCol('age') && !yaAgregado('age') && !esFamiliar) {
    const mEdad =
      /\bedad\s*(?:\||:|=|\s)*\s*(\d{1,3})\s*(?:a[ñn]os?|a\b)(?:\s+\d{1,2}\s*m\b)?/i.exec(t) ||
      /\bedad\s*(?:\||:|=|\s)*\s*(\d{1,3})\b/i.exec(t) ||
      /\bpaciente(?:\s+(?:masculino|femenin[oa]|hombre|mujer))?\s+de\s+(\d{1,3})\s*a[ñn]os\b/i.exec(
        t
      ) ||
      /\b(\d{1,3})\s*a[ñn]os\s+de\s+edad\b/i.exec(t) ||
      /(?:^|[,;]\s*|\b(?:masculino|femenin[oa]|hombre|mujer)\s+(?:de\s+)?)(\d{1,3})\s*a[ñn]os\b/i.exec(
        t
      );
    if (mEdad) {
      const edadNum = Number(mEdad[1]);
      if (Number.isInteger(edadNum) && edadNum >= 0 && edadNum <= 120) {
        resultado.push({
          colName: 'age',
          valorRaw: String(edadNum),
          origenTipo: metodo,
          valorOriginal: mEdad[1],
          unidadOriginal: 'años',
          unidadNormalizada: 'años',
          evidenciaContexto: 'Demográfico basal',
        });
      }
    }
  }

  // 4. ECOG (preservando explícitamente 0)
  if (tieneCol('ecog') && !yaAgregado('ecog') && !esCondicional) {
    const mEcog = /\b(?:escala\s+|ps\s+)?ecog\s*(?:\||:|=|\s)*\s*([0-5])\b/i.exec(t);
    if (mEcog) {
      if (cicloEfectivo === 'other_cycle') {
        registrarMotivoFaltante(
          motivosPorCol,
          'ecog',
          'ECOG detectado en otro ciclo (no basal/pre-ciclo); descartado.'
        );
      } else {
        resultado.push({
          colName: 'ecog',
          valorRaw: mEcog[1],
          origenTipo: metodo,
          valorOriginal: mEcog[1],
          codigoDiccionario: `Escala ECOG 0..5 (${DATA_DICTIONARY_MENDELEY_REF})`,
          evidenciaContexto: etiquetaContexto,
        });
      }
    }
  }

  // 5. Ann Arbor Stage
  if (tieneCol('ann_arbor_stage') && !yaAgregado('ann_arbor_stage') && !esCondicional) {
    const idxCat = paquete.preprocessor.categorical.indexOf('ann_arbor_stage');
    const cats = (idxCat !== -1 ? paquete.preprocessor.categories[idxCat] : []) as string[];
    const mAnn =
      /\b(?:estadio(?:\s+cl[ií]nico)?\s+)?ann\s*[- ]?arbor\s*(?:\||:|=|\s)+\s*(IV[AB]?|III[ABS]?|IIEA|IIE|IIA|IIB|IEA|IE|IA|IB|AI|I)\b/i.exec(
        t
      ) ||
      /\bestadio(?:\s+cl[ií]nico)?\s*(?:\||:|=|\s)+\s*(IV[AB]?|III[ABS]?|IIEA|IIE|IIA|IIB|IEA|IE|IA|IB)\b/i.exec(
        t
      );
    if (mAnn) {
      const candidato = mAnn[1].toUpperCase();
      const matchExacto = cats.find((c) => typeof c === 'string' && c === candidato);
      if (matchExacto) {
        resultado.push({
          colName: 'ann_arbor_stage',
          valorRaw: JSON.stringify(matchExacto),
          origenTipo: metodo,
          evidenciaContexto: 'Estadificación basal',
        });
      }
    }
  }

  // 6. IPI score & IPI risk
  if (tieneCol('ipi_score') && !yaAgregado('ipi_score') && !esCondicional) {
    const mIpi = /\b(?:puntaje\s+|score\s+|[ií]ndice\s+)?ipi(?:\s*(?:score|puntaje))?\s*(?:\||:|=|\s)*\s*([0-5])\b/i.exec(
      t
    );
    if (mIpi) {
      if (cicloEfectivo === 'other_cycle') {
        registrarMotivoFaltante(
          motivosPorCol,
          'ipi_score',
          'IPI detectado fuera de contexto basal; descartado.'
        );
      } else {
        resultado.push({
          colName: 'ipi_score',
          valorRaw: mIpi[1],
          origenTipo: metodo,
          valorOriginal: mIpi[1],
          codigoDiccionario: `Puntaje IPI 0..5 (${DATA_DICTIONARY_MENDELEY_REF})`,
          evidenciaContexto: 'Estadificación basal',
        });
      }
    }
  }

  if (tieneCol('ipi_risk') && !yaAgregado('ipi_risk')) {
    const tieneContextoIpi = /\b(?:ipi|categor[ií]a(?:\s+de\s+riesgo)?)\b/i.test(t);
    if (tieneContextoIpi && cicloEfectivo !== 'other_cycle') {
      let riesgoCat: string | null = null;
      if (
        /\bhigh[\s-]*intermediate(?:\s+risk)?\b/i.test(t) ||
        /\b(?:riesgo\s+)?intermedio[\s-]*alto\b/i.test(t)
      ) {
        riesgoCat = 'High-intermediate risk';
      } else if (
        /\blow[\s-]*intermediate(?:\s+risk)?\b/i.test(t) ||
        /\b(?:riesgo\s+)?intermedio[\s-]*bajo\b/i.test(t)
      ) {
        riesgoCat = 'Low-intermediate risk';
      } else if (/\bhigh\s+risk\b/i.test(t) || /\b(?:alto\s+riesgo|riesgo\s+alto)\b/i.test(t)) {
        riesgoCat = 'High risk';
      } else if (/\blow\s+risk\b/i.test(t) || /\b(?:bajo\s+riesgo|riesgo\s+bajo)\b/i.test(t)) {
        riesgoCat = 'Low risk';
      }

      if (riesgoCat) {
        const idxCat = paquete.preprocessor.categorical.indexOf('ipi_risk');
        const cats = idxCat !== -1 ? paquete.preprocessor.categories[idxCat] : [];
        if (cats.includes(riesgoCat)) {
          resultado.push({
            colName: 'ipi_risk',
            valorRaw: JSON.stringify(riesgoCat),
            origenTipo: metodo,
            evidenciaContexto: 'Categoría de riesgo IPI basal',
          });
        }
      }
    }
  }

  const evaluarRespuestaPostpuesta = (
    posterior: string
  ): 'yes' | 'no' | 'unknown' | null => {
    const p = posterior.trim();
    if (!p) return null;

    // 1) Desconocido / no estudiado / pendiente / NA (siempre antes de 'no')
    if (
      /^(?:(?:\||:|=|-)\s*|\s*)(?:desconocid[oa]|no\s+(?:conocid[oa]|estudiad[oa]|evaluad[oa]|documentad[oa]|referid[oa]|disponible|precisad[oa]|valorad[oa]|determinad[oa]|se\s+sabe)|pendiente|indeterminad[oa]|en\s+estudio|por\s+descartar|sin\s+(?:datos?|informaci[oó]n|estudio|determinaci[oó]n)|no\s+reportad[oa]|na\b|n\/a\b|unknown|not\s+tested)\b/i.test(
        p
      )
    ) {
      return 'unknown';
    }

    // 2) Respuesta explícita negativa tras separador o adjetivo clínico directo
    if (
      /^(?:\||:|=|-)\s*(?:no\b|negativ[oa]\b|ausente\b|descartad[oa]\b|sin\b)/i.test(p) ||
      /^(?:por\s+linfoma\s*)?(?:(?:\||:|=|-)\s*)?(?:negativ[oa]\b|ausente\b|descartad[oa]\b|no\s+(?:observad[oa]|evidenciad[oa]|present[oa]|documentad[oa]|detectad[oa]|confirmad[oa]|present[oó])\b|sin\s+(?:infiltraci[oó]n|compromiso|evidencia))/i.test(
        p
      ) ||
      /^no(?:\s*[.,;]|$)/i.test(p)
    ) {
      return 'no';
    }

    // 3) Respuesta explícita positiva tras separador o adjetivo clínico directo
    if (
      /^(?:\||:|=|-)\s*(?:s[ií]\b|positiv[oa]\b|presente\b|confirmad[oa]\b)/i.test(p) ||
      /^(?:por\s+linfoma\s*)?(?:(?:\||:|=|-)\s*)?(?:positiv[oa]\b|presente\b|confirmad[oa]\b|con\s+(?:infiltraci[oó]n|compromiso))/i.test(
        p
      )
    ) {
      return 'yes';
    }

    return null;
  };

  const tieneDesconocidoODescartarPrevio = (previo: string): boolean => {
    const p = previo.toLowerCase();
    return /(?:^|[,;.\s])(?:descartar|a\s+descartar|por\s+descartar|sospecha\s+de|tamizaje\s+(?:de|para)|screening\s+(?:de|para)|cribado\s+(?:de|para)|estudio\s+(?:de|para)|evaluar|investigar|desconocid[oa]|sin\s+(?:informaci[oó]n|datos?|estudio)\s+(?:sobre|de|para)|no\s+(?:se\s+sabe\s+si|estudiad[oa]|evaluad[oa]|documentad[oa]))(?:\s+(?:sobre|de|para))?\s*$/i.test(
      p
    );
  };

  const evaluarCriterioPerdidaPesoMayor10En6Meses = (
    texto: string
  ): { cumple: boolean; motivoRechazo?: string } => {
    const tienePeriodo6Meses =
      /\b(?:(?:en|durante)\s+(?:los\s+)?(?:[uú]ltimos\s+)?(?:6|seis)\s*meses?|(?:6|seis)\s*meses?)\b/i.test(
        texto
      );

    const regexPct =
      /(>=|≥|>|<|<=|≤|mayor\s+(?:o\s+igual\s+)?(?:a|de|al)|superior\s+(?:a|al)|m[aá]s\s+de(?:l)?|alrededor\s+de(?:l)?|aprox(?:imadamente)?(?:\s+de(?:l)?)?|de(?:l)?)?\s*(\d+(?:[.,]\d+)?)\s*%/gi;

    let huboPorcentaje = false;
    let huboAmbiguo10 = false;
    let m: RegExpExecArray | null;
    while ((m = regexPct.exec(texto)) !== null) {
      huboPorcentaje = true;
      const pct = normalizarNumeroDecimalStr(m[2]);
      if (pct === null) continue;
      const op = (m[1] ?? '').trim().toLowerCase();
      const esMenor = /^(?:<|<=|≤)/.test(op);
      const esMayorOIgualOExacto =
        /^(?:>=|≥)|mayor\s+o\s+igual|alrededor|aprox/.test(op);
      const esEstrictamenteMayorQueOp =
        /^(?:>|mayor\s+(?:a|de|al)|superior\s+(?:a|al)|m[aá]s\s+de(?:l)?)$/.test(op);

      if (esMenor) continue;

      const cumpleValor =
        pct > 10 && !esMayorOIgualOExacto
          ? true
          : pct > 10 && esMayorOIgualOExacto
            ? true
            : pct === 10 && esEstrictamenteMayorQueOp;

      if (pct === 10 && !esEstrictamenteMayorQueOp) {
        huboAmbiguo10 = true;
      }

      if (cumpleValor && tienePeriodo6Meses) {
        return { cumple: true };
      }
    }

    if (huboAmbiguo10) {
      return {
        cumple: false,
        motivoRechazo:
          'Pérdida de peso reportada como 10% o >=10% (ambigua frente al criterio estricto >10% en 6 meses de data_dictionary.csv); se conserva null.',
      };
    }
    if (huboPorcentaje && !tienePeriodo6Meses) {
      return {
        cumple: false,
        motivoRechazo:
          'Pérdida de peso con porcentaje sin especificar periodo de 6 meses (criterio >10% en 6 meses en data_dictionary.csv); se conserva null.',
      };
    }
    return {
      cumple: false,
      motivoRechazo:
        'Mención positiva de pérdida de peso sin criterio cuantitativo estricto >10% en 6 meses (data_dictionary.csv); requiere verificación QF sin asumir 1.',
    };
  };

  // 7. Antecedente personal de diabetes (excluir antecedentes familiares, desconocida, tamizaje o por descartar)
  const colDiabetes = inputColumns.find((c) => c.startsWith('diabetes'));
  if (colDiabetes && !yaAgregado(colDiabetes) && !esCondicional) {
    const mDiab =
      /\bdiabetes(?:\s+mellitus)?(?:\s+tipo\s*[12I]+)?\b|\bpaciente\s+diab[eé]tic[oa]\b/i.exec(
        t
      );
    if (mDiab) {
      if (esFamiliar) {
        registrarMotivoFaltante(
          motivosPorCol,
          colDiabetes,
          'Mención de diabetes en contexto de antecedentes familiares; no implica antecedente personal del paciente.'
        );
      } else {
        const previo = t.slice(0, mDiab.index);
        const posterior = t.slice(mDiab.index + mDiab[0].length);
        const respPost = evaluarRespuestaPostpuesta(posterior);

        if (respPost === 'unknown' || tieneDesconocidoODescartarPrevio(previo)) {
          registrarMotivoFaltante(
            motivosPorCol,
            colDiabetes,
            'Mención de diabetes no concluyente (desconocida, no estudiada, tamizaje o por descartar); se conserva null.'
          );
        } else {
          const negPrev = evaluarNegacionEnContexto(previo, false);
          if (respPost === 'no' || negPrev) {
            resultado.push({
              colName: colDiabetes,
              valorRaw: '2',
              origenTipo: metodo,
              codigoDiccionario: COD_YES_NO,
              evidenciaContexto: 'Antecedente personal (negación explícita)',
            });
          } else {
            const afirmacionPersonalExplicita =
              respPost === 'yes' ||
              /\bdiab[eé]tic[oa]\b/i.test(mDiab[0]) ||
              /\b(?:antecedente(?:s)?(?:\s+personal(?:es)?)?(?:\s+patol[oó]gic[oa]s?)?(?:\s+de)?|padece(?:\s+de)?|presenta|con(?:\s+diagn[oó]stico\s+de)?|portador(?:a)?\s+de|diagn[oó]stico(?:\s+de)?|historia(?:\s+personal)?\s+de|conocid[oa]\s+por|comorbilidad(?:es)?|en\s+tratamiento\s+(?:de|para|por))\s*(?::|=|\|)?\s*$/i.test(
                previo
              ) ||
              /^\s+(?:confirmad[oa]|diagnosticad[oa]|en\s+tratamiento|tratad[oa]|insulinodependiente)\b/i.test(
                posterior
              );

            if (afirmacionPersonalExplicita) {
              resultado.push({
                colName: colDiabetes,
                valorRaw: '1',
                origenTipo: metodo,
                codigoDiccionario: COD_YES_NO,
                evidenciaContexto: 'Antecedente personal confirmado',
              });
            } else {
              registrarMotivoFaltante(
                motivosPorCol,
                colDiabetes,
                'Mención de diabetes sin afirmación diagnóstica ni negación explícita; se conserva null.'
              );
            }
          }
        }
      }
    }
  }

  // 8. Síntomas B: fever>38℃, night_sweats, weight_loss
  if (!esCondicional && !esFamiliar && cicloEfectivo !== 'other_cycle') {
    const negacionClausula =
      /^\s*(?:no\s+(?:presenta|refiere|tiene|padece|reporta|evidencia)|niega|sin|ausencia\s+de|negativ[oa]\s+para)\b/i.test(
        t
      );

    // 8a. fever>38℃ (leer respuesta posterior antes de inferir positivo)
    if (tieneCol('fever>38℃') && !yaAgregado('fever>38℃')) {
      const mFiebre =
        /\bfiebre\s*(?:>|>=|mayor\s+(?:a|de|o\s+igual\s+a)|superior\s+a)\s*38(?:\s*(?:°\s*c|℃))?(?!\d)/i.exec(
          t
        ) ||
        /\bfiebre\s+de\s+(?:3[89]|4[0-2])(?:[.,]\d+)?\s*(?:°?\s*c|℃)(?!\w)/i.exec(t);
      if (mFiebre) {
        const previo = t.slice(0, mFiebre.index);
        const posterior = t.slice(mFiebre.index + mFiebre[0].length);
        const respPost = evaluarRespuestaPostpuesta(posterior);

        if (respPost === 'unknown' || tieneDesconocidoODescartarPrevio(previo)) {
          registrarMotivoFaltante(
            motivosPorCol,
            'fever>38℃',
            'Fiebre >38 °C reportada como desconocida o no evaluada; se conserva null.'
          );
        } else {
          const negPrev = evaluarNegacionEnContexto(previo, negacionClausula);
          const negado = respPost === 'no' ? true : respPost === 'yes' ? false : negPrev;
          resultado.push({
            colName: 'fever>38℃',
            valorRaw: negado ? '2' : '1',
            origenTipo: metodo,
            codigoDiccionario: COD_YES_NO,
            evidenciaContexto: 'Síntomas B / basal',
          });
        }
      }
    }

    // 8b. night_sweats
    if (tieneCol('night_sweats') && !yaAgregado('night_sweats')) {
      const mSud =
        /\b(?:sudoraci[oó]n\s+nocturna|sudores?\s+nocturnos?|diaforesis\s+nocturna)\b/i.exec(t);
      if (mSud) {
        const previo = t.slice(0, mSud.index);
        const posterior = t.slice(mSud.index + mSud[0].length);
        const respPost = evaluarRespuestaPostpuesta(posterior);

        if (respPost === 'unknown' || tieneDesconocidoODescartarPrevio(previo)) {
          registrarMotivoFaltante(
            motivosPorCol,
            'night_sweats',
            'Sudoración nocturna reportada como desconocida o no evaluada; se conserva null.'
          );
        } else {
          const negPrev = evaluarNegacionEnContexto(previo, negacionClausula);
          const negado = respPost === 'no' ? true : respPost === 'yes' ? false : negPrev;
          resultado.push({
            colName: 'night_sweats',
            valorRaw: negado ? '2' : '1',
            origenTipo: metodo,
            codigoDiccionario: COD_YES_NO,
            evidenciaContexto: 'Síntomas B / basal',
          });
        }
      }
    }

    // 8c. weight_loss (data_dictionary.csv: pérdida inexplicada estrictamente >10% en 6 meses)
    if (tieneCol('weight_loss') && !yaAgregado('weight_loss')) {
      const mPeso =
        /\b(?:p[eé]rdida\s+(?:involuntaria\s+|inexplicada\s+|significativa\s+|no\s+intencionada\s+|ponderal\s+)?de\s+peso|baja\s+de\s+peso|disminuci[oó]n\s+de\s+peso|p[eé]rdida\s+ponderal)\b/i.exec(
          t
        );
      if (mPeso) {
        const previo = t.slice(0, mPeso.index);
        const posterior = t.slice(mPeso.index + mPeso[0].length);
        const respPost = evaluarRespuestaPostpuesta(posterior);

        if (respPost === 'unknown' || tieneDesconocidoODescartarPrevio(previo)) {
          registrarMotivoFaltante(
            motivosPorCol,
            'weight_loss',
            'Pérdida de peso reportada como desconocida o no evaluada; se conserva null.'
          );
        } else {
          const negPrev = evaluarNegacionEnContexto(previo, negacionClausula);
          const negado = respPost === 'no' ? true : respPost === 'yes' ? false : negPrev;

          if (negado) {
            resultado.push({
              colName: 'weight_loss',
              valorRaw: '2',
              origenTipo: metodo,
              codigoDiccionario: `${COD_YES_NO}; criterio >10% en 6 meses`,
              evidenciaContexto: 'Síntomas B / basal (negación explícita)',
            });
          } else {
            const evalPeso = evaluarCriterioPerdidaPesoMayor10En6Meses(t);
            if (evalPeso.cumple) {
              resultado.push({
                colName: 'weight_loss',
                valorRaw: '1',
                origenTipo: metodo,
                codigoDiccionario: `${COD_YES_NO}; criterio estricto >10% en 6 meses confirmado`,
                evidenciaContexto: 'Síntomas B / basal (>10% en 6 meses)',
              });
            } else {
              registrarMotivoFaltante(
                motivosPorCol,
                'weight_loss',
                evalPeso.motivoRechazo ??
                  'Mención positiva de pérdida de peso sin criterio cuantitativo >10% en 6 meses (data_dictionary.csv).'
              );
            }
          }
        }
      }
    }
  }

  // 9. Compromiso de médula ósea (bone_marrow_involvement)
  if (
    tieneCol('bone_marrow_involvement') &&
    !yaAgregado('bone_marrow_involvement') &&
    !esCondicional &&
    cicloEfectivo !== 'other_cycle'
  ) {
    const mMo =
      /\b(?:compromiso|infiltraci[oó]n|afectaci[oó]n|invasi[oó]n)\s+(?:de\s+|en\s+|por\s+linfoma\s+(?:de|en)\s+)?m[eé]dula\s+[oó]sea\b|\bbiopsia\s+de\s+m[eé]dula\s+[oó]sea\b/i.exec(
        t
      );
    if (mMo) {
      const previo = t.slice(0, mMo.index);
      const posterior = t.slice(mMo.index + mMo[0].length);
      const respPost = evaluarRespuestaPostpuesta(posterior);

      if (respPost === 'unknown' || tieneDesconocidoODescartarPrevio(previo)) {
        registrarMotivoFaltante(
          motivosPorCol,
          'bone_marrow_involvement',
          'Compromiso de médula ósea reportado como desconocido/pendiente; se conserva null.'
        );
      } else {
        const negPrev = evaluarNegacionEnContexto(previo, false);
        const esBiopsiaGenerica = /biopsia/i.test(mMo[0]) && respPost === null;
        if (!esBiopsiaGenerica) {
          const val = respPost === 'no' || (respPost !== 'yes' && negPrev) ? '2' : '1';
          resultado.push({
            colName: 'bone_marrow_involvement',
            valorRaw: val,
            origenTipo: metodo,
            codigoDiccionario: COD_YES_NO,
            evidenciaContexto: 'Estadificación basal',
          });
        }
      }
    }
  }

  // 10. Enfermedad voluminosa / Bulky (bulky_disease（1=yes，2=no）; bulky >= 5 cm)
  const colBulky = inputColumns.find((c) => c.startsWith('bulky_disease'));
  if (colBulky && !yaAgregado(colBulky) && !esCondicional && cicloEfectivo !== 'other_cycle') {
    const mTamMasa =
      /\b(?:masa|conglomerado|lesi[oó]n|adenopat[ií]a|enfermedad|bulky)(?:\s+(?:ganglionar|mediastinal|tumoral|voluminos[oa]|bulky)){0,3}\s*(?::|=|\sde)?\s*(\d+(?:[.,]\d+)?)\s*cm\b/i.exec(
        t
      );
    const mBulky =
      /\b(?:(?:enfermedad|masa|conglomerado)(?:\s+ganglionar|\s+mediastinal|\s+tumoral)?\s+(?:voluminos[oa](?:\s*\(?\s*bulky\s*\)?)?|bulky(?:\s*\(?\s*voluminos[oa]\s*\)?)?)|bulky\s+disease|masa\s+bulky)\b/i.exec(
        t
      );

    if (mTamMasa) {
      const previo = t.slice(0, mTamMasa.index);
      const negPrev = evaluarNegacionEnContexto(previo, false);
      const cm = normalizarNumeroDecimalStr(mTamMasa[1]);
      if (cm !== null) {
        resultado.push({
          colName: colBulky,
          valorRaw: negPrev ? '2' : cm >= 5 ? '1' : '2',
          origenTipo: metodo,
          valorOriginal: `${mTamMasa[1]} cm`,
          codigoDiccionario: `${COD_YES_NO}; masa tumoral ≥ 5 cm`,
          evidenciaContexto: 'Medición tumoral basal',
        });
      }
    } else if (mBulky) {
      const previo = t.slice(0, mBulky.index);
      const posterior = t.slice(mBulky.index + mBulky[0].length);
      const respPost = evaluarRespuestaPostpuesta(posterior);

      if (respPost === 'unknown' || tieneDesconocidoODescartarPrevio(previo)) {
        registrarMotivoFaltante(
          motivosPorCol,
          colBulky,
          'Enfermedad voluminosa reportada como desconocida o pendiente; se conserva sin dato.'
        );
      } else {
        const negPrev = evaluarNegacionEnContexto(previo, false);
        const val = respPost === 'no' || (respPost !== 'yes' && negPrev) ? '2' : '1';
        resultado.push({
          colName: colBulky,
          valorRaw: val,
          origenTipo: metodo,
          codigoDiccionario: `${COD_YES_NO}; masa tumoral ≥ 5 cm`,
          evidenciaContexto: 'Estadificación basal',
        });
      }
    }
  }

  // 11. ADN de EBV (ebv_dna（1=yes，2=no）; NA=not tested jamás imputar 2)
  const colEbv = inputColumns.find((c) => c.startsWith('ebv_dna'));
  if (colEbv && !yaAgregado(colEbv) && !esCondicional && cicloEfectivo !== 'other_cycle') {
    const mEbv =
      /\b(?:adn\s+de\s+ebv|ebv[\s-]*adn|ebv[\s-]*dna|carga\s+viral\s+(?:de\s+|para\s+)?ebv|pcr\s+(?:de\s+|para\s+)?ebv)\b/i.exec(
        t
      );
    if (mEbv) {
      const previo = t.slice(0, mEbv.index);
      const posterior = t.slice(mEbv.index + mEbv[0].length);
      const respPost = evaluarRespuestaPostpuesta(posterior);
      const contextoEbv = `${t.slice(Math.max(0, mEbv.index - 40), mEbv.index + mEbv[0].length + 50)}`;
      const noEstudiado =
        respPost === 'unknown' ||
        tieneDesconocidoODescartarPrevio(previo) ||
        /\b(?:no\s+(?:estudiad[oa]|realizad[oa]|evaluad[oa]|solicitad[oa]|disponible|hecho)|sin\s+(?:estudio|datos?|determinaci[oó]n)|pendiente|desconocid[oa]|na\b|n\/a\b)\b/i.test(
          contextoEbv
        );
      if (noEstudiado) {
        registrarMotivoFaltante(
          motivosPorCol,
          colEbv,
          'ADN de EBV reportado como no estudiado / pendiente (NA en data_dictionary.csv); jamás se imputa negativo.'
        );
      } else if (
        respPost === 'no' ||
        /\b(?:negativ[oa]|no\s+detectable|indetectable|ausente)\b/i.test(posterior) ||
        /\b(?:negativ[oa]|no\s+detectable)\s+(?:para\s+)?$/i.test(previo)
      ) {
        resultado.push({
          colName: colEbv,
          valorRaw: '2',
          origenTipo: metodo,
          codigoDiccionario: COD_EBV,
          evidenciaContexto: 'Estudio viral basal',
        });
      } else if (
        respPost === 'yes' ||
        /\b(?:positiv[oa]|detectable|presente)\b/i.test(posterior)
      ) {
        resultado.push({
          colName: colEbv,
          valorRaw: '1',
          origenTipo: metodo,
          codigoDiccionario: COD_EBV,
          evidenciaContexto: 'Estudio viral basal',
        });
      }
    }
  }

  // 12. Infección en ciclo 1 (infection_cycle1（1=yes，2=no）)
  const colInf = inputColumns.find((c) => c.startsWith('infection_cycle1'));
  if (colInf && !yaAgregado(colInf) && !esCondicional) {
    const mInf =
      /\b(?:episodio\s+infeccioso|infecci[oó]n(?:\s+(?:concomitante|documentada|confirmada|asociada|activa|resuelta|en\s+primer\s+ciclo|del\s+primer\s+ciclo))?)\b/i.exec(
        t
      );
    if (mInf) {
      if (cicloEfectivo !== 'cycle1') {
        registrarMotivoFaltante(
          motivosPorCol,
          colInf,
          'Mención de infección fuera de contexto inequívoco de primer ciclo; se conserva null.'
        );
      } else {
        const previo = t.slice(0, mInf.index);
        const posterior = t.slice(mInf.index + mInf[0].length);
        const respPost = evaluarRespuestaPostpuesta(posterior);
        if (respPost === 'unknown' || tieneDesconocidoODescartarPrevio(previo)) {
          registrarMotivoFaltante(
            motivosPorCol,
            colInf,
            'Infección en primer ciclo reportada como desconocida o no evaluada; se conserva null.'
          );
        } else {
          const negPrev = evaluarNegacionEnContexto(previo, false);
          const negado = respPost === 'no' ? true : respPost === 'yes' ? false : negPrev;
          resultado.push({
            colName: colInf,
            valorRaw: negado ? '2' : '1',
            origenTipo: metodo,
            codigoDiccionario: COD_YES_NO,
            evidenciaContexto: etiquetaContexto,
          });
        }
      }
    }
  }

  // 13. ANC < 0.5 en ciclo 1 (anc_below_0.5_cycle1（1=yes，2=no）)
  const colAncBelow = inputColumns.find((c) => c.startsWith('anc_below_0.5_cycle1'));
  if (colAncBelow && !yaAgregado(colAncBelow) && !esCondicional) {
    const mAncLt =
      /\b(?:anc|ran|recuento\s+absoluto\s+de\s+neutr[oó]filos|nadir\s+de\s+neutr[oó]filos|neutr[oó]filos)\s*(?:(?:fue\s+|estuvo\s+|es\s+)?(?:inferior\s+a|menor\s+(?:a|de|que)|por\s+debajo\s+de|<)|<)\s*(?:0[.,]5\s*(?:x\s*10\s*\^?\s*9\s*\/\s*l|10\*9\/l)?|500\s*(?:c[eé]lulas?)?\s*\/\s*(?:[uµ]l|mm3))/i.exec(
        t
      );
    const mAncGe =
      /\b(?:anc|ran|recuento\s+absoluto\s+de\s+neutr[oó]filos|nadir\s+de\s+neutr[oó]filos|neutr[oó]filos)\s+(?:fue\s+|se\s+mantuvo\s+|es\s+)?(?:>=|mayor\s+o\s+igual\s+a|superior\s+a|por\s+encima\s+de)\s*(?:0[.,]5\s*(?:x\s*10\s*\^?\s*9\s*\/\s*l|10\*9\/l)|500\s*(?:c[eé]lulas?)?\s*\/\s*(?:[uµ]l|mm3))/i.exec(
        t
      );

    if (mAncLt || mAncGe) {
      if (cicloEfectivo !== 'cycle1') {
        registrarMotivoFaltante(
          motivosPorCol,
          colAncBelow,
          'Umbral ANC < 0.5 detectado sin contexto inequívoco de primer ciclo; se conserva null.'
        );
      } else if (mAncLt) {
        const previo = t.slice(0, mAncLt.index);
        const posterior = t.slice(mAncLt.index + mAncLt[0].length);
        const respPost = evaluarRespuestaPostpuesta(posterior);
        if (respPost === 'unknown' || tieneDesconocidoODescartarPrevio(previo)) {
          registrarMotivoFaltante(
            motivosPorCol,
            colAncBelow,
            'Umbral ANC < 0.5 reportado como desconocido o no evaluado; se conserva null.'
          );
        } else {
          const negPrev = evaluarNegacionEnContexto(previo, false);
          const negado = respPost === 'no' ? true : respPost === 'yes' ? false : negPrev;
          resultado.push({
            colName: colAncBelow,
            valorRaw: negado ? '2' : '1',
            origenTipo: metodo,
            codigoDiccionario: COD_YES_NO,
            evidenciaContexto: etiquetaContexto,
          });
        }
      } else if (mAncGe) {
        resultado.push({
          colName: colAncBelow,
          valorRaw: '2',
          origenTipo: metodo,
          codigoDiccionario: COD_YES_NO,
          evidenciaContexto: etiquetaContexto,
        });
      }
    }
  }

  // 14. Laboratorios numéricos (tablas o prosa con unidades explícitas)
  const labsDefinicion: Array<{
    colName: string;
    patronEtiqueta: RegExp;
    tipoUnidad: 'hb_alb' | 'conteo_1e9' | 'rbc_1e12' | 'enzima_ul' | 'crp_mgl' | 'b2m_ngml';
    requiereCiclo1: boolean;
    permitirSinUnidad?: boolean;
  }> = [
    {
      colName: 'rbc_cycle1',
      patronEtiqueta: /\b(?:hemat[ií]es|eritrocitos|gl[oó]bulos\s+rojos|recuento\s+de\s+hemat[ií]es|rbc)\b/i,
      tipoUnidad: 'rbc_1e12',
      requiereCiclo1: true,
    },
    {
      colName: 'wbc_cycle1',
      patronEtiqueta: /\b(?:leucocitos|gl[oó]bulos\s+blancos|recuento\s+(?:de\s+)?leucocitos|wbc)\b/i,
      tipoUnidad: 'conteo_1e9',
      requiereCiclo1: true,
    },
    {
      colName: 'plt_cycle1',
      patronEtiqueta: /\b(?:plaquetas|recuento\s+(?:de\s+)?plaquetas|trombocitos|plt)\b/i,
      tipoUnidad: 'conteo_1e9',
      requiereCiclo1: true,
    },
    {
      colName: 'hgb_cycle1',
      patronEtiqueta: /\b(?:hemoglobina|hgb|hb)\b/i,
      tipoUnidad: 'hb_alb',
      requiereCiclo1: true,
    },
    {
      colName: 'anc_nadir_cycle1',
      patronEtiqueta:
        /\b(?:nadir\s+(?:de\s+)?(?:neutr[oó]filos|anc|ran|recuento\s+absoluto\s+de\s+neutr[oó]filos)|(?:anc|ran)\s+nadir|recuento\s+absoluto\s+de\s+neutr[oó]filos\s*\(nadir\))\b/i,
      tipoUnidad: 'conteo_1e9',
      requiereCiclo1: true,
    },
    {
      colName: 'crp_cycle1',
      patronEtiqueta: /\b(?:prote[ií]na\s+c\s+reactiva(?:\s*\((?:crp|pcr)\))?|pcr|crp)\b/i,
      tipoUnidad: 'crp_mgl',
      requiereCiclo1: true,
    },
    {
      colName: 'alb_cycle1',
      patronEtiqueta: /\b(?:alb[uú]mina(?:\s+s[eé]rica)?|alb)\b/i,
      tipoUnidad: 'hb_alb',
      requiereCiclo1: true,
    },
    {
      colName: 'ast_cycle1',
      patronEtiqueta: /\b(?:ast|tgo|got|aspartato\s+aminotransferasa)\b/i,
      tipoUnidad: 'enzima_ul',
      requiereCiclo1: true,
    },
    {
      colName: 'alt_cycle1',
      patronEtiqueta: /\b(?:alt|tgp|gpt|alanina\s+aminotransferasa)\b/i,
      tipoUnidad: 'enzima_ul',
      requiereCiclo1: true,
    },
    {
      colName: 'ldh',
      patronEtiqueta: /\b(?:ldh|deshidrogenasa\s+l[aá]ctica|lactato\s+deshidrogenasa)(?:\s+(?:basal|s[eé]rica|total))?\b/i,
      tipoUnidad: 'enzima_ul',
      requiereCiclo1: false,
      permitirSinUnidad: true,
    },
    {
      colName: 'beta2_microglobulin_cycle1',
      patronEtiqueta:
        /\b(?:beta[\s-]*2[\s-]*microglobulina|[bβ]2[\s-]*microglobulina|b2m|beta[\s-]*2\s+microglobulin)\b/i,
      tipoUnidad: 'b2m_ngml',
      requiereCiclo1: true,
    },
  ];

  // RegExp para capturar valor numérico y unidad inmediatamente tras la etiqueta (evita comparaciones "< 0,5")
  const REGEX_VALOR_Y_UNIDAD =
    /^(?:\s*\((?!.*(?:ciclo|antes|despu[eé]s))[A-Za-z0-9\s./-]{1,16}\))?(?:\s*(?:\||:|=)\s*|\s+(?:de|en|fue\s+de)\s+|\s+)(?!\s*(?:<|<=|>|>=|inferior|menor|superior|mayor|por\s+debajo|por\s+encima))([+-]?(?:\d+[.,]?\d*|\.\d+))(?:\s*(?:\||;)\s*|\s*)([a-zA-ZáéíóúÁÉÍÓÚñÑüÜµμ°%\/][a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜµμ°%\^\/\*\s³⁹-]{0,28})?/i;

  const REGEX_UNIDAD_SOLA =
    /^(?:x\s*10\s*\^?\s*(?:12|9|6|3)\s*\/\s*(?:[uµ]l|mcl|mm3|l)|10\s*\^?\s*(?:12|9|6|3)\s*\/\s*(?:[uµ]l|mm3|l)|10\s*\*\s*(?:12|9)\s*\/\s*l|10e(?:12|9)\/l|10⁹\/l|c[eé]lulas?\s*\/\s*(?:[uµ]l|microlitros?|mm3|mm³)|c[eé]l\s*\/\s*(?:[uµ]l|mm3)|\/\s*(?:[uµ]l|mcl|mm3|mm³)|millones\s*\/\s*(?:[uµ]l|mm3)|miles\s*\/\s*(?:[uµ]l|mm3)|microgramos?\s*\/\s*l|[uµ]g\s*\/\s*l|mcg\s*\/\s*l|ng\s*\/\s*ml|mg\s*\/\s*dl|mg\s*\/\s*l|gr?\s*\/\s*dl|gr?\s*\/\s*l|g%|ui\s*\/\s*l|iu\s*\/\s*l|u\s*\/\s*l|[tgkm]\s*\/\s*(?:[uµ]?l))/i;

  if (!esCondicional) {
    for (const def of labsDefinicion) {
      if (!tieneCol(def.colName) || yaAgregado(def.colName)) continue;

      const mLabel = def.patronEtiqueta.exec(t);
      if (!mLabel) continue;

      // Evitar confundir "PCR para EBV" u otros usos no bioquímicos
      const resto = t.slice(mLabel.index + mLabel[0].length);
      if (def.colName === 'crp_cycle1' && /^\s+(?:para|de)\s+(?:ebv|cmv|virus|sars)/i.test(resto)) {
        continue;
      }

      const mVal = REGEX_VALOR_Y_UNIDAD.exec(resto);
      if (!mVal) continue;

      const num = normalizarNumeroDecimalStr(mVal[1]);
      if (num === null) continue;

      // Recortar estrictamente la unidad conocida del grupo capturado (evita tragar palabras siguientes)
      const candidatoUnidad = (mVal[2] ?? '').trim();
      const mUnidadConocida = REGEX_UNIDAD_SOLA.exec(candidatoUnidad);
      const unidadExtraida = mUnidadConocida ? mUnidadConocida[0].trim() : null;

      if (def.requiereCiclo1 && cicloEfectivo !== 'cycle1') {
        registrarMotivoFaltante(
          motivosPorCol,
          def.colName,
          `Valor de ${def.colName} (${mVal[1]}${unidadExtraida ? ' ' + unidadExtraida : ''}) detectado sin contexto inequívoco de primer ciclo; se conserva null.`
        );
        continue;
      }
      if (!def.requiereCiclo1 && cicloEfectivo === 'other_cycle') {
        registrarMotivoFaltante(
          motivosPorCol,
          def.colName,
          `Valor de ${def.colName} registrado en otro ciclo (no basal/ciclo 1); descartado.`
        );
        continue;
      }

      const conv = normalizarUnidadLaboratorio(
        def.tipoUnidad,
        num,
        unidadExtraida,
        Boolean(def.permitirSinUnidad)
      );
      if (conv.ok === false) {
        registrarMotivoFaltante(motivosPorCol, def.colName, conv.motivo);
        continue;
      }

      resultado.push({
        colName: def.colName,
        valorRaw: String(conv.valorNormalizado),
        origenTipo: metodo,
        valorOriginal: mVal[1],
        unidadOriginal: conv.unidadOriginal,
        unidadNormalizada: conv.unidadNormalizada,
        notaConversion: conv.notaConversion,
        evidenciaContexto: def.requiereCiclo1
          ? etiquetaContexto
          : cicloEfectivo === 'cycle1'
            ? 'Primer ciclo'
            : 'Basal',
      });
    }
  }

  return resultado;
}

function detectarCoincidenciasDirectasClaveOAlias(
  linea: string,
  columnasOrdenadasDesc: Array<{ nombre: string; indice: number }>,
  inputColumns: string[]
): CoincidenciaClave[] {
  const lineaTrim = linea.trim();
  if (!lineaTrim) return [];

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

  return [];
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
    motivoFaltante: null,
    origenTipo: null,
    valorOriginal: null,
    unidadOriginal: null,
    unidadNormalizada: null,
    notaConversion: null,
    codigoDiccionario: null,
    evidenciaContexto: null,
    fuentes: [],
  }));
}

interface UnidadAnalisisPagina {
  texto: string;
  pagina: number;
  esTabla: boolean;
  esKV: boolean;
  cicloSeccion: EstadoCicloSeccion;
}

function construirUnidadesDeDocumento(
  paginas: PaginaLineasPdf[],
  columnasOrdenadasDesc: Array<{ nombre: string; indice: number }>
): UnidadAnalisisPagina[] {
  const unidades: UnidadAnalisisPagina[] = [];
  let cicloSeccion: EstadoCicloSeccion = 'neutral';

  for (const paginaObj of paginas) {
    let bufferProsa: string[] = [];

    const vaciarProsa = () => {
      if (bufferProsa.length === 0) return;
      const parrafo = bufferProsa.join(' ').replace(/\s+/g, ' ').trim();
      bufferProsa = [];
      if (!parrafo) return;

      // Dividir en oraciones/cláusulas preservando números decimales (0.1, 4.1, 0.5)
      const oraciones = parrafo
        .split(/(?<!\d)\.(?!\d)(?:\s+|$)|;\s*/)
        .map((s) => s.trim())
        .filter(Boolean);

      let cicloAnclaParrafo: EstadoCicloSeccion | null = null;
      for (const oracion of oraciones) {
        const inline = detectarCicloInline(oracion);
        let cicloOracion = cicloSeccion;
        if (inline !== null) {
          cicloOracion = inline;
          cicloAnclaParrafo = inline;
        } else if (
          cicloAnclaParrafo === 'cycle1' &&
          /\b(?:concomitante|en\s+(?:ese|dicho|el\s+mismo)\s+ciclo|durante\s+(?:ese|el\s+mismo)\s+(?:ciclo|episodio)|resoluci[oó]n\s+antes)\b/i.test(
            oracion
          )
        ) {
          cicloOracion = 'cycle1';
        } else {
          cicloAnclaParrafo = null;
        }

        unidades.push({
          texto: oracion,
          pagina: paginaObj.pagina,
          esTabla: false,
          esKV: false,
          cicloSeccion: cicloOracion,
        });
      }
    };

    for (const linea of paginaObj.lineas) {
      const tipo = esLineaEstructuralTablaOClave(linea, columnasOrdenadasDesc);
      if (tipo === 'kv') {
        vaciarProsa();
        unidades.push({
          texto: linea.trim(),
          pagina: paginaObj.pagina,
          esTabla: false,
          esKV: true,
          cicloSeccion,
        });
      } else if (tipo === 'header') {
        vaciarProsa();
        const nuevoCiclo = detectarEncabezadoCiclo(linea);
        if (nuevoCiclo !== null) {
          cicloSeccion = nuevoCiclo;
        }
      } else if (tipo === 'tabla') {
        vaciarProsa();
        unidades.push({
          texto: linea.trim(),
          pagina: paginaObj.pagina,
          esTabla: true,
          esKV: false,
          cicloSeccion,
        });
      } else {
        bufferProsa.push(linea.trim());
      }
    }

    vaciarProsa();
  }

  return unidades;
}

function esOrigenCandidato(origen: OrigenVariablePdf): boolean {
  return origen !== 'clave_exacta' && origen !== 'alias_field';
}

function formatearNotaCandidato(c: CoincidenciaClave, etiquetaArchivo?: string): string {
  const partes: string[] = [];
  if (c.evidenciaContexto) partes.push(c.evidenciaContexto);
  if (c.notaConversion) partes.push(c.notaConversion);
  if (c.codigoDiccionario) partes.push(`Codificación: ${c.codigoDiccionario}`);
  if (partes.length === 0) {
    partes.push(
      `Candidato extraído (${c.origenTipo === 'candidato_tabla' ? 'tabla clínica' : 'narrativa/etiqueta'}); requiere confirmación QF`
    );
  }
  if (etiquetaArchivo) {
    return `${partes.join(' · ')}`;
  }
  return partes.join(' · ');
}

function registrarCoincidenciaEnFila(
  paquete: PaqueteModeloNeutropenia,
  filas: FilaExtraccionVariablePdf[],
  indicePorNombre: Map<string, number>,
  coincidencia: CoincidenciaClave,
  pagina: number,
  fragmentoOriginal: string,
  metaDocumento?: { categoria?: CategoriaDocIA; id_documento?: string; nombre_archivo: string }
): void {
  const idxFila = indicePorNombre.get(coincidencia.colName);
  if (idxFila === undefined) return;

  const fila = filas[idxFila];
  const fragmento = (coincidencia.fragmentoOverride ?? fragmentoOriginal).trim();
  const validacion = parsearYValidarValor(paquete, coincidencia.colName, coincidencia.valorRaw);
  const etiquetaArchivo = metaDocumento?.nombre_archivo;
  const origenDocTexto = etiquetaArchivo
    ? `${etiquetaArchivo}, Pág. ${pagina}`
    : `Pág. ${pagina}`;

  if ('error' in validacion) {
    if (fila.estado !== 'conflicto') {
      fila.estado = 'invalido';
      fila.pagina = pagina;
      fila.fragmentoFuente = fragmento;
      fila.detalleError = validacion.error;
      fila.origenTipo = coincidencia.origenTipo;
    }
    return;
  }

  const nuevaFuente: FuenteVariablePdf = {
    categoria: metaDocumento?.categoria,
    id_documento: metaDocumento?.id_documento,
    nombre_archivo: etiquetaArchivo ?? 'documento.pdf',
    pagina,
    fragmento,
    valor: validacion.valor,
    origenTipo: coincidencia.origenTipo,
    valorOriginal: coincidencia.valorOriginal ?? null,
    unidadOriginal: coincidencia.unidadOriginal ?? null,
    unidadNormalizada: coincidencia.unidadNormalizada ?? null,
    notaConversion: coincidencia.notaConversion ?? null,
    codigoDiccionario: coincidencia.codigoDiccionario ?? null,
    evidenciaContexto: coincidencia.evidenciaContexto ?? null,
  };
  fila.fuentes = [...(fila.fuentes ?? []), nuevaFuente];

  const esCandidato = esOrigenCandidato(coincidencia.origenTipo);

  if (fila.estado === 'faltante') {
    fila.valor = validacion.valor;
    fila.pagina = pagina;
    fila.fragmentoFuente = fragmento;
    fila.origenTipo = coincidencia.origenTipo;
    fila.valorOriginal = coincidencia.valorOriginal ?? null;
    fila.unidadOriginal = coincidencia.unidadOriginal ?? null;
    fila.unidadNormalizada = coincidencia.unidadNormalizada ?? null;
    fila.notaConversion = coincidencia.notaConversion ?? null;
    fila.codigoDiccionario = coincidencia.codigoDiccionario ?? null;
    fila.evidenciaContexto = coincidencia.evidenciaContexto ?? null;
    fila.motivoFaltante = null;

    if (esCandidato) {
      fila.estado = 'candidato_revisar';
      fila.detalleError = formatearNotaCandidato(coincidencia, etiquetaArchivo);
    } else {
      fila.estado = 'extraido';
      fila.detalleError = null;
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
    } else if (
      fila.estado === 'candidato_revisar' &&
      !fila.unidadNormalizada &&
      coincidencia.unidadNormalizada
    ) {
      // Enriquecer con procedencia de unidad más explícita si coincide el valor
      fila.valorOriginal = coincidencia.valorOriginal ?? fila.valorOriginal;
      fila.unidadOriginal = coincidencia.unidadOriginal ?? fila.unidadOriginal;
      fila.unidadNormalizada = coincidencia.unidadNormalizada;
      fila.notaConversion = coincidencia.notaConversion ?? fila.notaConversion;
      fila.evidenciaContexto = coincidencia.evidenciaContexto ?? fila.evidenciaContexto;
      fila.detalleError = formatearNotaCandidato(coincidencia, etiquetaArchivo);
    }
  } else if (fila.estado === 'invalido') {
    fila.estado = 'conflicto';
    fila.detalleError = `${fila.detalleError ?? 'Valor inválido'} | También aparece en ${origenDocTexto}`;
    fila.fragmentoFuente = `${fila.fragmentoFuente ?? ''} | ${fragmento}`;
  }
}

function aplicarPaginasSobreFilas(
  paquete: PaqueteModeloNeutropenia,
  paginas: PaginaLineasPdf[],
  filas: FilaExtraccionVariablePdf[],
  indicePorNombre: Map<string, number>,
  columnasOrdenadasDesc: Array<{ nombre: string; indice: number }>,
  motivosPorCol: Map<string, string>,
  alcance: EvidenciaAlcancePdf,
  metaDocumento?: { categoria?: CategoriaDocIA; id_documento?: string; nombre_archivo: string }
): void {
  const unidades = construirUnidadesDeDocumento(paginas, columnasOrdenadasDesc);
  const nombreArchivo = metaDocumento?.nombre_archivo ?? 'documento.pdf';

  for (const u of unidades) {
    if (u.esKV) {
      const kvs = detectarCoincidenciasDirectasClaveOAlias(
        u.texto,
        columnasOrdenadasDesc,
        paquete.input_columns
      );
      for (const kv of kvs) {
        registrarCoincidenciaEnFila(
          paquete,
          filas,
          indicePorNombre,
          kv,
          u.pagina,
          u.texto,
          metaDocumento
        );
      }
      continue;
    }

    detectarEvidenciaAlcanceEnTexto(u.texto, nombreArchivo, u.pagina, alcance);

    const cicloInline = u.esTabla ? detectarCicloInline(u.texto) : null;
    const cicloEfectivo: EstadoCicloSeccion =
      cicloInline !== null ? cicloInline : u.cicloSeccion;

    const candidatos = extraerCandidatosDeUnidadClinica(
      u.texto,
      paquete.input_columns,
      paquete,
      cicloEfectivo,
      u.esTabla,
      motivosPorCol
    );

    for (const cand of candidatos) {
      registrarCoincidenciaEnFila(
        paquete,
        filas,
        indicePorNombre,
        cand,
        u.pagina,
        u.texto,
        metaDocumento
      );
    }
  }
}

function aplicarDerivacionesPostExtraccion(
  paquete: PaqueteModeloNeutropenia,
  filas: FilaExtraccionVariablePdf[],
  indicePorNombre: Map<string, number>
): void {
  const colAncBelow = paquete.input_columns.find((c) => c.startsWith('anc_below_0.5_cycle1'));
  const idxNadir = indicePorNombre.get('anc_nadir_cycle1');
  const idxBelow = colAncBelow ? indicePorNombre.get(colAncBelow) : undefined;
  if (idxNadir === undefined || idxBelow === undefined || !colAncBelow) return;

  const filaNadir = filas[idxNadir];
  const filaBelow = filas[idxBelow];

  if (
    filaBelow.estado === 'faltante' &&
    (filaNadir.estado === 'extraido' || filaNadir.estado === 'candidato_revisar') &&
    typeof filaNadir.valor === 'number' &&
    Number.isFinite(filaNadir.valor) &&
    (filaNadir.unidadNormalizada === 'x10^9/L' ||
      filaNadir.origenTipo === 'clave_exacta' ||
      filaNadir.origenTipo === 'alias_field')
  ) {
    const derivado = filaNadir.valor < 0.5 ? 1 : 2;
    const fuenteNadir = filaNadir.fuentes?.[0];
    const explicacion = `Derivado de neutrófilos nadir ciclo 1 = ${filaNadir.valor} ×10^9/L (${
      filaNadir.valor < 0.5 ? '< 0,5 => 1 (Sí)' : '≥ 0,5 => 2 (No)'
    }) conforme a ${DATA_DICTIONARY_MENDELEY_REF}.`;

    registrarCoincidenciaEnFila(
      paquete,
      filas,
      indicePorNombre,
      {
        colName: colAncBelow,
        valorRaw: String(derivado),
        origenTipo: 'candidato_derivado',
        valorOriginal: filaNadir.valor,
        unidadOriginal: filaNadir.unidadOriginal ?? '×10^9/L',
        unidadNormalizada: 'x10^9/L',
        notaConversion: explicacion,
        codigoDiccionario: COD_YES_NO,
        evidenciaContexto: 'Cálculo derivado de neutrófilos nadir (ciclo 1)',
        fragmentoOverride: `Derivado desde neutrófilos nadir ciclo 1 (${filaNadir.valor} ×10^9/L)`,
      },
      filaNadir.pagina ?? 1,
      filaNadir.fragmentoFuente ?? '',
      fuenteNadir
        ? {
            categoria: fuenteNadir.categoria,
            id_documento: fuenteNadir.id_documento,
            nombre_archivo: fuenteNadir.nombre_archivo,
          }
        : undefined
    );
  }
}

function asignarMotivosFaltantesFinales(
  filas: FilaExtraccionVariablePdf[],
  motivosPorCol: Map<string, string>
): void {
  for (const fila of filas) {
    if (fila.estado !== 'faltante') continue;
    fila.motivoFaltante =
      motivosPorCol.get(fila.nombre) ?? 'No documentado en los PDF analizados; se conserva sin dato.';
  }
}

/**
 * Parsea texto extraído de páginas de PDF usando claves exactas de input_columns,
 * alias estables field_0..field_25, tablas clínicas y narrativa clínica española.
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
  const motivosPorCol = new Map<string, string>();
  const evidenciaAlcance: EvidenciaAlcancePdf = {
    dlbcl: null,
    rchop: null,
    cicloObjetivo: null,
    temporalidad: null,
  };

  if (!textoDetectado) {
    const registroVacio: RegistroEntradaNeutropenia = {};
    for (const nombre of paquete.input_columns) {
      registroVacio[nombre] = null;
    }
    asignarMotivosFaltantesFinales(filas, motivosPorCol);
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
      evidenciaAlcance,
    };
  }

  aplicarPaginasSobreFilas(
    paquete,
    paginas,
    filas,
    indicePorNombre,
    columnasOrdenadasDesc,
    motivosPorCol,
    evidenciaAlcance
  );
  aplicarDerivacionesPostExtraccion(paquete, filas, indicePorNombre);
  asignarMotivosFaltantesFinales(filas, motivosPorCol);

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
    evidenciaAlcance,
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

  const motivosPorCol = new Map<string, string>();
  const evidenciaAlcance: EvidenciaAlcancePdf = {
    dlbcl: null,
    rchop: null,
    cicloObjetivo: null,
    temporalidad: null,
  };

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
    aplicarPaginasSobreFilas(
      paquete,
      doc.paginas,
      filas,
      indicePorNombre,
      columnasOrdenadasDesc,
      motivosPorCol,
      evidenciaAlcance,
      {
        categoria: doc.categoria,
        id_documento: doc.id_documento,
        nombre_archivo: doc.nombre_archivo,
      }
    );
  }

  aplicarDerivacionesPostExtraccion(paquete, filas, indicePorNombre);
  asignarMotivosFaltantesFinales(filas, motivosPorCol);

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
  const requiereOCR = !errorLectura && documentosSinTexto.length > 0;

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
    evidenciaAlcance,
  };
}
