/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BrainCircuit,
  Calculator,
  CheckCircle2,
  Database,
  Download,
  FileCheck2,
  FileText,
  FileUp,
  FileWarning,
  FlaskConical,
  Info,
  Loader2,
  Plug,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { puntuar, verificarPaquete } from '../lib/motor_neutropenia.mjs';
import type {
  PaqueteModeloNeutropenia,
  RegistroEntradaNeutropenia,
  ResultadoVerificacionPaquete,
  ValorEntradaNeutropenia,
} from '../lib/motor_neutropenia_types';
import { extraerYParsearArchivoPdf } from '../lib/pdfNeutropeniaBrowser';
import {
  DATA_DICTIONARY_MENDELEY_REF,
  descargarPdfFicticioDemo,
  type FilaExtraccionVariablePdf,
  type ResultadoExtraccionMultiDoc,
  type ResultadoExtraccionPdf,
} from '../lib/pdfNeutropeniaParser';
import {
  CONFIG_ESTADO_IA,
  ETIQUETAS_CATEGORIA_IA,
  UMBRAL_EXPERIMENTAL_DEFAULT,
  alcanceEstaConfirmado,
  alcanceTieneRechazo,
  calcularHashModelo,
  construirEventoIA,
  ejecutarEvaluacionExpedienteConfirmada,
  puedeRolEvaluarYGuardarIA,
} from '../lib/iaEvaluacionUtils';
import {
  obtenerDescripcionParametroEs,
  traducirValorParametroEs,
} from '../lib/modeloNeutropeniaEs';
import {
  STATUS_CONFIGS,
  type AlcanceEvaluacionIA,
  type ExpedienteIAContexto,
  type ProcedenciaVariableIA,
  type StateHistoryItem,
  type UserRole,
} from '../types';

interface LaboratorioIAViewProps {
  modoPublico?: boolean;
  onVolverInicio?: () => void;
  expedienteContexto?: ExpedienteIAContexto | null;
  extraccionExpediente?: ResultadoExtraccionMultiDoc | null;
  analizandoDocumentos?: boolean;
  currentUserRole?: UserRole;
  onAnalizarDocumentosExpediente?: () => Promise<void> | void;
  onGuardarEventoIA?: (
    idRegistro: string,
    evento: StateHistoryItem
  ) => Promise<{ ok: boolean; mensaje?: string; eventoGuardado?: StateHistoryItem }>;
  onVolverExpediente?: () => void;
  onSalirDemoFicticio?: () => void;
}

type CuadranteMatriz = 'vp' | 'fn' | 'fp' | 'vn';

interface DetalleCuadrante {
  id: CuadranteMatriz;
  titulo: string;
  etiquetaCorto: string;
  conteo: number;
  realidad: string;
  prediccion: string;
  proporcionTexto: string;
  explicacion: string;
  tono: 'emerald' | 'red' | 'amber' | 'slate';
}

// Resultados estáticos verificados del experimento académico (sin consultas a Supabase ni inferencia simulada)
const EXPERIMENTO_RCHOP = {
  titulo: 'Predicción de neutropenia en el ciclo 4 de R-CHOP',
  subtitulo: 'Evaluación estática de red neuronal sobre cohorte académica retrospectiva',
  avisoEducativoBase: 'Experimento educativo sin validación clínica',
  cohorte: {
    totalPacientes: 714,
    positivosCsv: 29,
    negativosCsv: 685,
    positivosPublicados: 187,
    prevalenciaPct: '4,06 %',
  },
  prueba: {
    totalPacientes: 143,
    positivos: 6,
    negativos: 137,
    entrenamientoPacientes: 571,
    entrenamientoPositivos: 23,
  },
  redNeuronal: {
    positivosDetectados: 2,
    positivosOmitidos: 4,
    falsasAlertas: 4,
    negativosCorrectos: 133,
  },
  metricas: [
    {
      id: 'sensibilidad',
      nombre: 'Sensibilidad',
      valorTexto: '33,33 %',
      valorNumerico: 33.33,
      formula: '2 / (2 + 4) = 2 / 6',
      descripcion: 'Proporción de pacientes con neutropenia real que la red neuronal detectó en prueba.',
    },
    {
      id: 'precision',
      nombre: 'Precisión',
      valorTexto: '33,33 %',
      valorNumerico: 33.33,
      formula: '2 / (2 + 4) = 2 / 6',
      descripcion: 'Proporción de alertas positivas emitidas que correspondieron a casos positivos reales.',
    },
    {
      id: 'ap',
      nombre: 'Precisión promedio (AP)',
      valorTexto: '35,26 %',
      valorNumerico: 35.26,
      formula: 'Resumen curva Precisión–Sensibilidad',
      descripcion: 'Desempeño global de ordenamiento frente a un conjunto altamente desbalanceado.',
    },
  ],
} as const;

const CUADRANTES_MATRIZ: Record<CuadranteMatriz, DetalleCuadrante> = {
  vp: {
    id: 'vp',
    titulo: 'Positivos detectados (VP)',
    etiquetaCorto: 'Verdadero positivo',
    conteo: EXPERIMENTO_RCHOP.redNeuronal.positivosDetectados,
    realidad: 'Positivo real (neutropenia ciclo 4)',
    prediccion: 'Alerta positiva del modelo',
    proporcionTexto: '33,33 % de los 6 positivos en prueba',
    explicacion:
      'La red neuronal identificó correctamente 2 de los 6 pacientes que presentaron el evento en la muestra de prueba.',
    tono: 'emerald',
  },
  fn: {
    id: 'fn',
    titulo: 'Positivos omitidos (FN)',
    etiquetaCorto: 'Falso negativo',
    conteo: EXPERIMENTO_RCHOP.redNeuronal.positivosOmitidos,
    realidad: 'Positivo real (neutropenia ciclo 4)',
    prediccion: 'Sin alerta del modelo',
    proporcionTexto: '66,67 % de los 6 positivos en prueba',
    explicacion:
      '4 pacientes con neutropenia real en la partición de prueba no recibieron alerta, lo que explica la sensibilidad de 33,33 %.',
    tono: 'red',
  },
  fp: {
    id: 'fp',
    titulo: 'Falsas alertas (FP)',
    etiquetaCorto: 'Falso positivo',
    conteo: EXPERIMENTO_RCHOP.redNeuronal.falsasAlertas,
    realidad: 'Negativo real (sin evento)',
    prediccion: 'Alerta positiva del modelo',
    proporcionTexto: '2,92 % de los 137 negativos en prueba',
    explicacion:
      'El modelo generó 4 alertas sobre pacientes negativos; sumadas a los 2 aciertos, dejan la precisión en 33,33 %.',
    tono: 'amber',
  },
  vn: {
    id: 'vn',
    titulo: 'Negativos sin alerta (VN)',
    etiquetaCorto: 'Verdadero negativo',
    conteo: EXPERIMENTO_RCHOP.redNeuronal.negativosCorrectos,
    realidad: 'Negativo real (sin evento)',
    prediccion: 'Sin alerta del modelo',
    proporcionTexto: '97,08 % de los 137 negativos en prueba',
    explicacion:
      '133 de los 137 pacientes negativos de la muestra de prueba fueron descartados sin alerta (143 − 6 reales − 4 falsas alertas).',
    tono: 'slate',
  },
};

type EstadoCargaPaquete = 'verificando' | 'listo' | 'error';

interface CampoFormularioDefinicion {
  nombre: string;
  etiquetaEs: string;
  unidadEs: string;
  ayudaEs: string;
  orden: number;
  esCategorico: boolean;
  indiceCategorico: number;
  indiceNumerico: number;
  categorias: Array<string | number>;
  valorImputado: string | number;
  tipoDato: 'número' | 'texto';
}

type ProveedorIAId = 'gemini' | 'openai' | 'anthropic' | 'deepseek' | 'compatible';

interface ProveedorIACatalogo {
  id: ProveedorIAId;
  nombre: string;
  empresa: string;
  modeloPorDefecto: string;
  variableSecreto: string;
  variablesOpcionales: string[];
  descripcionEs: string;
}

const PROVEEDORES_IA_CATALOGO_DEFAULT: ProveedorIACatalogo[] = [
  {
    id: 'gemini',
    nombre: 'Google Gemini',
    empresa: 'Google',
    modeloPorDefecto: 'gemini-4-hydrogen',
    variableSecreto: 'GEMINI_API_KEY',
    variablesOpcionales: [],
    descripcionEs: 'Modelos Gemini conectados mediante el SDK oficial en el servidor.',
  },
  {
    id: 'openai',
    nombre: 'OpenAI',
    empresa: 'OpenAI',
    modeloPorDefecto: 'gpt-4o-mini',
    variableSecreto: 'OPENAI_API_KEY',
    variablesOpcionales: ['OPENAI_MODEL'],
    descripcionEs: 'Modelos GPT de OpenAI conectados por ruta segura en el servidor.',
  },
  {
    id: 'anthropic',
    nombre: 'Anthropic Claude',
    empresa: 'Anthropic',
    modeloPorDefecto: 'claude-3-5-haiku-latest',
    variableSecreto: 'ANTHROPIC_API_KEY',
    variablesOpcionales: ['ANTHROPIC_MODEL'],
    descripcionEs: 'Modelos Claude de Anthropic conectados desde el servidor.',
  },
  {
    id: 'deepseek',
    nombre: 'DeepSeek',
    empresa: 'DeepSeek',
    modeloPorDefecto: 'deepseek-chat',
    variableSecreto: 'DEEPSEEK_API_KEY',
    variablesOpcionales: ['DEEPSEEK_MODEL'],
    descripcionEs: 'Modelos DeepSeek conectados desde el servidor.',
  },
  {
    id: 'compatible',
    nombre: 'Proveedor compatible con OpenAI',
    empresa: 'Groq / Mistral / OpenRouter / Otros',
    modeloPorDefecto: 'llama-3.3-70b-versatile',
    variableSecreto: 'AI_COMPATIBLE_API_KEY',
    variablesOpcionales: ['AI_COMPATIBLE_BASE_URL', 'AI_COMPATIBLE_MODEL'],
    descripcionEs:
      'Cualquier API externa compatible con el estándar Chat Completions usando HTTPS público.',
  },
];

interface ComparacionPruebaTecnica {
  referencia: number;
  diferenciaAbsoluta: number;
  superada: boolean;
}

interface VerificacionImportacionPdf {
  verificada: boolean;
  referencia: number;
  diferenciaAbsoluta: number;
}

type OrigenFormulario =
  | { tipo: 'manual' }
  | { tipo: 'test_vector' }
  | { tipo: 'pdf'; nombreArchivo: string; coincideVectorReferencia: boolean };

interface ResultadoCalculoExperimental {
  puntaje: number;
  camposImputados: Array<{
    nombre: string;
    valorAplicado: string | number;
    tipoImputacion: 'mediana' | 'moda';
  }>;
  camposIngresados: number;
  totalCampos: number;
  comparacionPruebaTecnica: ComparacionPruebaTecnica | null;
  verificacionPdf: VerificacionImportacionPdf | null;
}

function formatearValorJSON(valor: string | number, nombreCampo?: string): string {
  if (nombreCampo) {
    return traducirValorParametroEs(nombreCampo, valor);
  }
  if (typeof valor === 'string') {
    if (valor !== valor.trim()) {
      return `"${valor}" (incluye espacio técnico final)`;
    }
    return valor;
  }
  return String(valor);
}

export default function LaboratorioIAView({
  modoPublico = false,
  onVolverInicio,
  expedienteContexto = null,
  extraccionExpediente = null,
  analizandoDocumentos = false,
  currentUserRole = 'Consulta',
  onAnalizarDocumentosExpediente,
  onGuardarEventoIA,
  onVolverExpediente,
  onSalirDemoFicticio,
}: LaboratorioIAViewProps) {
  // Aislamiento estricto: en vista pública jamás se lee ni renderiza contexto de expediente
  const expedienteActivo = modoPublico ? null : expedienteContexto;
  const extraccionActiva = modoPublico ? null : extraccionExpediente;
  const puedeEvaluarQF = !modoPublico && puedeRolEvaluarYGuardarIA(currentUserRole);

  const [cuadranteActivo, setCuadranteActivo] = useState<CuadranteMatriz>('vp');
  const detalleActivo = CUADRANTES_MATRIZ[cuadranteActivo];

  // Estado del paquete local y verificación técnica de las 101 pruebas
  const [estadoPaquete, setEstadoPaquete] = useState<EstadoCargaPaquete>('verificando');
  const [paqueteModelo, setPaqueteModelo] = useState<PaqueteModeloNeutropenia | null>(null);
  const [resultadoVerificacion, setResultadoVerificacion] =
    useState<ResultadoVerificacionPaquete | null>(null);
  const [errorVerificacion, setErrorVerificacion] = useState<string | null>(null);

  // Estado del formulario experimental (26 campos; vacío = null)
  const [borradoresNumericos, setBorradoresNumericos] = useState<Record<string, string>>({});
  const [indicesCategoricos, setIndicesCategoricos] = useState<Record<string, string>>({});
  const [casoPruebaTecnicaActivo, setCasoPruebaTecnicaActivo] = useState(false);
  const [origenFormulario, setOrigenFormulario] = useState<OrigenFormulario>({ tipo: 'manual' });
  const [errorFormulario, setErrorFormulario] = useState<string | null>(null);
  const [resultadoExperimental, setResultadoExperimental] =
    useState<ResultadoCalculoExperimental | null>(null);

  // Estado específico de revisión QF en modo expediente
  const [procedenciaCampos, setProcedenciaCampos] = useState<Record<string, ProcedenciaVariableIA>>({});
  const [conflictosActivos, setConflictosActivos] = useState<
    Record<string, FilaExtraccionVariablePdf>
  >({});
  const [candidatosActivos, setCandidatosActivos] = useState<
    Record<string, FilaExtraccionVariablePdf>
  >({});
  const [alcanceQF, setAlcanceQF] = useState<AlcanceEvaluacionIA>({
    es_dlbcl: null,
    esquema_r_chop: null,
    prediccion_ciclo_4: null,
    predictores_previos_ciclo1: null,
  });
  const [confirmacionDatosQF, setConfirmacionDatosQF] = useState(false);
  const [guardandoEvaluacionIA, setGuardandoEvaluacionIA] = useState(false);
  const [errorGuardadoIA, setErrorGuardadoIA] = useState<string | null>(null);
  const [mensajeGuardadoIA, setMensajeGuardadoIA] = useState<string | null>(null);
  const [resultadoExpedienteLocal, setResultadoExpedienteLocal] = useState<{
    puntaje: number;
    umbral: number;
    senalPositiva: boolean;
    resultadoTexto: string;
    guardadoConfirmado: boolean;
  } | null>(null);

  // Estado del módulo «Demostración desde PDF ficticio»
  const [nombreArchivoPdf, setNombreArchivoPdf] = useState<string | null>(null);
  const [leyendoPdf, setLeyendoPdf] = useState(false);
  const [errorLecturaPdf, setErrorLecturaPdf] = useState<string | null>(null);
  const [extraccionPdf, setExtraccionPdf] = useState<ResultadoExtraccionPdf | null>(null);
  const [pdfRevisadoConfirmado, setPdfRevisadoConfirmado] = useState(false);

  // Módulo de conexión de proveedores externos de IA (exclusivo para simulaciones sintéticas sin datos clínicos)
  const [proveedoresIA, setProveedoresIA] = useState<ProveedorIACatalogo[]>(
    PROVEEDORES_IA_CATALOGO_DEFAULT
  );
  const [proveedorIASeleccionado, setProveedorIASeleccionado] = useState<ProveedorIAId>('gemini');
  const [modeloIAPersonalizado, setModeloIAPersonalizado] = useState('');
  const [cargandoExplicacionGemini, setCargandoExplicacionGemini] = useState(false);
  const [explicacionGemini, setExplicacionGemini] = useState<{
    proveedor: string;
    modelo: string;
    texto: string;
  } | null>(null);
  const [errorExplicacionGemini, setErrorExplicacionGemini] = useState<string | null>(null);

  const cargarYVerificarPaquete = useCallback(async (signal?: AbortSignal) => {
    setEstadoPaquete('verificando');
    setErrorVerificacion(null);
    setResultadoVerificacion(null);
    setPaqueteModelo(null);
    setCasoPruebaTecnicaActivo(false);
    setOrigenFormulario({ tipo: 'manual' });
    setNombreArchivoPdf(null);
    setLeyendoPdf(false);
    setErrorLecturaPdf(null);
    setExtraccionPdf(null);
    setPdfRevisadoConfirmado(false);
    setResultadoExperimental(null);
    setExplicacionGemini(null);
    setErrorExplicacionGemini(null);
    setErrorFormulario(null);

    try {
      const respuesta = await fetch('/modelo_web_neutropenia.json', {
        cache: 'no-store',
        signal,
      });
      if (!respuesta.ok) {
        throw new Error(
          `No se pudo cargar /modelo_web_neutropenia.json (HTTP ${respuesta.status}).`
        );
      }
      const paquete = (await respuesta.json()) as PaqueteModeloNeutropenia;
      const verificacion = verificarPaquete(paquete);

      if (verificacion.casos !== 101) {
        throw new Error(
          `Se esperaban 101 pruebas de verificación y se ejecutaron ${verificacion.casos}.`
        );
      }

      setPaqueteModelo(paquete);
      setResultadoVerificacion(verificacion);
      setEstadoPaquete('listo');

      // Inicializar los 26 campos vacíos (equivalente a null)
      const numericosIniciales: Record<string, string> = {};
      const categoricosIniciales: Record<string, string> = {};
      for (const nombre of paquete.input_columns) {
        if (paquete.preprocessor.categorical.includes(nombre)) {
          categoricosIniciales[nombre] = '';
        } else {
          numericosIniciales[nombre] = '';
        }
      }
      setBorradoresNumericos(numericosIniciales);
      setIndicesCategoricos(categoricosIniciales);
    } catch (err) {
      if (signal?.aborted) return;
      const mensaje =
        err instanceof Error ? err.message : 'Error desconocido al verificar el paquete del modelo.';
      setErrorVerificacion(mensaje);
      setEstadoPaquete('error');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void cargarYVerificarPaquete(controller.signal);
    return () => controller.abort();
  }, [cargarYVerificarPaquete]);

  useEffect(() => {
    if (expedienteActivo) return;
    const controller = new AbortController();
    fetch('/api/ia/proveedores', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { proveedores?: ProveedorIACatalogo[] } | null) => {
        if (Array.isArray(data?.proveedores) && data.proveedores.length > 0) {
          setProveedoresIA(data.proveedores);
        }
      })
      .catch(() => {
        // Conserva catálogo base si el entorno es estático
      });
    return () => controller.abort();
  }, [expedienteActivo]);

  const proveedorActual = useMemo(
    () =>
      proveedoresIA.find((p) => p.id === proveedorIASeleccionado) ??
      proveedoresIA[0] ??
      PROVEEDORES_IA_CATALOGO_DEFAULT[0],
    [proveedoresIA, proveedorIASeleccionado]
  );

  const camposFormulario = useMemo<CampoFormularioDefinicion[]>(() => {
    if (!paqueteModelo) return [];
    const pp = paqueteModelo.preprocessor;

    return paqueteModelo.input_columns.map((nombre, orden) => {
      const descEs = obtenerDescripcionParametroEs(nombre);
      const indiceCategorico = pp.categorical.indexOf(nombre);
      if (indiceCategorico !== -1) {
        const categorias = pp.categories[indiceCategorico] ?? [];
        const todasNumericas =
          categorias.length > 0 && categorias.every((c) => typeof c === 'number');
        return {
          nombre,
          etiquetaEs: descEs.etiquetaEs,
          unidadEs: descEs.unidadEs,
          ayudaEs: descEs.ayudaEs,
          orden,
          esCategorico: true,
          indiceCategorico,
          indiceNumerico: -1,
          categorias,
          valorImputado: pp.modes[indiceCategorico],
          tipoDato: todasNumericas ? 'número' : 'texto',
        };
      }

      const indiceNumerico = pp.numeric.indexOf(nombre);
      return {
        nombre,
        etiquetaEs: descEs.etiquetaEs,
        unidadEs: descEs.unidadEs,
        ayudaEs: descEs.ayudaEs,
        orden,
        esCategorico: false,
        indiceCategorico: -1,
        indiceNumerico,
        categorias: [],
        valorImputado: pp.medians[indiceNumerico],
        tipoDato: 'número',
      };
    });
  }, [paqueteModelo]);

  const formularioHabilitado =
    estadoPaquete === 'listo' &&
    paqueteModelo !== null &&
    resultadoVerificacion !== null &&
    resultadoVerificacion.casos === 101;

  // Sincronizar campos editables, procedencia, candidatos, conflictos y confirmación previa cuando se abre un expediente
  useEffect(() => {
    if (!formularioHabilitado || !paqueteModelo) return;

    if (!expedienteActivo) {
      setProcedenciaCampos({});
      setConflictosActivos({});
      setCandidatosActivos({});
      setAlcanceQF({
        es_dlbcl: null,
        esquema_r_chop: null,
        prediccion_ciclo_4: null,
        predictores_previos_ciclo1: null,
      });
      setConfirmacionDatosQF(false);
      setErrorGuardadoIA(null);
      setMensajeGuardadoIA(null);
      setResultadoExpedienteLocal(null);
      return;
    }

    const ultimo = expedienteActivo.ultimo_evento_ia;
    const usarRevisionGuardada =
      Boolean(ultimo?.confirmacion_qf?.confirmado) &&
      !expedienteActivo.invalidado_por_documentos &&
      Boolean(ultimo?.variables_revisadas);

    const valoresOrigen: Record<string, string | number | null> = usarRevisionGuardada
      ? ultimo!.variables_revisadas!
      : extraccionActiva?.registro ?? {};

    const numInit: Record<string, string> = {};
    const catInit: Record<string, string> = {};
    for (const campo of camposFormulario) {
      const val = Object.prototype.hasOwnProperty.call(valoresOrigen, campo.nombre)
        ? valoresOrigen[campo.nombre]
        : null;
      if (campo.esCategorico) {
        if (val === null || val === undefined) {
          catInit[campo.nombre] = '';
        } else {
          const idx = campo.categorias.findIndex((c) => Object.is(c, val));
          catInit[campo.nombre] = idx !== -1 ? String(idx) : '';
        }
      } else {
        numInit[campo.nombre] =
          typeof val === 'number' && Number.isFinite(val) ? String(val) : '';
      }
    }

    setBorradoresNumericos(numInit);
    setIndicesCategoricos(catInit);
    setCasoPruebaTecnicaActivo(false);
    setOrigenFormulario({ tipo: 'manual' });
    setErrorFormulario(null);
    setResultadoExperimental(null);
    setErrorGuardadoIA(null);
    setMensajeGuardadoIA(null);

    const mapaProc: Record<string, ProcedenciaVariableIA> = {};
    const mapaConflictos: Record<string, FilaExtraccionVariablePdf> = {};
    const mapaCandidatos: Record<string, FilaExtraccionVariablePdf> = {};

    if (!usarRevisionGuardada && extraccionActiva) {
      for (const fila of extraccionActiva.filas) {
        const f0 = fila.fuentes?.[0];
        if (f0) {
          mapaProc[fila.nombre] = {
            campo: fila.nombre,
            categoria: f0.categoria ?? 'historia_clinica',
            nombre_archivo: f0.nombre_archivo,
            pagina: f0.pagina,
            metodo: f0.origenTipo,
            unidad_original: f0.unidadOriginal ?? null,
            unidad_normalizada: f0.unidadNormalizada ?? null,
            nota_conversion: f0.notaConversion ?? null,
          };
        }
        if (fila.estado === 'conflicto') {
          mapaConflictos[fila.nombre] = fila;
        }
        if (fila.estado === 'candidato_revisar') {
          mapaCandidatos[fila.nombre] = fila;
        }
      }
    } else if (usarRevisionGuardada && ultimo?.procedencia_resumen) {
      for (const p of ultimo.procedencia_resumen) {
        mapaProc[p.campo] = p;
      }
    }

    setProcedenciaCampos(mapaProc);
    setConflictosActivos(mapaConflictos);
    setCandidatosActivos(mapaCandidatos);

    if (ultimo && !expedienteActivo.invalidado_por_documentos && ultimo.alcance) {
      setAlcanceQF({ ...ultimo.alcance });
    } else {
      setAlcanceQF({
        es_dlbcl: null,
        esquema_r_chop: null,
        prediccion_ciclo_4: null,
        predictores_previos_ciclo1: null,
      });
    }

    if (
      usarRevisionGuardada &&
      ultimo &&
      typeof ultimo.puntaje === 'number' &&
      Number.isFinite(ultimo.puntaje)
    ) {
      setConfirmacionDatosQF(true);
      setResultadoExpedienteLocal({
        puntaje: ultimo.puntaje,
        umbral: ultimo.umbral_referencia ?? UMBRAL_EXPERIMENTAL_DEFAULT,
        senalPositiva: Boolean(ultimo.alerta_qf),
        resultadoTexto: ultimo.resultado_texto || '',
        guardadoConfirmado: true,
      });
    } else {
      setConfirmacionDatosQF(false);
      setResultadoExpedienteLocal(null);
    }
  }, [
    formularioHabilitado,
    paqueteModelo,
    camposFormulario,
    expedienteActivo?.id_registro,
    expedienteActivo?.documentos_fingerprint,
    expedienteActivo?.invalidado_por_documentos,
    expedienteActivo?.ultimo_evento_ia?.fecha_evento,
    expedienteActivo?.ultimo_evento_ia?.hora_evento,
    expedienteActivo?.ultimo_evento_ia?.estado_ia,
    extraccionActiva,
  ]);

  const mensajeBannerEducativo = formularioHabilitado
    ? `${EXPERIMENTO_RCHOP.avisoEducativoBase}. Modelo local conectado para demostración académica`
    : estadoPaquete === 'error'
      ? `${EXPERIMENTO_RCHOP.avisoEducativoBase}. Error al verificar el modelo local`
      : `${EXPERIMENTO_RCHOP.avisoEducativoBase}. Verificando paquete local para demostración académica`;

  const todasLas26VariablesVacias = useMemo(() => {
    if (!camposFormulario.length) return true;
    return camposFormulario.every((campo) => {
      if (campo.esCategorico) {
        return (indicesCategoricos[campo.nombre] ?? '') === '';
      }
      return (borradoresNumericos[campo.nombre] ?? '').trim() === '';
    });
  }, [camposFormulario, indicesCategoricos, borradoresNumericos]);

  const nombresFaltantesFormulario = useMemo(() => {
    if (!camposFormulario.length) return [];
    const faltantes: string[] = [];
    for (const campo of camposFormulario) {
      if (campo.esCategorico) {
        if ((indicesCategoricos[campo.nombre] ?? '') === '') faltantes.push(campo.nombre);
      } else {
        if ((borradoresNumericos[campo.nombre] ?? '').trim() === '') faltantes.push(campo.nombre);
      }
    }
    return faltantes;
  }, [camposFormulario, indicesCategoricos, borradoresNumericos]);

  const faltantesEnFormularioCount = nombresFaltantesFormulario.length || (!camposFormulario.length ? 26 : 0);

  const filaExtraccionPorNombre = useMemo(() => {
    const mapa: Record<string, FilaExtraccionVariablePdf> = {};
    if (extraccionActiva?.filas) {
      for (const fila of extraccionActiva.filas) {
        mapa[fila.nombre] = fila;
      }
    }
    return mapa;
  }, [extraccionActiva]);

  const marcarCampoModificado = (nombreCampo?: string) => {
    setCasoPruebaTecnicaActivo(false);
    setOrigenFormulario({ tipo: 'manual' });
    setErrorFormulario(null);
    setResultadoExperimental(null);
    setExplicacionGemini(null);
    setErrorExplicacionGemini(null);

    if (expedienteActivo) {
      // Editar cualquier variable invalida el puntaje previo y la confirmación QF
      setConfirmacionDatosQF(false);
      setResultadoExpedienteLocal(null);
      setMensajeGuardadoIA(null);
      setErrorGuardadoIA(null);
      if (nombreCampo) {
        setProcedenciaCampos((prev) => ({
          ...prev,
          [nombreCampo]: {
            campo: nombreCampo,
            categoria: 'manual',
            nombre_archivo: 'Edición manual QF',
            pagina: null,
            metodo: 'edicion_qf',
          },
        }));
        setConflictosActivos((prev) => {
          if (!prev[nombreCampo]) return prev;
          const copia = { ...prev };
          delete copia[nombreCampo];
          return copia;
        });
        setCandidatosActivos((prev) => {
          if (!prev[nombreCampo]) return prev;
          const copia = { ...prev };
          delete copia[nombreCampo];
          return copia;
        });
      }
    }
  };

  const reiniciarBorradoresFormulario = (paquete: PaqueteModeloNeutropenia) => {
    const numericosVacios: Record<string, string> = {};
    const categoricosVacios: Record<string, string> = {};
    for (const nombre of paquete.input_columns) {
      if (paquete.preprocessor.categorical.includes(nombre)) {
        categoricosVacios[nombre] = '';
      } else {
        numericosVacios[nombre] = '';
      }
    }
    setBorradoresNumericos(numericosVacios);
    setIndicesCategoricos(categoricosVacios);
  };

  const limpiarCamposANull = () => {
    if (!paqueteModelo) return;
    reiniciarBorradoresFormulario(paqueteModelo);
    setCasoPruebaTecnicaActivo(false);
    setOrigenFormulario({ tipo: 'manual' });
    setErrorFormulario(null);
    setResultadoExperimental(null);
    setExplicacionGemini(null);
    setErrorExplicacionGemini(null);
    if (expedienteActivo) {
      setConfirmacionDatosQF(false);
      setResultadoExpedienteLocal(null);
      setMensajeGuardadoIA(null);
      setErrorGuardadoIA(null);
      setProcedenciaCampos({});
    }
  };

  const cargarCasoPruebaTecnica = () => {
    if (!formularioHabilitado || !paqueteModelo) return;
    const casoReferencia = paqueteModelo.test_vectors?.[0];
    if (!casoReferencia) {
      setErrorFormulario('No se encontró el caso de referencia técnica en el paquete del modelo.');
      return;
    }

    const numericosPrueba: Record<string, string> = {};
    const categoricosPrueba: Record<string, string> = {};

    for (const campo of camposFormulario) {
      const valor = casoReferencia.input[campo.nombre];
      if (campo.esCategorico) {
        if (valor === null || valor === undefined) {
          categoricosPrueba[campo.nombre] = '';
        } else {
          const indiceExacto = campo.categorias.findIndex((cat) => cat === valor);
          if (indiceExacto === -1) {
            setErrorFormulario(
              `El valor de referencia en "${campo.etiquetaEs}" no coincide con las categorías del preprocesador.`
            );
            return;
          }
          categoricosPrueba[campo.nombre] = String(indiceExacto);
        }
      } else {
        if (valor === null || valor === undefined) {
          numericosPrueba[campo.nombre] = '';
        } else if (typeof valor === 'number' && Number.isFinite(valor)) {
          numericosPrueba[campo.nombre] = String(valor);
        } else {
          setErrorFormulario(
            `Valor numérico inválido en el caso de referencia para "${campo.etiquetaEs}".`
          );
          return;
        }
      }
    }

    setBorradoresNumericos(numericosPrueba);
    setIndicesCategoricos(categoricosPrueba);
    setCasoPruebaTecnicaActivo(true);
    setOrigenFormulario({ tipo: 'test_vector' });
    setErrorFormulario(null);
    setResultadoExperimental(null);
    setExplicacionGemini(null);
    setErrorExplicacionGemini(null);
  };

  const manejarDescargarPdfDemo = () => {
    if (!formularioHabilitado || !paqueteModelo) return;
    descargarPdfFicticioDemo(paqueteModelo);
  };

  const manejarSeleccionArchivoPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo || !formularioHabilitado || !paqueteModelo) return;

    setLeyendoPdf(true);
    setNombreArchivoPdf(archivo.name);
    setErrorLecturaPdf(null);
    setExtraccionPdf(null);
    setPdfRevisadoConfirmado(false);

    // Exigir revisión antes del cálculo: limpiar estado previo del formulario al cargar nuevo PDF
    reiniciarBorradoresFormulario(paqueteModelo);
    setCasoPruebaTecnicaActivo(false);
    setOrigenFormulario({ tipo: 'manual' });
    setErrorFormulario(null);
    setResultadoExperimental(null);
    setExplicacionGemini(null);
    setErrorExplicacionGemini(null);

    try {
      const resultado = await extraerYParsearArchivoPdf(archivo, paqueteModelo);
      setExtraccionPdf(resultado);
      if (resultado.errorGeneral) {
        setErrorLecturaPdf(resultado.errorGeneral);
      }
    } catch (err) {
      setErrorLecturaPdf(
        err instanceof Error
          ? err.message
          : 'No se pudo leer el archivo PDF seleccionado en el navegador.'
      );
    } finally {
      setLeyendoPdf(false);
    }
  };

  const manejarRevisarYUsarPdf = () => {
    if (!formularioHabilitado || !paqueteModelo || !extraccionPdf || !extraccionPdf.puedeRevisarYUsar) {
      return;
    }

    const numericosPdf: Record<string, string> = {};
    const categoricosPdf: Record<string, string> = {};

    for (const campo of camposFormulario) {
      const valor = extraccionPdf.registro[campo.nombre];
      if (campo.esCategorico) {
        if (valor === null || valor === undefined) {
          categoricosPdf[campo.nombre] = '';
        } else {
          const idx = campo.categorias.findIndex((cat) => Object.is(cat, valor));
          if (idx === -1) {
            setErrorFormulario(
              `El valor extraído en "${campo.etiquetaEs}" no pertenece al catálogo del paquete.`
            );
            return;
          }
          categoricosPdf[campo.nombre] = String(idx);
        }
      } else {
        if (valor === null || valor === undefined) {
          numericosPdf[campo.nombre] = '';
        } else if (typeof valor === 'number' && Number.isFinite(valor)) {
          numericosPdf[campo.nombre] = String(valor);
        } else {
          setErrorFormulario(`El valor numérico extraído en "${campo.etiquetaEs}" no es válido.`);
          return;
        }
      }
    }

    setBorradoresNumericos(numericosPdf);
    setIndicesCategoricos(categoricosPdf);
    setPdfRevisadoConfirmado(true);
    setCasoPruebaTecnicaActivo(false);
    setOrigenFormulario({
      tipo: 'pdf',
      nombreArchivo: nombreArchivoPdf ?? 'documento.pdf',
      coincideVectorReferencia: extraccionPdf.coincideVectorReferencia,
    });
    setErrorFormulario(null);
    setResultadoExperimental(null);
    setExplicacionGemini(null);
    setErrorExplicacionGemini(null);
  };

  const manejarCalcularPuntaje = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formularioHabilitado || !paqueteModelo) return;

    setErrorFormulario(null);

    try {
      const registro: RegistroEntradaNeutropenia = {};
      const camposImputados: ResultadoCalculoExperimental['camposImputados'] = [];
      let camposIngresados = 0;

      for (const campo of camposFormulario) {
        let valorFinal: ValorEntradaNeutropenia = null;

        if (campo.esCategorico) {
          const indiceStr = indicesCategoricos[campo.nombre] ?? '';
          if (indiceStr === '') {
            valorFinal = null;
          } else {
            const idx = Number(indiceStr);
            if (!Number.isInteger(idx) || idx < 0 || idx >= campo.categorias.length) {
              throw new Error(`Selección inválida en el parámetro "${campo.etiquetaEs}".`);
            }
            valorFinal = campo.categorias[idx];
          }
        } else {
          const raw = (borradoresNumericos[campo.nombre] ?? '').trim();
          if (raw === '') {
            valorFinal = null;
          } else {
            const numero = Number(raw);
            if (!Number.isFinite(numero)) {
              throw new Error(`Valor numérico inválido en "${campo.etiquetaEs}".`);
            }
            valorFinal = numero;
          }
        }

        registro[campo.nombre] = valorFinal;

        if (valorFinal === null) {
          camposImputados.push({
            nombre: campo.nombre,
            valorAplicado: campo.valorImputado,
            tipoImputacion: campo.esCategorico ? 'moda' : 'mediana',
          });
        } else {
          camposIngresados += 1;
        }
      }

      if (camposIngresados === 0) {
        setResultadoExperimental(null);
        setErrorFormulario(
          'No se puede calcular cuando las 26 variables están vacías (sin dato). Revise los datos de un PDF, cargue el caso de prueba técnica o ingrese al menos una variable.'
        );
        return;
      }

      const puntaje = puntuar(paqueteModelo, registro);
      let comparacionPruebaTecnica: ComparacionPruebaTecnica | null = null;
      let verificacionPdf: VerificacionImportacionPdf | null = null;

      if (casoPruebaTecnicaActivo && paqueteModelo.test_vectors?.[0]) {
        const referencia = paqueteModelo.test_vectors[0].keras_score;
        const diferenciaAbsoluta = Math.abs(puntaje - referencia);
        comparacionPruebaTecnica = {
          referencia,
          diferenciaAbsoluta,
          superada: diferenciaAbsoluta <= 0.00001,
        };
      } else if (
        origenFormulario.tipo === 'pdf' &&
        origenFormulario.coincideVectorReferencia &&
        paqueteModelo.test_vectors?.[0]
      ) {
        const referencia = paqueteModelo.test_vectors[0].keras_score;
        const diferenciaAbsoluta = Math.abs(puntaje - referencia);
        if (diferenciaAbsoluta <= 1e-5) {
          verificacionPdf = {
            verificada: true,
            referencia,
            diferenciaAbsoluta,
          };
        }
      }

      setResultadoExperimental({
        puntaje,
        camposImputados,
        camposIngresados,
        totalCampos: camposFormulario.length,
        comparacionPruebaTecnica,
        verificacionPdf,
      });
      setExplicacionGemini(null);
      setErrorExplicacionGemini(null);
    } catch (err) {
      setResultadoExperimental(null);
      setExplicacionGemini(null);
      setErrorExplicacionGemini(null);
      setErrorFormulario(
        err instanceof Error
          ? err.message
          : 'No fue posible calcular el puntaje experimental con los datos ingresados.'
      );
    }
  };

  const solicitarExplicacionGeminiSintetica = async () => {
    if (expedienteActivo || !resultadoExperimental || cargandoExplicacionGemini) return;

    setCargandoExplicacionGemini(true);
    setErrorExplicacionGemini(null);

    try {
      const origenPayload =
        origenFormulario.tipo === 'pdf'
          ? 'pdf_sintetico'
          : origenFormulario.tipo === 'test_vector'
            ? 'test_vector'
            : 'manual';

      const resp = await fetch('/api/ia/interpretar-experimento', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proveedor: proveedorActual.id,
          modeloOpcional: modeloIAPersonalizado.trim() || undefined,
          puntaje: resultadoExperimental.puntaje,
          umbralReferencia: UMBRAL_EXPERIMENTAL_DEFAULT,
          camposIngresados: resultadoExperimental.camposIngresados,
          totalCampos: resultadoExperimental.totalCampos,
          camposImputados: resultadoExperimental.camposImputados.map((c) => ({
            nombre: c.nombre,
            tipoImputacion: c.tipoImputacion,
          })),
          origen: origenPayload,
        }),
      });

      const payload = (await resp.json().catch(() => null)) as {
        explicacion?: string;
        proveedor?: string;
        modelo?: string;
        error?: string;
      } | null;

      if (!resp.ok || !payload?.explicacion) {
        throw new Error(
          payload?.error ||
            `No se pudo obtener respuesta de ${proveedorActual.nombre} (código ${resp.status}).`
        );
      }

      setExplicacionGemini({
        proveedor: payload.proveedor || proveedorActual.nombre,
        modelo: payload.modelo || modeloIAPersonalizado.trim() || proveedorActual.modeloPorDefecto,
        texto: payload.explicacion,
      });
    } catch (err) {
      setErrorExplicacionGemini(
        err instanceof Error
          ? err.message
          : `No se pudo consultar el proveedor ${proveedorActual.nombre}.`
      );
    } finally {
      setCargandoExplicacionGemini(false);
    }
  };

  const leerValoresActualesFormulario = (): RegistroEntradaNeutropenia => {
    const registro: RegistroEntradaNeutropenia = {};
    for (const campo of camposFormulario) {
      if (campo.esCategorico) {
        const idxStr = indicesCategoricos[campo.nombre] ?? '';
        if (idxStr === '') {
          registro[campo.nombre] = null;
        } else {
          const idx = Number(idxStr);
          registro[campo.nombre] =
            Number.isInteger(idx) && idx >= 0 && idx < campo.categorias.length
              ? campo.categorias[idx]
              : null;
        }
      } else {
        const raw = (borradoresNumericos[campo.nombre] ?? '').trim();
        if (raw === '') {
          registro[campo.nombre] = null;
        } else {
          const num = Number(raw);
          registro[campo.nombre] = Number.isFinite(num) ? num : null;
        }
      }
    }
    return registro;
  };

  const aplicarValorConflicto = (
    nombreCampo: string,
    valor: ValorEntradaNeutropenia,
    fuente: {
      categoria?: ProcedenciaVariableIA['categoria'];
      nombre_archivo: string;
      pagina: number | null;
      origenTipo: ProcedenciaVariableIA['metodo'];
      unidadOriginal?: string | null;
      unidadNormalizada?: string | null;
      notaConversion?: string | null;
    }
  ) => {
    const campo = camposFormulario.find((c) => c.nombre === nombreCampo);
    if (!campo) return;

    if (campo.esCategorico) {
      const idx = campo.categorias.findIndex((c) => Object.is(c, valor));
      if (idx !== -1) {
        setIndicesCategoricos((prev) => ({ ...prev, [nombreCampo]: String(idx) }));
      }
    } else if (typeof valor === 'number' && Number.isFinite(valor)) {
      setBorradoresNumericos((prev) => ({ ...prev, [nombreCampo]: String(valor) }));
    }

    setConfirmacionDatosQF(false);
    setResultadoExpedienteLocal(null);
    setMensajeGuardadoIA(null);
    setErrorGuardadoIA(null);
    setProcedenciaCampos((prev) => ({
      ...prev,
      [nombreCampo]: {
        campo: nombreCampo,
        categoria: fuente.categoria ?? 'historia_clinica',
        nombre_archivo: fuente.nombre_archivo,
        pagina: fuente.pagina,
        metodo: fuente.origenTipo,
        unidad_original: fuente.unidadOriginal ?? null,
        unidad_normalizada: fuente.unidadNormalizada ?? null,
        nota_conversion: fuente.notaConversion ?? null,
      },
    }));
    setConflictosActivos((prev) => {
      const copia = { ...prev };
      delete copia[nombreCampo];
      return copia;
    });
    setCandidatosActivos((prev) => {
      if (!prev[nombreCampo]) return prev;
      const copia = { ...prev };
      delete copia[nombreCampo];
      return copia;
    });
  };

  const manejarGuardarFueraDeAlcance = async () => {
    if (!expedienteActivo || !onGuardarEventoIA || !puedeEvaluarQF) return;
    setErrorGuardadoIA(null);
    setMensajeGuardadoIA(null);
    setGuardandoEvaluacionIA(true);

    try {
      const evento = construirEventoIA(
        { estado_actual: expedienteActivo.estado_actual },
        currentUserRole,
        {
          estado_ia: 'fuera_de_alcance',
          origen: expedienteActivo.es_demo_ficticio ? 'demo_ficticio' : 'evaluacion_qf',
          documentos_fingerprint: expedienteActivo.documentos_fingerprint,
          modelo_formato: paqueteModelo?.format,
          modelo_hash: paqueteModelo ? calcularHashModelo(paqueteModelo) : undefined,
          umbral_referencia: paqueteModelo?.historical_threshold ?? UMBRAL_EXPERIMENTAL_DEFAULT,
          puntaje: null,
          alerta_qf: false,
          alcance: {
            ...alcanceQF,
            motivo_fuera_alcance:
              'Expediente marcado como fuera de alcance del modelo DLBCL R-CHOP ciclo 4; se bloquea puntuar.',
          },
          resumen_motivo:
            'Fuera de alcance: expediente distinto de DLBCL R-CHOP ciclo 4 con predictores previos/ciclo 1. No se ejecuta puntuar.',
          invalidado_por_cambio_documental: false,
        }
      );

      const guardado = await onGuardarEventoIA(expedienteActivo.id_registro, evento);
      if (!guardado.ok) {
        setErrorGuardadoIA(guardado.mensaje || 'No se pudo guardar el estado Fuera de alcance.');
        return;
      }
      setResultadoExpedienteLocal(null);
      setMensajeGuardadoIA(
        expedienteActivo.es_demo_ficticio
          ? 'Demo actualizada en memoria como Fuera de alcance (sin puntuar).'
          : 'Expediente registrado como Fuera de alcance en el historial del expediente (sin puntuar).'
      );
    } finally {
      setGuardandoEvaluacionIA(false);
    }
  };

  const manejarConfirmarYGuardarExpediente = async () => {
    if (!expedienteActivo || !onGuardarEventoIA) return;
    setErrorGuardadoIA(null);
    setMensajeGuardadoIA(null);
    setErrorFormulario(null);

    const valores = leerValoresActualesFormulario();
    const conflictosRestantes = Object.keys(conflictosActivos).length;
    const requiereOCR = Boolean(
      extraccionActiva && extraccionActiva.documentosSinTexto.length > 0
    );
    const errorLectura = Boolean(
      extraccionActiva && extraccionActiva.documentosConError.length > 0
    );

    const ejecucion = ejecutarEvaluacionExpedienteConfirmada({
      registro: {
        id_registro: expedienteActivo.id_registro,
        fecha_registro: '',
        hora_registro: '',
        usuario_registro: '',
        nombre_paciente: '',
        apellidos_paciente: '',
        numero_documento: '',
        eps: '',
        medico: '',
        tipo_error: '',
        origen_formula: 'Sala de Quimioterapia',
        estado_actual: expedienteActivo.estado_actual,
        historial_estados: [],
        historia_clinica: [],
        politerapia_monoterapia: [],
        formula_medica: [],
        consentimiento_informado: [],
        resultados_laboratorio: [],
        resultados_imagenes: [],
        autorizacion_eps: [],
        otros_documentos: [],
      },
      usuario: currentUserRole,
      rolUsuario: currentUserRole,
      paqueteVerificado: formularioHabilitado,
      paquete: paqueteModelo,
      valores,
      alcance: alcanceQF,
      confirmacionDatos: confirmacionDatosQF,
      conflictosCount: conflictosRestantes,
      invalidasCount: 0,
      requiereOCR,
      errorLectura,
      procedenciaResumen: Object.values(procedenciaCampos),
      origen: expedienteActivo.es_demo_ficticio ? 'demo_ficticio' : 'evaluacion_qf',
    });

    if (!ejecucion.ok) {
      const fallo = ejecucion as Extract<typeof ejecucion, { ok: false }>;
      setErrorGuardadoIA(fallo.motivo);
      return;
    }

    // Reemplazar documentos_fingerprint con el del expediente real/demo
    const eventoConFp: StateHistoryItem = {
      ...ejecucion.evento,
      evaluacion_ia: ejecucion.evento.evaluacion_ia
        ? {
            ...ejecucion.evento.evaluacion_ia,
            documentos_fingerprint: expedienteActivo.documentos_fingerprint,
          }
        : undefined,
    };

    setGuardandoEvaluacionIA(true);
    try {
      const guardado = await onGuardarEventoIA(expedienteActivo.id_registro, eventoConFp);
      if (!guardado.ok) {
        setErrorGuardadoIA(
          guardado.mensaje || 'Error al guardar la evaluación IA en el servidor.'
        );
        return;
      }

      const ev = eventoConFp.evaluacion_ia!;
      setResultadoExpedienteLocal({
        puntaje: ejecucion.puntaje,
        umbral: ev.umbral_referencia ?? UMBRAL_EXPERIMENTAL_DEFAULT,
        senalPositiva: Boolean(ev.alerta_qf),
        resultadoTexto: ev.resultado_texto || '',
        guardadoConfirmado: true,
      });
      setMensajeGuardadoIA(
        expedienteActivo.es_demo_ficticio
          ? 'Evaluación IA de demostración completada en memoria (sin escritura en Supabase).'
          : 'Evaluación IA guardada correctamente en el historial del expediente (sin modificar el estado del trámite).'
      );
    } finally {
      setGuardandoEvaluacionIA(false);
    }
  };

  return (
    <div
      className={
        modoPublico
          ? 'min-h-screen bg-[#0B1120] text-[#F3F4F6] font-sans flex flex-col'
          : 'text-[#F3F4F6] font-sans'
      }
    >
      {/* Cabecera pública independiente y banner fijo superior */}
      <div
        className={
          modoPublico
            ? 'sticky top-0 z-30 bg-[#0B1120]/95 backdrop-blur border-b border-[#1F2937]'
            : 'sticky top-16 z-20 -mx-4 sm:-mx-6 -mt-4 sm:-mt-6 mb-6 bg-[#0B1120]/95 backdrop-blur border-b border-[#1F2937]'
        }
      >
        {modoPublico && (
          <header className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 border-b border-[#1F2937]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#131B2E] border border-[#1F2937] text-[#22D3EE] flex items-center justify-center shrink-0">
                <BrainCircuit className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-[#F3F4F6] truncate">
                  Laboratorio de IA
                </h1>
                <p className="text-xs text-[#9CA3AF] truncate">
                  Vista pública académica · Sin conexión a pacientes ni Supabase
                </p>
              </div>
            </div>

            {onVolverInicio && (
              <button
                id="ai-lab-back-home-btn"
                type="button"
                onClick={onVolverInicio}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#131B2E] hover:bg-[#1F2937] border border-[#1F2937] text-xs font-semibold text-[#F3F4F6] transition whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
                Volver al inicio
              </button>
            )}
          </header>
        )}

        {/* Banner fijo superior de advertencia educativa */}
        <div
          role="status"
          aria-label="Advertencia educativa del experimento"
          className="bg-[#1A1610] border-b border-amber-500/30 px-4 sm:px-6 py-2.5"
        >
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5 text-amber-200 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Advertencia educativa: {mensajeBannerEducativo}.</span>
            </div>
            <span className="text-xs font-mono tabular-nums text-amber-300/90">
              Resultados académicos + motor local · La verificación técnica no constituye validación clínica
            </span>
          </div>
        </div>
      </div>

      {/* Contenido principal */}
      <div
        className={
          modoPublico
            ? 'max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 flex-1'
            : 'max-w-6xl mx-auto space-y-6 pb-6'
        }
      >
        {/* Encabezado de la pantalla */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#1F2937] pb-5">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
              <span className="text-[#22D3EE] font-semibold">Laboratorio de IA</span>
              <span aria-hidden="true">·</span>
              <span>Esquema R-CHOP (Ciclo 4)</span>
              <span aria-hidden="true">·</span>
              <span>
                {expedienteActivo
                  ? `Revisión de expediente ${expedienteActivo.id_registro}`
                  : 'Resultados históricos del estudio y motor local'}
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F3F4F6]">
              {EXPERIMENTO_RCHOP.titulo}
            </h2>
            <p className="text-sm text-[#9CA3AF] leading-relaxed">
              {expedienteActivo
                ? 'Modo de revisión asistida en el navegador sobre documentos PDF relevantes del expediente seleccionado. Requiere verificación humana de los 26 parámetros y confirmación de alcance por Químico Farmacéutico o Administrador.'
                : `${EXPERIMENTO_RCHOP.subtitulo}. Presentación fiel de los registros históricos evaluados en el cuaderno experimental (archivo de datos) y ejecución local únicamente para casos ficticios, sin consultas a historias clínicas reales.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {expedienteActivo && onVolverExpediente && (
              <button
                id="ai-lab-back-expedient-btn"
                type="button"
                onClick={onVolverExpediente}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#131B2E] hover:bg-[#1F2937] border border-[#22D3EE]/40 text-xs font-semibold text-[#F3F4F6] transition"
              >
                <ArrowLeft className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
                Volver al expediente
              </button>
            )}
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#9CA3AF] bg-[#131B2E] border border-[#1F2937] rounded-lg px-3.5 py-2">
              <Database className="w-4 h-4 text-[#3B82F6]" aria-hidden="true" />
              <span>Cohorte histórica de referencia: 714 filas</span>
            </div>
          </div>
        </section>

        {/* Panel de contexto de expediente autenticado (nunca visible en modoPublico) */}
        {expedienteActivo && (
          <section
            id="ai-lab-expedient-panel"
            aria-label="Contexto del expediente para revisión IA"
            className="bg-[#131B2E] border border-[#22D3EE]/40 rounded-xl p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#1F2937] pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {expedienteActivo.es_demo_ficticio && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
                      Caso Ficticio Demo (Sin Supabase)
                    </span>
                  )}
                  <span className="font-mono text-sm font-bold text-[#22D3EE]">
                    Expediente {expedienteActivo.id_registro}
                  </span>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                      CONFIG_ESTADO_IA[expedienteActivo.estado_ia].badgeClass
                    }`}
                  >
                    Estado IA: {CONFIG_ESTADO_IA[expedienteActivo.estado_ia].etiqueta}
                  </span>
                  <span className="text-[11px] text-[#9CA3AF]">
                    Trámite:{' '}
                    <strong className="text-[#F3F4F6]">
                      {STATUS_CONFIGS[expedienteActivo.estado_actual]?.nombre ||
                        expedienteActivo.estado_actual}
                    </strong>
                  </span>
                </div>
                <p className="text-xs text-[#9CA3AF]">
                  Contexto desidentificado en memoria. Solo se analizan localmente las 4 categorías relevantes (Historia Clínica, Resultados de Laboratorio, Fórmula Médica y Politerapia/Monoterapia).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onAnalizarDocumentosExpediente && (
                  <button
                    id="ai-lab-reanalyze-expedient-btn"
                    type="button"
                    disabled={analizandoDocumentos}
                    onClick={() => void onAnalizarDocumentosExpediente()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B1120] hover:bg-[#1F2937] disabled:opacity-50 border border-[#22D3EE]/40 text-xs font-semibold text-[#22D3EE] transition"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${analizandoDocumentos ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    {analizandoDocumentos ? 'Analizando PDFs…' : 'Analizar documentos'}
                  </button>
                )}
                {expedienteActivo.es_demo_ficticio && onSalirDemoFicticio && (
                  <button
                    type="button"
                    onClick={onSalirDemoFicticio}
                    className="px-3 py-2 rounded-lg border border-[#1F2937] text-xs text-[#9CA3AF] hover:text-white transition"
                  >
                    Salir de demo
                  </button>
                )}
              </div>
            </div>

            {/* Lista de documentos relevantes (sin PII ni URLs) */}
            <div className="space-y-2">
              <span className="block text-[11px] font-semibold text-[#D1D5DB]">
                Soportes relevantes en el expediente ({expedienteActivo.documentos_relevantes.length})
              </span>
              {expedienteActivo.documentos_relevantes.length === 0 ? (
                <div className="bg-[#0B1120] border border-[#1F2937] rounded-lg p-3 text-xs text-amber-300">
                  Este expediente no tiene PDFs en Historia Clínica, Laboratorio, Fórmula Médica ni Politerapia/Monoterapia. Adjunte soportes en Bandeja o complete manualmente las 26 variables con evidencia clínica verificada.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {expedienteActivo.documentos_relevantes.map((doc) => (
                    <div
                      key={`${doc.categoria}-${doc.id_documento}`}
                      className="bg-[#0B1120] border border-[#1F2937] rounded-lg p-2.5 text-xs space-y-1"
                    >
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-[#22D3EE]">
                        {ETIQUETAS_CATEGORIA_IA[doc.categoria]}
                      </span>
                      <span
                        className="block font-mono text-[11px] text-[#F3F4F6] truncate"
                        title={doc.nombre_archivo}
                      >
                        {doc.nombre_archivo}
                      </span>
                      <span className="block text-[10px] text-[#9CA3AF] font-mono">
                        {doc.fecha_carga} · {doc.tamano}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Avisos de estado de extracción / OCR / conflictos / invalidación */}
            {expedienteActivo.invalidado_por_documentos && (
              <div className="bg-amber-950/35 border border-amber-500/40 rounded-lg px-4 py-3 text-xs text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Los documentos relevantes cambiaron desde la última evaluación guardada; se invalidó el puntaje y la confirmación anterior. Revise las 26 variables y confirme nuevamente antes de puntuar.
                </span>
              </div>
            )}

            {extraccionActiva && extraccionActiva.documentosSinTexto.length > 0 && (
              <div
                role="alert"
                className="bg-rose-950/35 border border-rose-500/40 rounded-lg px-4 py-3 text-xs text-rose-200 flex items-start gap-2"
              >
                <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-bold">Se requiere OCR en documento(s) sin texto seleccionable:</p>
                  <p className="font-mono text-[11px]">
                    {extraccionActiva.documentosSinTexto.join(', ')}
                  </p>
                </div>
              </div>
            )}

            {extraccionActiva && extraccionActiva.documentosConError.length > 0 && (
              <div
                role="alert"
                className="bg-red-950/35 border border-red-500/40 rounded-lg px-4 py-3 text-xs text-red-200 space-y-1"
              >
                <p className="font-bold">Error de lectura en documento(s) PDF:</p>
                {extraccionActiva.documentosConError.map((errDoc, i) => (
                  <p key={i} className="font-mono text-[11px]">
                    {errDoc.nombre_archivo}: {errDoc.error}
                  </p>
                ))}
              </div>
            )}

            {Object.keys(conflictosActivos).length > 0 && (
              <div
                role="alert"
                className="bg-red-950/35 border border-red-500/40 rounded-lg px-4 py-3 text-xs text-red-200"
              >
                <strong>Conflictos detectados entre documentos o páginas ({Object.keys(conflictosActivos).length}):</strong>{' '}
                revise cada campo marcado en rojo abajo y seleccione o ingrese el valor verificado para resolver el conflicto antes de puntuar.
              </div>
            )}

            {Object.keys(candidatosActivos).length > 0 && (
              <div className="bg-amber-950/30 border border-amber-500/35 rounded-lg px-4 py-2.5 text-xs text-amber-200 space-y-1">
                <div>
                  <strong>Candidatos extraídos para revisión farmacéutica ({Object.keys(candidatosActivos).length}):</strong>{' '}
                  se extrajeron desde narrativa clínica, tablas PDF, etiquetas directas o derivación verificable usando codificaciones y unidades documentadas en{' '}
                  <code className="font-mono text-amber-100">{DATA_DICTIONARY_MENDELEY_REF}</code>.
                </div>
                <p className="text-[11px] text-amber-200/85">
                  Cada candidato conserva documento, página, fragmento fuente y conversiones aplicadas. La referencia del diccionario documenta codificaciones de origen y no sustituye la verificación humana del Químico Farmacéutico ni constituye validación clínica.
                </p>
              </div>
            )}

            {expedienteActivo.ultimo_evento_ia?.resumen_motivo && (
              <div className="bg-[#0B1120] border border-[#1F2937] rounded-lg px-4 py-2.5 text-xs text-[#D1D5DB]">
                <strong className="text-[#22D3EE]">Detalle de última lectura/evaluación:</strong>{' '}
                <span>{expedienteActivo.ultimo_evento_ia.resumen_motivo}</span>
              </div>
            )}

            {nombresFaltantesFormulario.length > 0 && (
              <div
                id="ai-lab-missing-vars-banner"
                className="bg-orange-950/30 border border-orange-500/35 rounded-lg px-4 py-2.5 text-xs text-orange-200 space-y-1"
              >
                <p>
                  <strong>
                    Parámetros faltantes sin dato ({nombresFaltantesFormulario.length}/26):
                  </strong>{' '}
                  no se sustituyen automáticamente por 0, «no» ni medianas.
                </p>
                <p className="text-[11px] text-orange-100/90 break-words">
                  {nombresFaltantesFormulario
                    .map((n) => obtenerDescripcionParametroEs(n).etiquetaEs)
                    .join(' · ')}
                </p>
              </div>
            )}
          </section>
        )}

        {/* Subtítulo explícito de separación histórica */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9CA3AF]">
          <span className="font-semibold text-[#D1D5DB]">
            Resultados históricos del experimento académico (cohorte retrospectiva)
          </span>
          <span className="font-mono tabular-nums">
            Métricas históricas independientes de la comprobación numérica local
          </span>
        </div>

        {/* Tarjetas KPI principales */}
        <section aria-label="Indicadores principales del experimento">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* KPI 1: Cohorte analizada */}
            <div className="bg-[#131B2E] border border-[#1F2937] rounded-xl p-5 space-y-2">
              <p className="text-xs font-medium text-[#9CA3AF]">Cohorte analizada (datos base)</p>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold font-mono tabular-nums text-[#F3F4F6]">
                  {EXPERIMENTO_RCHOP.cohorte.totalPacientes}
                </span>
                <span className="text-xs text-[#9CA3AF]">pacientes</span>
              </div>
              <p className="text-xs font-mono tabular-nums text-[#22D3EE]">
                {EXPERIMENTO_RCHOP.cohorte.positivosCsv} positivos ·{' '}
                {EXPERIMENTO_RCHOP.cohorte.negativosCsv} negativos
              </p>
            </div>

            {/* KPI 2: Conjunto de prueba */}
            <div className="bg-[#131B2E] border border-[#1F2937] rounded-xl p-5 space-y-2">
              <p className="text-xs font-medium text-[#9CA3AF]">Conjunto de prueba</p>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold font-mono tabular-nums text-[#F3F4F6]">
                  {EXPERIMENTO_RCHOP.prueba.totalPacientes}
                </span>
                <span className="text-xs text-[#9CA3AF]">pacientes</span>
              </div>
              <p className="text-xs font-mono tabular-nums text-[#9CA3AF]">
                Incluidos <strong className="text-[#F3F4F6]">{EXPERIMENTO_RCHOP.prueba.positivos} positivos</strong> ·{' '}
                {EXPERIMENTO_RCHOP.prueba.negativos} negativos
              </p>
            </div>

            {/* KPI 3: Sensibilidad y Precisión */}
            <div className="bg-[#131B2E] border border-[#1F2937] rounded-xl p-5 space-y-2">
              <p className="text-xs font-medium text-[#9CA3AF]">Sensibilidad y Precisión</p>
              <div className="flex items-baseline gap-3">
                <span className="text-3xl font-bold font-mono tabular-nums text-[#22D3EE]">
                  33,33 %
                </span>
              </div>
              <p className="text-xs font-mono tabular-nums text-[#9CA3AF]">
                Sensibilidad: 33,33 % · Precisión: 33,33 %
              </p>
            </div>

            {/* KPI 4: Precisión promedio (AP) */}
            <div className="bg-[#131B2E] border border-[#1F2937] rounded-xl p-5 space-y-2">
              <p className="text-xs font-medium text-[#9CA3AF]">Precisión promedio (AP)</p>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold font-mono tabular-nums text-[#3B82F6]">
                  35,26 %
                </span>
              </div>
              <p className="text-xs font-mono tabular-nums text-[#9CA3AF]">
                2 detectados · 4 omitidos · 4 falsas alertas
              </p>
            </div>
          </div>
        </section>

        {/* Tarjeta destacada: Discrepancia entre CSV y descripción publicada */}
        <section
          aria-label="Aclaración sobre discrepancia en datos positivos"
          className="bg-[#131B2E] border border-amber-500/35 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-400 shrink-0">
                <FileWarning className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-[#F3F4F6]">
                  Discrepancia documentada en la cantidad de casos positivos
                </h3>
                <p className="text-sm text-[#D1D5DB] leading-relaxed">
                  El archivo de datos analizado contiene{' '}
                  <strong className="font-mono tabular-nums text-amber-300">29 positivos</strong>{' '}
                  sobre 714 pacientes analizados (prevalencia real de{' '}
                  <span className="font-mono tabular-nums">4,06 %</span>), mientras que la
                  descripción publicada del conjunto de datos menciona{' '}
                  <strong className="font-mono tabular-nums text-amber-300">187 positivos</strong>.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:min-w-[270px] shrink-0">
              <div className="bg-[#0B1120] border border-[#1F2937] rounded-lg px-3.5 py-2.5">
                <span className="block text-[11px] text-[#9CA3AF]">Positivos en la tabla</span>
                <span className="text-xl font-bold font-mono tabular-nums text-[#22D3EE]">
                  29
                </span>
                <span className="block text-[11px] font-mono tabular-nums text-[#9CA3AF]">
                  de 714 filas
                </span>
              </div>
              <div className="bg-[#0B1120] border border-amber-500/30 rounded-lg px-3.5 py-2.5">
                <span className="block text-[11px] text-[#9CA3AF]">Descripción publicada</span>
                <span className="text-xl font-bold font-mono tabular-nums text-amber-300">
                  187
                </span>
                <span className="block text-[11px] font-mono tabular-nums text-amber-400/80">
                  diferencia de 158
                </span>
              </div>
            </div>
          </div>

          <div className="border-t border-[#1F2937] pt-3 flex items-start gap-2 text-xs text-[#9CA3AF]">
            <Info className="w-4 h-4 text-[#3B82F6] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Todas las métricas mostradas en este módulo (prueba de 143 pacientes con 6 positivos,
              sensibilidad 33,33 %, precisión 33,33 % y AP 35,26 %) provienen exclusivamente de la
              tabla de datos real con 29 casos positivos.
            </span>
          </div>
        </section>

        {/* Bloque principal de 2 columnas: Matriz de confusión 2x2 y Barras visuales */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Columna izquierda: Matriz de confusión 2x2 */}
          <section className="lg:col-span-7 bg-[#131B2E] border border-[#1F2937] rounded-xl p-5 sm:p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-[#F3F4F6]">
                  Matriz de confusión 2×2 en prueba
                </h3>
                <span className="text-xs font-mono tabular-nums text-[#9CA3AF]">
                  n = 143 pacientes (6 positivos reales)
                </span>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                Red neuronal: 2 positivos detectados, 4 omitidos y 4 falsas alertas. Seleccione un
                cuadrante para revisar su significado.
              </p>
            </div>

            {/* Cuadrícula 2x2 con encabezados de fila y columna */}
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr_1fr] gap-2 items-center text-xs text-[#9CA3AF]">
                <div className="hidden sm:block" />
                <div className="text-center font-semibold text-[#D1D5DB] py-1 bg-[#0B1120] border border-[#1F2937] rounded-lg">
                  Predicho: Positivo (6)
                </div>
                <div className="text-center font-semibold text-[#D1D5DB] py-1 bg-[#0B1120] border border-[#1F2937] rounded-lg">
                  Predicho: Negativo (137)
                </div>
              </div>

              {/* Fila 1: Positivos reales */}
              <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr_1fr] gap-2 items-stretch">
                <div className="flex sm:flex-col justify-between sm:justify-center px-3 py-2 bg-[#0B1120] border border-[#1F2937] rounded-lg text-xs">
                  <span className="font-semibold text-[#D1D5DB]">Real: Positivo</span>
                  <span className="font-mono tabular-nums text-[#9CA3AF]">6 casos</span>
                </div>

                {/* VP: 2 */}
                <button
                  type="button"
                  onClick={() => setCuadranteActivo('vp')}
                  aria-pressed={cuadranteActivo === 'vp'}
                  className={`text-left p-4 rounded-xl border transition ${
                    cuadranteActivo === 'vp'
                      ? 'bg-emerald-500/15 border-emerald-400 ring-1 ring-emerald-400/50'
                      : 'bg-[#0B1120] border-emerald-500/25 hover:border-emerald-400/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-emerald-300">
                      Positivos detectados (VP)
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  </div>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#F3F4F6] mt-2">
                    2
                  </p>
                  <p className="text-xs font-mono tabular-nums text-emerald-300/90 mt-1">
                    33,33 % de los positivos reales
                  </p>
                </button>

                {/* FN: 4 */}
                <button
                  type="button"
                  onClick={() => setCuadranteActivo('fn')}
                  aria-pressed={cuadranteActivo === 'fn'}
                  className={`text-left p-4 rounded-xl border transition ${
                    cuadranteActivo === 'fn'
                      ? 'bg-red-500/15 border-red-400 ring-1 ring-red-400/50'
                      : 'bg-[#0B1120] border-red-500/25 hover:border-red-400/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-red-300">
                      Positivos omitidos (FN)
                    </span>
                    <XCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
                  </div>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#F3F4F6] mt-2">
                    4
                  </p>
                  <p className="text-xs font-mono tabular-nums text-red-300/90 mt-1">
                    66,67 % de los positivos reales
                  </p>
                </button>
              </div>

              {/* Fila 2: Negativos reales */}
              <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr_1fr] gap-2 items-stretch">
                <div className="flex sm:flex-col justify-between sm:justify-center px-3 py-2 bg-[#0B1120] border border-[#1F2937] rounded-lg text-xs">
                  <span className="font-semibold text-[#D1D5DB]">Real: Negativo</span>
                  <span className="font-mono tabular-nums text-[#9CA3AF]">137 casos</span>
                </div>

                {/* FP: 4 */}
                <button
                  type="button"
                  onClick={() => setCuadranteActivo('fp')}
                  aria-pressed={cuadranteActivo === 'fp'}
                  className={`text-left p-4 rounded-xl border transition ${
                    cuadranteActivo === 'fp'
                      ? 'bg-amber-500/15 border-amber-400 ring-1 ring-amber-400/50'
                      : 'bg-[#0B1120] border-amber-500/25 hover:border-amber-400/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-300">
                      Falsas alertas (FP)
                    </span>
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                  </div>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#F3F4F6] mt-2">
                    4
                  </p>
                  <p className="text-xs font-mono tabular-nums text-amber-300/90 mt-1">
                    2,92 % de los negativos reales
                  </p>
                </button>

                {/* VN: 133 */}
                <button
                  type="button"
                  onClick={() => setCuadranteActivo('vn')}
                  aria-pressed={cuadranteActivo === 'vn'}
                  className={`text-left p-4 rounded-xl border transition ${
                    cuadranteActivo === 'vn'
                      ? 'bg-[#1F2937] border-[#3B82F6] ring-1 ring-[#3B82F6]/50'
                      : 'bg-[#0B1120] border-[#1F2937] hover:border-[#374151]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#D1D5DB]">
                      Negativos correctos (VN)
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-[#9CA3AF] shrink-0" aria-hidden="true" />
                  </div>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#F3F4F6] mt-2">
                    133
                  </p>
                  <p className="text-xs font-mono tabular-nums text-[#9CA3AF] mt-1">
                    97,08 % de los negativos reales
                  </p>
                </button>
              </div>
            </div>

            {/* Inspector de celda seleccionada */}
            <div className="bg-[#0B1120] border border-[#1F2937] rounded-lg p-4 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#F3F4F6]">
                  {detalleActivo.titulo} — {detalleActivo.etiquetaCorto}
                </span>
                <span className="text-xs font-mono tabular-nums text-[#22D3EE]">
                  {detalleActivo.conteo} pacientes ({detalleActivo.proporcionTexto})
                </span>
              </div>
              <p className="text-xs text-[#9CA3AF] leading-relaxed">{detalleActivo.explicacion}</p>
            </div>
          </section>

          {/* Columna derecha: Barras visuales de desempeño y distribución */}
          <section className="lg:col-span-5 bg-[#131B2E] border border-[#1F2937] rounded-xl p-5 sm:p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#F3F4F6]">
                  Métricas de evaluación (escala 0–100 %)
                </h3>
                <p className="text-xs text-[#9CA3AF]">
                  Comparativa proporcional sobre el conjunto de prueba de 143 pacientes.
                </p>
              </div>

              <div className="space-y-4">
                {EXPERIMENTO_RCHOP.metricas.map((m) => (
                  <div key={m.id} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F3F4F6]">{m.nombre}</span>
                      <span className="text-sm font-bold font-mono tabular-nums text-[#22D3EE]">
                        {m.valorTexto}
                      </span>
                    </div>
                    <div
                      className="h-3 w-full bg-[#0B1120] border border-[#1F2937] rounded-full overflow-hidden"
                      role="progressbar"
                      aria-label={m.nombre}
                      aria-valuenow={m.valorNumerico}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className={`h-full rounded-full ${
                          m.id === 'ap' ? 'bg-[#3B82F6]' : 'bg-[#22D3EE]'
                        }`}
                        style={{ width: `${m.valorNumerico}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                      <span>{m.descripcion}</span>
                      <span className="font-mono tabular-nums text-[#6B7280]">{m.formula}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Desglose visual de casos positivos y partición */}
            <div className="border-t border-[#1F2937] pt-5 space-y-4">
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-[#F3F4F6]">
                  Desglose de alertas y partición de datos
                </h4>
                <p className="text-xs text-[#9CA3AF]">
                  Distribución proporcional en la muestra de prueba y la cohorte total.
                </p>
              </div>

              {/* Barra apilada: 6 positivos reales en prueba (2 detectados vs 4 omitidos) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#D1D5DB]">Casos positivos en prueba (6)</span>
                  <span className="font-mono tabular-nums text-[#9CA3AF]">
                    2 detectados · 4 omitidos
                  </span>
                </div>
                <div className="h-3.5 w-full bg-[#0B1120] border border-[#1F2937] rounded-full overflow-hidden flex">
                  <div
                    className="h-full bg-emerald-500"
                    style={{ width: '33.33%' }}
                    title="2 positivos detectados (33,33 %)"
                  />
                  <div
                    className="h-full bg-red-500"
                    style={{ width: '66.67%' }}
                    title="4 positivos omitidos (66,67 %)"
                  />
                </div>
              </div>

              {/* Barra apilada: 6 alertas emitidas por la red neuronal (2 aciertos vs 4 falsas alertas) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#D1D5DB]">Alertas emitidas por la red (6)</span>
                  <span className="font-mono tabular-nums text-[#9CA3AF]">
                    2 aciertos · 4 falsas alertas
                  </span>
                </div>
                <div className="h-3.5 w-full bg-[#0B1120] border border-[#1F2937] rounded-full overflow-hidden flex">
                  <div
                    className="h-full bg-emerald-500"
                    style={{ width: '33.33%' }}
                    title="2 positivos detectados (33,33 %)"
                  />
                  <div
                    className="h-full bg-amber-500"
                    style={{ width: '66.67%' }}
                    title="4 falsas alertas (66,67 %)"
                  />
                </div>
              </div>

              {/* Barra de partición total de 714 pacientes */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#D1D5DB]">Partición de la cohorte (714)</span>
                  <span className="font-mono tabular-nums text-[#9CA3AF]">
                    571 entrenamiento (23+) · 143 prueba (6+)
                  </span>
                </div>
                <div className="h-3.5 w-full bg-[#0B1120] border border-[#1F2937] rounded-full overflow-hidden flex">
                  <div
                    className="h-full bg-[#3B82F6]/65"
                    style={{ width: '79.97%' }}
                    title="571 pacientes en entrenamiento (23 positivos)"
                  />
                  <div
                    className="h-full bg-[#22D3EE]"
                    style={{ width: '20.03%' }}
                    title="143 pacientes en prueba (6 positivos)"
                  />
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Sección del motor local: verificación técnica y formulario experimental para casos ficticios */}
        <section
          aria-label="Motor experimental local y verificación del paquete"
          className="bg-[#131B2E] border border-[#1F2937] rounded-xl p-5 sm:p-6 space-y-6"
        >
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-[#1F2937] pb-5">
            <div className="space-y-1.5 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
                <span className="text-[#22D3EE] font-semibold">Motor local en navegador</span>
                <span aria-hidden="true">·</span>
                <span>Objetivo exclusivo: neutropenia ciclo 4 de R-CHOP</span>
                <span aria-hidden="true">·</span>
                <span>Sin datos de pacientes ni Supabase</span>
              </div>
              <h3 className="text-lg sm:text-xl font-bold text-[#F3F4F6]">
                Verificación del paquete y cálculo experimental para casos ficticios
              </h3>
              <p className="text-xs sm:text-sm text-[#9CA3AF] leading-relaxed">
                Antes de habilitar el formulario, se ejecuta{' '}
                <code className="font-mono text-[#D1D5DB]">verificarPaquete</code> sobre{' '}
                <code className="font-mono text-[#D1D5DB]">/modelo_web_neutropenia.json</code>{' '}
                con 101 vectores sintéticos de referencia. La verificación técnica no es validación
                clínica.
              </p>
            </div>

            <button
              id="ai-lab-reverify-btn"
              type="button"
              onClick={() => void cargarYVerificarPaquete()}
              disabled={estadoPaquete === 'verificando'}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B1120] hover:bg-[#1F2937] disabled:opacity-50 border border-[#1F2937] text-xs font-semibold text-[#F3F4F6] transition whitespace-nowrap shrink-0 self-start"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#22D3EE] ${
                  estadoPaquete === 'verificando' ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              Reverificar paquete
            </button>
          </div>

          {/* Panel de estado de verificarPaquete */}
          {estadoPaquete === 'verificando' && (
            <div
              role="status"
              className="bg-[#0B1120] border border-[#1F2937] rounded-xl p-4 flex items-center gap-3 text-sm text-[#D1D5DB]"
            >
              <Loader2 className="w-5 h-5 text-[#22D3EE] animate-spin shrink-0" aria-hidden="true" />
              <span>
                Cargando paquete local y ejecutando las 101 pruebas de conversión numérica...
              </span>
            </div>
          )}

          {estadoPaquete === 'error' && (
            <div
              id="ai-lab-verification-error"
              role="alert"
              className="bg-red-950/35 border border-red-500/40 rounded-xl p-4 sm:p-5 space-y-2"
            >
              <div className="flex items-center gap-2.5 text-red-300 font-bold text-sm">
                <ShieldAlert className="w-5 h-5 text-red-400 shrink-0" aria-hidden="true" />
                <span>
                  Verificación fallida: el formulario permanece bloqueado hasta superar las 101
                  pruebas.
                </span>
              </div>
              <p className="text-xs font-mono text-red-200 break-words">
                {errorVerificacion ?? 'Error desconocido en verificarPaquete.'}
              </p>
            </div>
          )}

          {formularioHabilitado && resultadoVerificacion && paqueteModelo && (
            <div
              id="ai-lab-verification-ok"
              role="status"
              className="bg-[#0B1120] border border-emerald-500/35 rounded-xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck
                    className="w-5 h-5 text-emerald-400 shrink-0"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-bold text-emerald-300">
                      Verificación técnica superada:{' '}
                      <span className="font-mono tabular-nums">
                        {resultadoVerificacion.casos} / 101
                      </span>{' '}
                      pruebas aprobadas
                    </p>
                    <p className="text-xs text-[#9CA3AF]">
                      La verificación técnica no es validación clínica; solo comprueba la conversión
                      matemática del modelo con entradas sintéticas.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:flex items-center gap-3 text-xs font-mono tabular-nums text-[#9CA3AF] shrink-0">
                  <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg px-3 py-1.5">
                    <span className="block text-[10px] text-[#6B7280]">Error máximo</span>
                    <span className="text-[#22D3EE]">
                      {resultadoVerificacion.errorMaximo.toExponential(3)}
                    </span>
                  </div>
                  <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg px-3 py-1.5">
                    <span className="block text-[10px] text-[#6B7280]">Dimensión vector</span>
                    <span className="text-[#F3F4F6]">{paqueteModelo.input_dimension}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Bloque visible al principio del módulo del motor: Demostración desde PDF ficticio (oculto cuando se revisa un expediente real) */}
          {!expedienteActivo && (
          <div
            id="ai-lab-pdf-demo-section"
            aria-label="Demostración desde PDF ficticio"
            className="bg-[#0B1120] border border-[#22D3EE]/30 rounded-xl p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-[#1F2937] pb-4">
              <div className="space-y-1 max-w-3xl">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
                  <span className="inline-flex items-center gap-1.5 text-[#22D3EE] font-semibold">
                    <FileText className="w-4 h-4" aria-hidden="true" />
                    Demostración desde PDF ficticio
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Extracción local de texto en el navegador</span>
                  <span aria-hidden="true">·</span>
                  <span>Sin envío de archivos ni guardado en base de datos</span>
                </div>
                <h4 className="text-base font-bold text-[#F3F4F6]">
                  Demostración desde PDF ficticio
                </h4>
                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  Flujo local: descargue el PDF ficticio de demostración (caso sintético sin
                  significado clínico) y vuelva a seleccionarlo para extraer texto real de todas sus
                  páginas, revisar los 26 parámetros y trasladarlos al formulario antes de calcular.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  id="ai-lab-download-demo-pdf-btn"
                  type="button"
                  onClick={manejarDescargarPdfDemo}
                  disabled={!formularioHabilitado}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#131B2E] hover:bg-[#1F2937] disabled:opacity-40 disabled:cursor-not-allowed border border-[#22D3EE]/35 text-xs font-semibold text-[#22D3EE] transition whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Descargar PDF ficticio de demostración
                </button>

                <label
                  htmlFor="ai-lab-pdf-file-input"
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition whitespace-nowrap ${
                    formularioHabilitado && !leyendoPdf
                      ? 'bg-[#22D3EE] hover:bg-[#06B6D4] border-[#22D3EE] text-[#0B1120] cursor-pointer'
                      : 'bg-[#131B2E] border-[#1F2937] text-[#6B7280] opacity-50 cursor-not-allowed'
                  }`}
                >
                  <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                  {leyendoPdf ? 'Extrayendo texto...' : 'Seleccionar PDF ficticio'}
                </label>
                <input
                  id="ai-lab-pdf-file-input"
                  type="file"
                  accept="application/pdf"
                  disabled={!formularioHabilitado || leyendoPdf}
                  onChange={manejarSeleccionArchivoPdf}
                  className="sr-only"
                />
              </div>
            </div>

            {/* Pasos y estado del flujo PDF -> 26 parámetros -> revisión -> cálculo */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg px-3 py-2 space-y-0.5">
                <span className="block text-[11px] text-[#9CA3AF]">1. Lectura local del PDF</span>
                <span className="block font-semibold text-[#F3F4F6] truncate">
                  {leyendoPdf
                    ? 'Leyendo páginas...'
                    : nombreArchivoPdf
                      ? `${nombreArchivoPdf} (${extraccionPdf?.totalPaginas ?? 0} pág.)`
                      : 'Esperando archivo PDF'}
                </span>
              </div>
              <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg px-3 py-2 space-y-0.5">
                <span className="block text-[11px] text-[#9CA3AF]">2. Extracción (26 parámetros)</span>
                <span className="block font-semibold font-mono tabular-nums text-[#22D3EE]">
                  {extraccionPdf
                    ? extraccionPdf.textoDetectado
                      ? `${extraccionPdf.noNulasCount}/26 con valor · ${extraccionPdf.candidatosCount} para revisar · ${extraccionPdf.faltantesCount} faltantes`
                      : 'Sin texto (requiere reconocimiento óptico OCR)'
                    : 'Pendiente'}
                </span>
              </div>
              <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg px-3 py-2 space-y-0.5">
                <span className="block text-[11px] text-[#9CA3AF]">3. Revisión obligatoria</span>
                <span
                  className={`block font-semibold ${
                    pdfRevisadoConfirmado
                      ? 'text-emerald-300'
                      : extraccionPdf?.puedeRevisarYUsar
                        ? 'text-amber-300'
                        : 'text-[#9CA3AF]'
                  }`}
                >
                  {pdfRevisadoConfirmado
                    ? 'Revisado y cargado al formulario'
                    : extraccionPdf?.puedeRevisarYUsar
                      ? 'Pendiente de revisión'
                      : 'Sin datos listos'}
                </span>
              </div>
              <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg px-3 py-2 space-y-0.5">
                <span className="block text-[11px] text-[#9CA3AF]">4. Cálculo local</span>
                <span className="block font-semibold text-[#F3F4F6]">
                  {resultadoExperimental && origenFormulario.tipo === 'pdf'
                    ? 'Puntaje calculado manualmente'
                    : 'Requiere pulsar Calcular'}
                </span>
              </div>
            </div>

            {/* Error de PDF escaneado / sin texto o fallo de lectura */}
            {errorLecturaPdf && (
              <div
                id="ai-lab-pdf-error"
                role="alert"
                className="bg-red-950/35 border border-red-500/40 rounded-lg px-4 py-3 text-xs text-red-200 flex items-start gap-2.5"
              >
                <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-bold text-red-300">{errorLecturaPdf}</p>
                  <p className="text-red-200/80">
                    No se trasladaron datos al formulario ni se ejecutó cálculo alguno.
                  </p>
                </div>
              </div>
            )}

            {/* Avisos de validación, conflictos o faltantes y tabla de 26 parámetros */}
            {extraccionPdf && extraccionPdf.textoDetectado && (
              <div className="space-y-3">
                {(extraccionPdf.conflictosCount > 0 || extraccionPdf.invalidasCount > 0) && (
                  <div
                    id="ai-lab-pdf-validation-alert"
                    role="alert"
                    className="bg-red-950/35 border border-red-500/40 rounded-lg px-4 py-3 text-xs text-red-200 space-y-1"
                  >
                    <p className="font-bold text-red-300">
                      Se detectaron{' '}
                      <span className="font-mono tabular-nums">
                        {extraccionPdf.conflictosCount}
                      </span>{' '}
                      conflictos y{' '}
                      <span className="font-mono tabular-nums">
                        {extraccionPdf.invalidasCount}
                      </span>{' '}
                      valores con tipo o categoría inválida.
                    </p>
                    <p>
                      Corrija el documento PDF antes de continuar: no se permite usar datos con conflictos o
                      categorías fuera del catálogo del modelo.
                    </p>
                  </div>
                )}

                {extraccionPdf.noNulasCount === 0 &&
                  extraccionPdf.conflictosCount === 0 &&
                  extraccionPdf.invalidasCount === 0 && (
                    <div
                      role="alert"
                      className="bg-amber-950/30 border border-amber-500/40 rounded-lg px-4 py-3 text-xs text-amber-200"
                    >
                      No se encontró ningún parámetro con valor en el PDF (los 26 parámetros
                      permanecen vacíos sin dato).
                    </div>
                  )}

                {extraccionPdf.faltantesCount > 0 && (
                  <div
                    id="ai-lab-pdf-missing-notice"
                    role="status"
                    className="bg-[#1A1610] border border-amber-500/35 rounded-lg px-4 py-2.5 flex items-start gap-2 text-xs text-amber-200"
                  >
                    <AlertTriangle
                      className="w-4 h-4 text-amber-400 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>Advertencia de parámetros faltantes:</strong>{' '}
                      <span className="font-mono tabular-nums">
                        {extraccionPdf.faltantesCount}
                      </span>{' '}
                      de 26 parámetros no aparecen en el PDF y se conservarán vacíos (sin sustituir por 0).
                    </span>
                  </div>
                )}

                {/* Tabla de los 26 parámetros extraídos */}
                <div className="border border-[#1F2937] rounded-lg overflow-hidden">
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-[#131B2E] border-b border-[#1F2937] text-[#9CA3AF]">
                        <tr>
                          <th className="py-2 px-3 font-semibold">Parámetro del modelo (26)</th>
                          <th className="py-2 px-3 font-semibold">Valor extraído</th>
                          <th className="py-2 px-3 font-semibold whitespace-nowrap">Página</th>
                          <th className="py-2 px-3 font-semibold">Fragmento fuente</th>
                          <th className="py-2 px-3 font-semibold whitespace-nowrap">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1F2937] bg-[#0B1120]">
                        {extraccionPdf.filas.map((fila) => {
                          const descFila = obtenerDescripcionParametroEs(fila.nombre);
                          return (
                            <tr key={fila.nombre} className="align-top">
                              <td className="py-2 px-3 text-[#F3F4F6]">
                                <div className="font-semibold">
                                  {fila.orden + 1}. {descFila.etiquetaEs}
                                </div>
                                <div className="text-[10px] text-[#9CA3AF]">{descFila.unidadEs}</div>
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums">
                                {fila.valor === null ? (
                                  <span className="text-[#6B7280]">Sin dato (vacío)</span>
                                ) : (
                                  <span className="text-[#22D3EE]">
                                    {traducirValorParametroEs(fila.nombre, fila.valor)}{' '}
                                    <span className="text-[10px] text-[#9CA3AF]">
                                      ({typeof fila.valor === 'number' ? 'número' : 'texto'})
                                    </span>
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-[#9CA3AF] whitespace-nowrap">
                                {fila.pagina !== null ? `Pág. ${fila.pagina}` : '—'}
                              </td>
                              <td className="py-2 px-3 text-[11px] text-[#9CA3AF] max-w-xs break-words">
                                {fila.fragmentoFuente ?? '—'}
                                {fila.notaConversion && (
                                  <div className="text-cyan-300 mt-0.5">{fila.notaConversion}</div>
                                )}
                                {fila.codigoDiccionario && (
                                  <div className="text-[#9CA3AF] mt-0.5">{fila.codigoDiccionario}</div>
                                )}
                                {fila.motivoFaltante && (
                                  <div className="text-amber-300 mt-0.5">{fila.motivoFaltante}</div>
                                )}
                                {fila.detalleError && (
                                  <div className="text-red-300 mt-0.5">{fila.detalleError}</div>
                                )}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                {fila.estado === 'extraido' && (
                                  <span className="text-emerald-300 font-semibold">Extraído</span>
                                )}
                                {fila.estado === 'candidato_revisar' && (
                                  <span className="text-amber-300 font-semibold">
                                    Candidato (revisar)
                                  </span>
                                )}
                                {fila.estado === 'faltante' && (
                                  <span className="text-amber-300 font-semibold">
                                    Faltante (vacío)
                                  </span>
                                )}
                                {fila.estado === 'conflicto' && (
                                  <span className="text-red-300 font-semibold">Conflicto</span>
                                )}
                                {fila.estado === 'invalido' && (
                                  <span className="text-red-300 font-semibold">Inválido</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Acción obligatoria de revisión manual antes de pasar al formulario */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-[#9CA3AF]">
                    La carga del PDF no ejecuta el cálculo automáticamente. Revise la tabla y traslade los
                    valores al formulario para editarlos o calcular.
                  </p>
                  <button
                    id="ai-lab-apply-pdf-btn"
                    type="button"
                    onClick={manejarRevisarYUsarPdf}
                    disabled={!formularioHabilitado || !extraccionPdf.puedeRevisarYUsar}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#131B2E] hover:bg-[#1F2937] disabled:opacity-40 disabled:cursor-not-allowed border border-[#22D3EE]/50 text-xs font-bold text-[#22D3EE] transition whitespace-nowrap shrink-0"
                  >
                    <FileCheck2 className="w-4 h-4" aria-hidden="true" />
                    Revisar y usar datos del PDF
                  </button>
                </div>
              </div>
            )}
          </div>
          )}

          {/* Formulario de 26 parámetros (revisión QF de expediente o casos ficticios) */}
          <form
            onSubmit={(e) => {
              if (expedienteActivo) {
                e.preventDefault();
                void manejarConfirmarYGuardarExpediente();
              } else {
                manejarCalcularPuntaje(e);
              }
            }}
            className="space-y-5"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#0B1120] border border-[#1F2937] rounded-lg px-4 py-3 text-xs text-[#9CA3AF]">
              <span>
                {expedienteActivo ? (
                  <>
                    <strong className="text-[#D1D5DB]">
                      Revisión de expediente ({expedienteActivo.id_registro}):
                    </strong>{' '}
                    los 26 parámetros deben quedar completos (sin sustituir faltantes por 0 ni «no») y
                    validados junto con el alcance por Químico Farmacéutico o Administrador antes de calcular.
                  </>
                ) : (
                  <>
                    <strong className="text-[#D1D5DB]">Uso exclusivo con casos ficticios:</strong>{' '}
                    los 26 parámetros exactos del modelo. Los campos vacíos se envían sin dato
                    al motor local sin sustituirse por{' '}
                    <code className="font-mono text-[#D1D5DB]">0</code>.
                  </>
                )}
              </span>
              {!expedienteActivo && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    id="ai-lab-load-test-case-btn"
                    type="button"
                    onClick={cargarCasoPruebaTecnica}
                    disabled={!formularioHabilitado}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131B2E] hover:bg-[#1F2937] disabled:opacity-40 disabled:cursor-not-allowed border border-[#22D3EE]/35 text-xs font-semibold text-[#22D3EE] transition whitespace-nowrap"
                  >
                    <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                    Cargar caso de prueba técnica
                  </button>
                  <button
                    id="ai-lab-reset-btn"
                    type="button"
                    onClick={limpiarCamposANull}
                    disabled={!formularioHabilitado}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131B2E] hover:bg-[#1F2937] disabled:opacity-40 disabled:cursor-not-allowed border border-[#1F2937] text-xs font-semibold text-[#D1D5DB] transition whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Limpiar campos (vacío)
                  </button>
                </div>
              )}
            </div>

            {!expedienteActivo && casoPruebaTecnicaActivo && formularioHabilitado && (
              <div
                id="ai-lab-test-case-banner"
                role="status"
                className="bg-[#0B1120] border border-[#22D3EE]/35 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#D1D5DB]"
              >
                <div className="flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#22D3EE] shrink-0" aria-hidden="true" />
                  <span>
                    <strong className="text-[#22D3EE]">Ejemplo sintético cargado</strong>{' '}
                    (caso de referencia técnica n.º 1), sin significado clínico. Pulse «Calcular puntaje
                    experimental» para evaluarlo desde el formulario.
                  </span>
                </div>
              </div>
            )}

            {expedienteActivo && !puedeEvaluarQF && (
              <div
                role="status"
                className="bg-amber-950/30 border border-amber-500/35 rounded-lg px-4 py-3 text-xs text-amber-200 flex items-start gap-2"
              >
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Solo lectura ({currentUserRole}):</strong> puede revisar el estado de extracción documental, pero únicamente <strong>Químico Farmacéutico</strong> o <strong>Administrador</strong> pueden confirmar alcance, calcular y guardar evaluaciones IA.
                </span>
              </div>
            )}

            {!formularioHabilitado ? (
              <div className="bg-[#0B1120]/70 border border-[#1F2937] rounded-xl p-6 text-center text-xs text-[#9CA3AF]">
                El formulario de 26 parámetros permanece deshabilitado mientras no se aprueben las 101
                pruebas de verificación del paquete.
              </div>
            ) : (
              <fieldset
                disabled={!formularioHabilitado || (expedienteActivo !== null && !puedeEvaluarQF)}
                className="space-y-5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {camposFormulario.map((campo) => {
                    const inputId = `ai-lab-field-${campo.orden}`;
                    const proc = procedenciaCampos[campo.nombre];
                    const conflicto = conflictosActivos[campo.nombre];
                    const candidato = candidatosActivos[campo.nombre];
                    const vacio = campo.esCategorico
                      ? (indicesCategoricos[campo.nombre] ?? '') === ''
                      : (borradoresNumericos[campo.nombre] ?? '').trim() === '';

                    return (
                      <div
                        key={campo.nombre}
                        className={`bg-[#0B1120] border rounded-xl p-3.5 space-y-2 ${
                          conflicto
                            ? 'border-red-500/50'
                            : candidato
                              ? 'border-amber-500/45'
                              : expedienteActivo && vacio
                                ? 'border-orange-500/35'
                                : 'border-[#1F2937]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <label
                              htmlFor={inputId}
                              title={campo.ayudaEs}
                              className="block text-xs font-semibold text-[#F3F4F6] leading-snug"
                            >
                              {campo.orden + 1}. {campo.etiquetaEs}
                            </label>
                            <span className="block text-[10.5px] text-[#9CA3AF]">
                              {campo.unidadEs}
                            </span>
                          </div>
                          <span className="text-[10px] text-[#6B7280] shrink-0">
                            {campo.esCategorico ? `lista (${campo.tipoDato})` : campo.tipoDato}
                          </span>
                        </div>

                        {campo.esCategorico ? (
                          <select
                            id={inputId}
                            value={indicesCategoricos[campo.nombre] ?? ''}
                            onChange={(e) => {
                              const valor = e.target.value;
                              marcarCampoModificado(campo.nombre);
                              setIndicesCategoricos((prev) => ({
                                ...prev,
                                [campo.nombre]: valor,
                              }));
                            }}
                            className="w-full rounded-lg bg-[#131B2E] border border-[#1F2937] focus:border-[#22D3EE] focus:outline-none px-3 py-2 text-xs text-[#F3F4F6]"
                          >
                            <option value="">Sin dato (vacío)</option>
                            {campo.categorias.map((cat, idx) => (
                              <option key={`${campo.nombre}-${idx}`} value={String(idx)}>
                                {formatearValorJSON(cat, campo.nombre)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            id={inputId}
                            type="number"
                            step="any"
                            placeholder="Sin dato (vacío)"
                            value={borradoresNumericos[campo.nombre] ?? ''}
                            onChange={(e) => {
                              const valor = e.target.value;
                              marcarCampoModificado(campo.nombre);
                              setBorradoresNumericos((prev) => ({
                                ...prev,
                                [campo.nombre]: valor,
                              }));
                            }}
                            className="w-full rounded-lg bg-[#131B2E] border border-[#1F2937] focus:border-[#22D3EE] focus:outline-none px-3 py-2 text-xs text-[#F3F4F6] font-mono tabular-nums placeholder:text-[#6B7280]"
                          />
                        )}

                        {expedienteActivo && (
                          <div className="space-y-1 text-[10px]">
                            {conflicto ? (
                              <div className="space-y-1 bg-red-950/30 border border-red-500/35 rounded p-2 text-red-200">
                                <span className="block font-bold">
                                  Conflicto detectado ({conflicto.fuentes?.length ?? 0} fuentes):
                                </span>
                                {conflicto.fuentes?.map((ft, idxF) => (
                                  <div
                                    key={idxF}
                                    className="flex items-center justify-between gap-1.5 border-t border-red-500/20 pt-1"
                                  >
                                    <span
                                      className="font-mono truncate"
                                      title={`${ft.fragmento}${ft.notaConversion ? ` · ${ft.notaConversion}` : ''}`}
                                    >
                                      {ft.valor === null ? 'Sin dato' : traducirValorParametroEs(campo.nombre, ft.valor)} · {ft.nombre_archivo} (pág. {ft.pagina})
                                      {ft.unidadOriginal ? ` [${ft.unidadOriginal}]` : ''}
                                    </span>
                                    {puedeEvaluarQF && ft.valor !== null && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          aplicarValorConflicto(campo.nombre, ft.valor, ft)
                                        }
                                        className="px-1.5 py-0.5 rounded bg-red-500/25 hover:bg-red-500/40 text-white font-semibold shrink-0"
                                      >
                                        Usar
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            ) : candidato ? (
                              <div className="space-y-0.5 text-amber-200/95 leading-snug bg-amber-950/20 border border-amber-500/25 rounded p-1.5">
                                <p className="font-semibold text-amber-300">
                                  Candidato ({candidato.origenTipo === 'candidato_tabla'
                                    ? 'tabla PDF'
                                    : candidato.origenTipo === 'candidato_narrativo'
                                      ? 'narrativa'
                                      : candidato.origenTipo === 'candidato_derivado'
                                        ? 'derivado'
                                        : 'etiqueta'}
                                  ): {candidato.fuentes?.[0]?.nombre_archivo} · pág. {candidato.pagina}
                                </p>
                                {(candidato.unidadOriginal || candidato.unidadNormalizada) && (
                                  <p className="font-mono text-cyan-300">
                                    Unidad: {candidato.unidadOriginal ?? '—'} → {candidato.unidadNormalizada ?? '—'}
                                  </p>
                                )}
                                {candidato.notaConversion && (
                                  <p className="text-cyan-200/90">{candidato.notaConversion}</p>
                                )}
                                {candidato.codigoDiccionario && (
                                  <p className="text-[#D1D5DB]">{candidato.codigoDiccionario}</p>
                                )}
                                {candidato.evidenciaContexto && (
                                  <p className="text-amber-200/80">{candidato.evidenciaContexto}</p>
                                )}
                                {candidato.fragmentoFuente && (
                                  <p
                                    className="font-mono text-[9.5px] text-[#9CA3AF] truncate"
                                    title={candidato.fragmentoFuente}
                                  >
                                    Fragmento: «{candidato.fragmentoFuente}»
                                  </p>
                                )}
                              </div>
                            ) : proc ? (
                              <div className="space-y-0.5 text-[#9CA3AF]">
                                <p className="truncate" title={proc.nombre_archivo}>
                                  Fuente:{' '}
                                  {proc.categoria === 'manual'
                                    ? 'Edición manual (Químico Farmacéutico)'
                                    : proc.categoria === 'revision_previa'
                                      ? 'Revisión guardada'
                                      : ETIQUETAS_CATEGORIA_IA[proc.categoria]}{' '}
                                  · {proc.nombre_archivo}
                                  {proc.pagina ? ` (pág. ${proc.pagina})` : ''}
                                </p>
                                {proc.nota_conversion && (
                                  <p className="text-cyan-300/90 leading-snug">{proc.nota_conversion}</p>
                                )}
                              </div>
                            ) : filaExtraccionPorNombre[campo.nombre]?.motivoFaltante ? (
                              <p className="text-amber-300/90 leading-snug">
                                {filaExtraccionPorNombre[campo.nombre].motivoFaltante}
                              </p>
                            ) : (
                              <p className="text-[#6B7280]">Sin dato extraído (vacío)</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {errorFormulario && (
                  <div
                    role="alert"
                    className="bg-red-950/35 border border-red-500/40 rounded-lg px-4 py-3 text-xs text-red-200 flex items-center gap-2"
                  >
                    <XCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
                    <span>{errorFormulario}</span>
                  </div>
                )}

                {expedienteActivo ? (
                  <div className="bg-[#0B1120] border border-[#22D3EE]/35 rounded-xl p-4 sm:p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#1F2937] pb-3">
                      <div>
                        <h4 className="text-sm font-bold text-[#F3F4F6]">
                          Confirmación obligatoria de alcance y datos (Químico Farmacéutico / Administrador)
                        </h4>
                        <p className="text-xs text-[#9CA3AF]">
                          Completitud: <strong className="font-mono text-[#22D3EE]">{26 - faltantesEnFormularioCount}/26</strong> variables · Conflictos sin resolver: <strong className="font-mono">{Object.keys(conflictosActivos).length}</strong>
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-amber-300">
                        Umbral experimental ref.: {paqueteModelo.historical_threshold ?? UMBRAL_EXPERIMENTAL_DEFAULT}
                      </span>
                    </div>

                    {extraccionActiva?.evidenciaAlcance &&
                      (extraccionActiva.evidenciaAlcance.dlbcl ||
                        extraccionActiva.evidenciaAlcance.rchop ||
                        extraccionActiva.evidenciaAlcance.cicloObjetivo ||
                        extraccionActiva.evidenciaAlcance.temporalidad) && (
                        <div className="bg-[#131B2E] border border-cyan-500/30 rounded-lg px-3.5 py-2.5 text-[11px] text-[#D1D5DB] space-y-1">
                          <p className="font-semibold text-[#22D3EE]">
                            Evidencia textual detectada (solo informativa — no marca automáticamente los criterios):
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10.5px] font-mono text-[#9CA3AF]">
                            {extraccionActiva.evidenciaAlcance.dlbcl && (
                              <span className="truncate" title={extraccionActiva.evidenciaAlcance.dlbcl}>
                                DLBCL: {extraccionActiva.evidenciaAlcance.dlbcl}
                              </span>
                            )}
                            {extraccionActiva.evidenciaAlcance.rchop && (
                              <span className="truncate" title={extraccionActiva.evidenciaAlcance.rchop}>
                                Esquema: {extraccionActiva.evidenciaAlcance.rchop}
                              </span>
                            )}
                            {extraccionActiva.evidenciaAlcance.cicloObjetivo && (
                              <span className="truncate" title={extraccionActiva.evidenciaAlcance.cicloObjetivo}>
                                Ciclo objetivo: {extraccionActiva.evidenciaAlcance.cicloObjetivo}
                              </span>
                            )}
                            {extraccionActiva.evidenciaAlcance.temporalidad && (
                              <span className="truncate" title={extraccionActiva.evidenciaAlcance.temporalidad}>
                                Temporalidad: {extraccionActiva.evidenciaAlcance.temporalidad}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                    {/* 4 preguntas explícitas de alcance */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      {(
                        [
                          {
                            key: 'es_dlbcl',
                            label: '1. ¿Diagnóstico confirmado de DLBCL?',
                          },
                          {
                            key: 'esquema_r_chop',
                            label: '2. ¿Esquema de quimioterapia R-CHOP?',
                          },
                          {
                            key: 'prediccion_ciclo_4',
                            label: '3. ¿Objetivo: predicción de neutropenia ciclo 4?',
                          },
                          {
                            key: 'predictores_previos_ciclo1',
                            label: '4. ¿Predictores previos / del ciclo 1 (sin fuga temporal)?',
                          },
                        ] as const
                      ).map((preg) => {
                        const val = alcanceQF[preg.key];
                        return (
                          <div
                            key={preg.key}
                            className="bg-[#131B2E] border border-[#1F2937] rounded-lg p-3 flex items-center justify-between gap-2"
                          >
                            <span className="text-[#D1D5DB] font-medium">{preg.label}</span>
                            <div className="inline-flex rounded-md border border-[#1F2937] overflow-hidden shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setAlcanceQF((prev) => ({ ...prev, [preg.key]: true }));
                                  setResultadoExpedienteLocal(null);
                                  setMensajeGuardadoIA(null);
                                }}
                                className={`px-2.5 py-1 text-[11px] font-bold transition ${
                                  val === true
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-[#0B1120] text-[#9CA3AF] hover:text-white'
                                }`}
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAlcanceQF((prev) => ({ ...prev, [preg.key]: false }));
                                  setResultadoExpedienteLocal(null);
                                  setMensajeGuardadoIA(null);
                                }}
                                className={`px-2.5 py-1 text-[11px] font-bold transition ${
                                  val === false
                                    ? 'bg-red-600 text-white'
                                    : 'bg-[#0B1120] text-[#9CA3AF] hover:text-white'
                                }`}
                              >
                                No
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {alcanceTieneRechazo(alcanceQF) && (
                      <div
                        id="ai-lab-out-of-scope-alert"
                        role="alert"
                        className="bg-violet-950/35 border border-violet-500/45 rounded-lg p-3.5 text-xs text-violet-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-bold text-violet-300">
                            Fuera de alcance del modelo (puntuar bloqueado)
                          </p>
                          <p>
                            Este modelo aplica exclusivamente a DLBCL en esquema R-CHOP (ciclo 4 con predictores previos/ciclo 1). Jamás se puntúa otro cáncer o esquema.
                          </p>
                        </div>
                        {puedeEvaluarQF && (
                          <button
                            id="ai-lab-save-out-of-scope-btn"
                            type="button"
                            disabled={guardandoEvaluacionIA}
                            onClick={() => void manejarGuardarFueraDeAlcance()}
                            className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold text-xs whitespace-nowrap shrink-0"
                          >
                            Guardar como Fuera de alcance
                          </button>
                        )}
                      </div>
                    )}

                    <label className="flex items-start gap-2.5 text-xs text-[#D1D5DB] cursor-pointer">
                      <input
                        id="ai-lab-qf-confirm-checkbox"
                        type="checkbox"
                        checked={confirmacionDatosQF}
                        onChange={(e) => {
                          setConfirmacionDatosQF(e.target.checked);
                          setResultadoExpedienteLocal(null);
                          setMensajeGuardadoIA(null);
                        }}
                        className="mt-0.5 rounded border-[#374151] bg-[#131B2E] text-[#22D3EE]"
                      />
                      <span>
                        Confirmo explícitamente que revisé los documentos PDF del expediente, sus procedencias, candidatos narrativos/tabulares/derivados y codificaciones/unidades ({DATA_DICTIONARY_MENDELEY_REF}), y que las 26 variables ingresadas corresponden al caso sin sustituir faltantes por 0 ni "no".
                      </span>
                    </label>

                    {errorGuardadoIA && (
                      <div
                        id="ai-lab-qf-save-error"
                        role="alert"
                        className="bg-red-950/35 border border-red-500/40 rounded-lg px-4 py-3 text-xs text-red-200 flex items-center gap-2"
                      >
                        <XCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
                        <span>{errorGuardadoIA}</span>
                      </div>
                    )}

                    {mensajeGuardadoIA && (
                      <div
                        id="ai-lab-qf-save-ok"
                        role="status"
                        className="bg-emerald-950/35 border border-emerald-500/40 rounded-lg px-4 py-3 text-xs text-emerald-200 flex items-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span>{mensajeGuardadoIA}</span>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <p className="text-xs text-[#9CA3AF]">
                        Solo se calcula y guarda tras confirmar las 26 variables completas, 0 conflictos, 4 criterios de alcance en Sí y confirmación del Químico Farmacéutico. No recomienda tratamientos ni aprueba fórmulas automáticamente.
                      </p>
                      <button
                        id="ai-lab-qf-confirm-score-btn"
                        type="submit"
                        disabled={
                          !puedeEvaluarQF ||
                          guardandoEvaluacionIA ||
                          faltantesEnFormularioCount > 0 ||
                          Object.keys(conflictosActivos).length > 0 ||
                          !alcanceEstaConfirmado(alcanceQF) ||
                          !confirmacionDatosQF ||
                          Boolean(extraccionActiva && extraccionActiva.documentosSinTexto.length > 0) ||
                          Boolean(extraccionActiva && extraccionActiva.documentosConError.length > 0)
                        }
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#22D3EE] hover:bg-[#06B6D4] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B1120] font-bold text-xs sm:text-sm transition whitespace-nowrap shrink-0"
                      >
                        {guardandoEvaluacionIA ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Calculator className="w-4 h-4" aria-hidden="true" />
                        )}
                        {guardandoEvaluacionIA
                          ? 'Guardando evaluación IA…'
                          : 'Confirmar, calcular y guardar evaluación IA'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <p className="text-xs text-[#9CA3AF]">
                      {todasLas26VariablesVacias
                        ? 'Los 26 parámetros están vacíos: revise un PDF, cargue la prueba técnica o ingrese al menos un campo antes de calcular.'
                        : 'Al calcular, se ejecuta el cálculo local sobre los valores revisados en su navegador sin guardar documentos ni consultar pacientes.'}
                    </p>
                    <button
                      id="ai-lab-score-btn"
                      type="submit"
                      disabled={todasLas26VariablesVacias}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#22D3EE] hover:bg-[#06B6D4] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B1120] font-bold text-xs sm:text-sm transition whitespace-nowrap shrink-0"
                    >
                      <Calculator className="w-4 h-4" aria-hidden="true" />
                      Calcular puntaje experimental
                    </button>
                  </div>
                )}
              </fieldset>
            )}
          </form>

          {/* Resultado de evaluación QF confirmada en modo expediente */}
          {expedienteActivo && resultadoExpedienteLocal && (
            <div
              id="ai-lab-expedient-score-result"
              aria-live="polite"
              className={`bg-[#0B1120] border rounded-xl p-5 space-y-3 ${
                resultadoExpedienteLocal.senalPositiva
                  ? 'border-red-500/50'
                  : 'border-[#22D3EE]/40'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#22D3EE]">
                    Puntaje experimental no calibrado
                  </p>
                  <p className="text-3xl sm:text-4xl font-bold font-mono tabular-nums text-[#F3F4F6]">
                    {resultadoExpedienteLocal.puntaje.toFixed(6)}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#9CA3AF]">
                    Umbral histórico experimental de referencia: {resultadoExpedienteLocal.umbral} · Uso clínico: deshabilitado
                  </p>
                </div>

                <div
                  className={`rounded-lg p-3.5 max-w-md border space-y-1 ${
                    resultadoExpedienteLocal.senalPositiva
                      ? 'bg-red-950/35 border-red-500/45 text-red-200'
                      : 'bg-[#131B2E] border-cyan-500/35 text-cyan-200'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{resultadoExpedienteLocal.resultadoTexto}</span>
                  </div>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    Puntaje experimental no calibrado: no representa porcentaje de riesgo, no recomienda tratamientos y no aprueba ni rechaza automáticamente la fórmula médica.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Resultado del cálculo experimental (modo ficticio / público) */}
          {!expedienteActivo && resultadoExperimental && (
            <div
              id="ai-lab-score-result"
              aria-live="polite"
              className="bg-[#0B1120] border border-[#22D3EE]/40 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#22D3EE]">
                    Puntaje experimental no calibrado
                  </p>
                  <p className="text-3xl sm:text-4xl font-bold font-mono tabular-nums text-[#F3F4F6]">
                    {resultadoExperimental.puntaje.toFixed(6)}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    Valor exacto de salida: {String(resultadoExperimental.puntaje)}
                  </p>
                </div>

                <div className="bg-[#131B2E] border border-amber-500/35 rounded-lg p-3.5 max-w-md space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Puntaje experimental no calibrado</span>
                  </div>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    No representa porcentaje de riesgo, probabilidad clínica ni diagnóstico, y no
                    debe utilizarse para recomendar tratamientos.
                  </p>
                </div>
              </div>

              {/* Verificación exclusiva cuando se extrajeron 26 valores de PDF iguales al vector de referencia y la diferencia es <= 1e-5 */}
              {resultadoExperimental.verificacionPdf?.verificada && (
                <div
                  id="ai-lab-pdf-verified-banner"
                  className="border-t border-[#1F2937] pt-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-[#F3F4F6]">
                        Comprobación de extremo a extremo desde PDF (ejemplo sintético, sin
                        significado clínico)
                      </p>
                      <p className="text-xs text-[#9CA3AF]">
                        Los 26 valores extraídos del PDF coinciden con el vector de referencia y la
                        salida de <code className="font-mono">puntuar</code> coincide dentro de
                        1e-5.
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      Importación PDF verificada
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg p-3 space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">Puntaje calculado</span>
                      <span className="block text-sm font-bold font-mono tabular-nums text-[#F3F4F6] break-all">
                        {String(resultadoExperimental.puntaje)}
                      </span>
                    </div>
                    <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg p-3 space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">
                        Puntaje de referencia técnica del modelo
                      </span>
                      <span className="block text-sm font-bold font-mono tabular-nums text-[#22D3EE] break-all">
                        {String(resultadoExperimental.verificacionPdf.referencia)}
                      </span>
                    </div>
                    <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg p-3 space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">
                        Diferencia absoluta (≤ 1e-5)
                      </span>
                      <span className="block text-sm font-bold font-mono tabular-nums text-emerald-300 break-all">
                        {resultadoExperimental.verificacionPdf.diferenciaAbsoluta.toExponential(4)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Comparación cuando se calcula exactamente el caso de prueba técnica */}
              {resultadoExperimental.comparacionPruebaTecnica && (
                <div
                  id="ai-lab-test-case-comparison"
                  className="border-t border-[#1F2937] pt-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-[#F3F4F6]">
                        Verificación con caso de prueba técnica (vector de referencia n.º 1)
                      </p>
                      <p className="text-xs text-[#9CA3AF]">
                        Ejemplo sintético de comprobación matemática, sin significado clínico.
                      </p>
                    </div>
                    {resultadoExperimental.comparacionPruebaTecnica.superada ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                        Prueba del formulario superada
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-500/15 border border-red-500/35 text-xs font-bold text-red-300">
                        <XCircle className="w-4 h-4 text-red-400" aria-hidden="true" />
                        Diferencia superior a 0.00001
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg p-3 space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">Puntaje calculado</span>
                      <span className="block text-sm font-bold font-mono tabular-nums text-[#F3F4F6] break-all">
                        {String(resultadoExperimental.puntaje)}
                      </span>
                    </div>
                    <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg p-3 space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">
                        Puntaje de referencia técnica del modelo
                      </span>
                      <span className="block text-sm font-bold font-mono tabular-nums text-[#22D3EE] break-all">
                        {String(resultadoExperimental.comparacionPruebaTecnica.referencia)}
                      </span>
                    </div>
                    <div className="bg-[#131B2E] border border-[#1F2937] rounded-lg p-3 space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">
                        Diferencia absoluta (≤ 0.00001)
                      </span>
                      <span
                        className={`block text-sm font-bold font-mono tabular-nums break-all ${
                          resultadoExperimental.comparacionPruebaTecnica.superada
                            ? 'text-emerald-300'
                            : 'text-red-300'
                        }`}
                      >
                        {resultadoExperimental.comparacionPruebaTecnica.diferenciaAbsoluta.toExponential(
                          4
                        )}{' '}
                        ({resultadoExperimental.comparacionPruebaTecnica.diferenciaAbsoluta.toFixed(9)})
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Estado explícito de imputación */}
              <div className="border-t border-[#1F2937] pt-3.5 space-y-2">
                {resultadoExperimental.camposImputados.length > 0 ? (
                  <>
                    <div className="flex items-start gap-2 text-xs text-amber-200">
                      <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <strong>Hubo imputación automática:</strong>{' '}
                        <span className="font-mono tabular-nums">
                          {resultadoExperimental.camposImputados.length}
                        </span>{' '}
                        de{' '}
                        <span className="font-mono tabular-nums">
                          {resultadoExperimental.totalCampos}
                        </span>{' '}
                        parámetros se enviaron sin dato y el motor los completó automáticamente con la mediana o moda del preprocesador.
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {resultadoExperimental.camposImputados.map((imp) => {
                        const descImp = obtenerDescripcionParametroEs(imp.nombre);
                        return (
                          <span
                            key={imp.nombre}
                            className="text-[11px] bg-[#131B2E] border border-[#1F2937] text-[#9CA3AF] rounded px-2 py-1"
                          >
                            {descImp.etiquetaEs} → {imp.tipoImputacion}:{' '}
                            <span className="text-[#F3F4F6] font-semibold">
                              {formatearValorJSON(imp.valorAplicado, imp.nombre)}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>
                      <strong>Sin imputación:</strong> se ingresaron los{' '}
                      <span className="font-mono tabular-nums">
                        {resultadoExperimental.totalCampos}
                      </span>{' '}
                      parámetros (0 campos vacíos).
                    </span>
                  </div>
                )}
              </div>

              {/* Interpretación académica opcional con proveedor seleccionado (exclusiva de simulación sintética sin PII) */}
              <div className="border-t border-[#1F2937] pt-3.5 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <p className="text-xs text-[#9CA3AF]">
                    Explicación educativa generada por el proveedor conectado ({proveedorActual.nombre}) únicamente sobre métricas sintéticas.
                  </p>
                  <button
                    id="ai-lab-gemini-explain-btn"
                    type="button"
                    onClick={() => void solicitarExplicacionGeminiSintetica()}
                    disabled={cargandoExplicacionGemini}
                    className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#131B2E] hover:bg-[#1E293B] border border-[#22D3EE]/40 text-xs font-semibold text-[#22D3EE] transition disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {cargandoExplicacionGemini ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {cargandoExplicacionGemini
                      ? `Consultando a ${proveedorActual.nombre}…`
                      : `Explicar resultado con ${proveedorActual.nombre}`}
                  </button>
                </div>

                {errorExplicacionGemini && (
                  <div className="bg-red-950/35 border border-red-500/40 rounded-lg p-3 text-xs text-red-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{errorExplicacionGemini}</span>
                  </div>
                )}

                {explicacionGemini && (
                  <div
                    id="ai-lab-gemini-explanation"
                    className="bg-[#131B2E] border border-[#22D3EE]/30 rounded-lg p-3.5 space-y-1.5"
                  >
                    <p className="text-[11px] font-semibold text-[#22D3EE]">
                      Explicación educativa ({explicacionGemini.proveedor} · modelo {explicacionGemini.modelo} · solo datos sintéticos)
                    </p>
                    <p className="text-xs text-[#E5E7EB] whitespace-pre-line leading-relaxed">
                      {explicacionGemini.texto}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Módulo de conexión multi-empresa de proveedores de IA (exclusivo de demostraciones sintéticas) */}
        {!expedienteActivo && (
          <section
            id="ai-lab-providers-connector"
            aria-label="Módulo de conexión con proveedores externos de inteligencia artificial"
            className="bg-[#131B2E] border border-[#1F2937] rounded-xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-[#1F2937] pb-4">
              <div className="space-y-1 max-w-3xl">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#22D3EE]">
                  <Plug className="w-4 h-4" aria-hidden="true" />
                  <span>Módulo de conexión con empresas de IA externa</span>
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#F3F4F6]">
                  Conexión segura de claves API por proveedor (Google Gemini, OpenAI, Anthropic y otros)
                </h3>
                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  Seleccione la empresa y el modelo con el que desea generar explicaciones educativas sobre simulaciones sintéticas. Las claves privadas se almacenan exclusivamente en el servidor mediante Configuración &gt; Secretos y nunca se ingresan ni exponen en el navegador. Los expedientes reales de pacientes jamás se envían a proveedores externos.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1120] border border-[#1F2937] text-[11px] text-[#9CA3AF] shrink-0 self-start">
                <Server className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
                Solo entorno servidor
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="ai-provider-select"
                  className="block text-xs font-semibold text-[#D1D5DB]"
                >
                  Empresa / proveedor de inteligencia artificial
                </label>
                <select
                  id="ai-provider-select"
                  value={proveedorIASeleccionado}
                  onChange={(e) => {
                    setProveedorIASeleccionado(e.target.value as ProveedorIAId);
                    setModeloIAPersonalizado('');
                    setExplicacionGemini(null);
                    setErrorExplicacionGemini(null);
                  }}
                  className="w-full rounded-lg bg-[#0B1120] border border-[#1F2937] focus:border-[#22D3EE] focus:outline-none px-3 py-2 text-xs text-[#F3F4F6]"
                >
                  {proveedoresIA.map((prov) => (
                    <option key={prov.id} value={prov.id}>
                      {prov.nombre} ({prov.empresa})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[#9CA3AF]">{proveedorActual.descripcionEs}</p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="ai-provider-model-input"
                  className="block text-xs font-semibold text-[#D1D5DB]"
                >
                  Identificador de modelo (opcional)
                </label>
                <input
                  id="ai-provider-model-input"
                  type="text"
                  value={modeloIAPersonalizado}
                  onChange={(e) => setModeloIAPersonalizado(e.target.value)}
                  placeholder={`Predeterminado: ${proveedorActual.modeloPorDefecto}`}
                  className="w-full rounded-lg bg-[#0B1120] border border-[#1F2937] focus:border-[#22D3EE] focus:outline-none px-3 py-2 text-xs text-[#F3F4F6] placeholder:text-[#6B7280]"
                />
                <p className="text-[11px] text-[#9CA3AF]">
                  Si se deja vacío, el servidor utilizará el modelo predeterminado del proveedor.
                </p>
              </div>
            </div>

            <div className="bg-[#0B1120] border border-[#1F2937] rounded-lg p-3.5 text-xs text-[#D1D5DB] space-y-1.5">
              <p className="font-semibold text-[#F3F4F6]">
                Variables requeridas en el servidor para {proveedorActual.nombre}:
              </p>
              <p className="text-[#9CA3AF]">
                Registre la clave secreta en <strong className="text-[#F3F4F6]">Configuración &gt; Secretos</strong> bajo el nombre{' '}
                <code className="font-mono text-[#22D3EE]">{proveedorActual.variableSecreto}</code>
                {proveedorActual.variablesOpcionales.length > 0 && (
                  <>
                    {' '}
                    (variables opcionales de configuración:{' '}
                    <code className="font-mono text-[#D1D5DB]">
                      {proveedorActual.variablesOpcionales.join(', ')}
                    </code>
                    )
                  </>
                )}
                .
              </p>
            </div>
          </section>
        )}

        {/* Nota metodológica de cierre */}
        <footer className="border-t border-[#1F2937] pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#9CA3AF]">
          <span>
            Advertencia educativa: {mensajeBannerEducativo}. La verificación técnica no sustituye la validación clínica.
          </span>
          <span className="font-mono tabular-nums text-[#6B7280]">
            Estudio histórico: 714 analizados · 29 positivos reales · 143 prueba (6 positivos)
          </span>
        </footer>
      </div>
    </div>
  );
}
