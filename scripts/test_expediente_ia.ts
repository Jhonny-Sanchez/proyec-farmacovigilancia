/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { appendEventoIA, type RegistroHistorialStore } from '../src/dataService';
import { jsPDF } from 'jspdf';
import {
  DEMO_IA_RECORD_ID,
  MENSAJE_SENAL_POSITIVA_QF,
  MENSAJE_SIN_SENAL,
  calcularFingerprintDocumentosIA,
  completarVectorReferenciaSintetico,
  construirEventoIA,
  construirExpedienteDemoFicticio,
  ejecutarEvaluacionExpedienteConfirmada,
  esEvaluacionIAInvalidadaPorDocumentos,
  obtenerAlertasIA,
  obtenerEstadoIA,
  obtenerUltimoEventoIA,
  puedeRolEvaluarYGuardarIA,
  validarPrecondicionesEvaluacionExpediente,
} from '../src/lib/iaEvaluacionUtils';
import { verificarPaquete } from '../src/lib/motor_neutropenia.mjs';
import type { PaqueteModeloNeutropenia } from '../src/lib/motor_neutropenia_types';
import {
  combinarPaginasDocumentosNeutropenia,
  reconstruirLineasDeItemsPdf,
  type ItemTextoPdfMin,
  type PaginaLineasPdf,
} from '../src/lib/pdfNeutropeniaParser';
import type { AlcanceEvaluacionIA, RegistroError, StateHistoryItem } from '../src/types';

const pkg = JSON.parse(
  readFileSync('./public/modelo_web_neutropenia.json', 'utf8')
) as PaqueteModeloNeutropenia;

function crearExpedienteBase(overrides: Partial<RegistroError> = {}): RegistroError {
  return {
    id_registro: 'ERR-2026-999001',
    fecha_registro: '2026-12-09',
    hora_registro: '10:00:00',
    usuario_registro: 'regente_demo',
    nombre_paciente: 'PACIENTE_PRUEBA',
    apellidos_paciente: 'SINTETICO',
    numero_documento: '999999999',
    eps: 'EPS_TEST',
    medico: 'MEDICO_TEST',
    tipo_error: '',
    origen_formula: 'Sala de Quimioterapia',
    estado_actual: 'ENTREGADO_QF',
    historial_estados: [
      {
        estado: 'ENTREGADO_QF',
        fecha: '2026-12-09',
        hora: '10:00:00',
        usuario: 'regente_demo',
      },
    ],
    historia_clinica: [
      {
        id_documento: 'DOC-HC-1',
        nombre_archivo: 'hc_sintetica.pdf',
        tamano: '120 KB',
        fecha_carga: '2026-12-09',
        cargado_por: 'regente_demo',
        url: 'ruta/privada/hc_sintetica.pdf',
      },
    ],
    politerapia_monoterapia: [],
    formula_medica: [],
    consentimiento_informado: [],
    resultados_laboratorio: [
      {
        id_documento: 'DOC-LAB-1',
        nombre_archivo: 'lab_sintetico.pdf',
        tamano: '85 KB',
        fecha_carga: '2026-12-09',
        cargado_por: 'regente_demo',
        url: 'ruta/privada/lab_sintetico.pdf',
      },
    ],
    resultados_imagenes: [],
    autorizacion_eps: [],
    otros_documentos: [],
    ...overrides,
  };
}

const ALCANCE_VALIDO: AlcanceEvaluacionIA = {
  es_dlbcl: true,
  esquema_r_chop: true,
  prediccion_ciclo_4: true,
  predictores_previos_ciclo1: true,
};

async function runTests() {
  // 1. Verificar paquete 101/101
  const verif = verificarPaquete(pkg);
  assert.equal(verif.casos, 101);

  // 2. Combinación multi-documento, candidatos directos (Edad/ECOG/LDH), faltantes null y conflictos
  const multiDoc = combinarPaginasDocumentosNeutropenia(pkg, [
    {
      categoria: 'historia_clinica',
      id_documento: 'DOC-HC-1',
      nombre_archivo: 'hc.pdf',
      paginas: [{ pagina: 1, lineas: ['Edad: 64', 'ECOG: 1', 'ann_arbor_stage = "IE "'] }],
    },
    {
      categoria: 'resultados_laboratorio',
      id_documento: 'DOC-LAB-1',
      nombre_archivo: 'lab.pdf',
      paginas: [{ pagina: 2, lineas: ['LDH: 290', 'field_9 = 12.5'] }],
    },
  ]);

  assert.equal(multiDoc.estadoSugerido, 'datos_insuficientes');
  assert.equal(multiDoc.noNulasCount, 5);
  assert.equal(multiDoc.faltantesCount, 21);
  assert.equal(multiDoc.candidatosCount, 3);
  assert.equal(multiDoc.registro['age'], 64);
  assert.equal(multiDoc.registro['ecog'], 1);
  assert.equal(multiDoc.registro['ldh'], 290);
  assert.equal(multiDoc.registro['ann_arbor_stage'], 'IE ');
  // Faltantes jamás se rellenan con 0 ni 2
  assert.equal(multiDoc.registro['wbc_cycle1'], null);
  assert.equal(multiDoc.registro['rbc_cycle1'], null);

  const filaAge = multiDoc.filas.find((f) => f.nombre === 'age');
  assert.equal(filaAge?.estado, 'candidato_revisar');
  assert.equal(filaAge?.fuentes?.[0]?.categoria, 'historia_clinica');
  assert.equal(filaAge?.fuentes?.[0]?.nombre_archivo, 'hc.pdf');
  assert.equal(filaAge?.fuentes?.[0]?.pagina, 1);

  // Conflicto entre documentos distintos
  const multiConflicto = combinarPaginasDocumentosNeutropenia(pkg, [
    {
      categoria: 'historia_clinica',
      id_documento: 'DOC-1',
      nombre_archivo: 'hc.pdf',
      paginas: [{ pagina: 1, lineas: ['age = 60'] }],
    },
    {
      categoria: 'resultados_laboratorio',
      id_documento: 'DOC-2',
      nombre_archivo: 'lab.pdf',
      paginas: [{ pagina: 1, lineas: ['Edad: 63'] }],
    },
  ]);
  assert.equal(multiConflicto.conflictosCount, 1);
  assert.equal(multiConflicto.filas[6].estado, 'conflicto');
  assert.equal(multiConflicto.filas[6].fuentes?.length, 2);

  // OCR requerido y error de lectura
  const multiOcr = combinarPaginasDocumentosNeutropenia(pkg, [
    {
      categoria: 'historia_clinica',
      id_documento: 'DOC-SCAN',
      nombre_archivo: 'escaneado.pdf',
      paginas: [{ pagina: 1, lineas: ['   '] }],
    },
  ]);
  assert.equal(multiOcr.estadoSugerido, 'requiere_OCR');
  assert.deepEqual(multiOcr.documentosSinTexto, ['escaneado.pdf']);

  const multiError = combinarPaginasDocumentosNeutropenia(pkg, [
    {
      categoria: 'formula_medica',
      id_documento: 'DOC-ERR',
      nombre_archivo: 'danado.pdf',
      paginas: [],
      errorLectura: 'PDF corrupto',
    },
  ]);
  assert.equal(multiError.estadoSugerido, 'error_lectura');
  assert.equal(multiError.documentosConError.length, 1);

  // 3. Compuertas estrictas de rol, completitud 26/26 y alcance (fuera_de_alcance bloquea puntuar)
  const vectorNegativoCompleto = completarVectorReferenciaSintetico(pkg, 0);
  const vectorPositivoCompleto = completarVectorReferenciaSintetico(pkg, 64);

  assert.equal(puedeRolEvaluarYGuardarIA('QuimicoFarmaceutico'), true);
  assert.equal(puedeRolEvaluarYGuardarIA('Administrador'), true);
  assert.equal(puedeRolEvaluarYGuardarIA('Registro'), false);
  assert.equal(puedeRolEvaluarYGuardarIA('Corrector'), false);
  assert.equal(puedeRolEvaluarYGuardarIA('Consulta'), false);

  const bloqPermiso = validarPrecondicionesEvaluacionExpediente({
    paqueteVerificado: true,
    paquete: pkg,
    valores: vectorPositivoCompleto,
    alcance: ALCANCE_VALIDO,
    confirmacionDatos: true,
    rolUsuario: 'Registro',
    conflictosCount: 0,
    invalidasCount: 0,
    requiereOCR: false,
    errorLectura: false,
  });
  assert.equal(bloqPermiso.ok, false);
  if (!bloqPermiso.ok) assert.equal(bloqPermiso.tipoBloqueo, 'permiso');

  const bloqFueraAlcance = ejecutarEvaluacionExpedienteConfirmada({
    registro: crearExpedienteBase(),
    usuario: 'qf_test',
    rolUsuario: 'QuimicoFarmaceutico',
    paqueteVerificado: true,
    paquete: pkg,
    valores: vectorPositivoCompleto,
    alcance: { ...ALCANCE_VALIDO, esquema_r_chop: false },
    confirmacionDatos: true,
    conflictosCount: 0,
    invalidasCount: 0,
    requiereOCR: false,
    errorLectura: false,
    procedenciaResumen: [],
  });
  assert.equal(bloqFueraAlcance.ok, false);
  if (!bloqFueraAlcance.ok) assert.equal(bloqFueraAlcance.tipoBloqueo, 'fuera_de_alcance');

  const bloqFaltaAlcance = validarPrecondicionesEvaluacionExpediente({
    paqueteVerificado: true,
    paquete: pkg,
    valores: vectorPositivoCompleto,
    alcance: { ...ALCANCE_VALIDO, prediccion_ciclo_4: null },
    confirmacionDatos: true,
    rolUsuario: 'QuimicoFarmaceutico',
    conflictosCount: 0,
    invalidasCount: 0,
    requiereOCR: false,
    errorLectura: false,
  });
  assert.equal(bloqFaltaAlcance.ok, false);
  if (!bloqFaltaAlcance.ok) assert.equal(bloqFaltaAlcance.tipoBloqueo, 'falta_alcance');

  const vectorIncompleto = { ...vectorPositivoCompleto, wbc_cycle1: null, ldh: null };
  const bloqIncompleto = validarPrecondicionesEvaluacionExpediente({
    paqueteVerificado: true,
    paquete: pkg,
    valores: vectorIncompleto,
    alcance: ALCANCE_VALIDO,
    confirmacionDatos: true,
    rolUsuario: 'QuimicoFarmaceutico',
    conflictosCount: 0,
    invalidasCount: 0,
    requiereOCR: false,
    errorLectura: false,
  });
  assert.equal(bloqIncompleto.ok, false);
  if (!bloqIncompleto.ok) {
    assert.equal(bloqIncompleto.tipoBloqueo, 'incompleto');
    assert.ok(bloqIncompleto.motivo.includes('wbc_cycle1'));
    assert.ok(bloqIncompleto.motivo.includes('ldh'));
  }

  // 4. Evaluación real con puntuar: caso negativo (< 0.5) y positivo (>= 0.5)
  const exp = crearExpedienteBase();

  const evalNeg = ejecutarEvaluacionExpedienteConfirmada({
    registro: exp,
    usuario: 'qf_test',
    rolUsuario: 'QuimicoFarmaceutico',
    paqueteVerificado: true,
    paquete: pkg,
    valores: vectorNegativoCompleto,
    alcance: ALCANCE_VALIDO,
    confirmacionDatos: true,
    conflictosCount: 0,
    invalidasCount: 0,
    requiereOCR: false,
    errorLectura: false,
    procedenciaResumen: [],
  });
  assert.equal(evalNeg.ok, true);
  if (evalNeg.ok) {
    assert.ok(evalNeg.puntaje < 0.5);
    assert.equal(evalNeg.evento.evaluacion_ia?.estado_ia, 'evaluado_sin_senal');
    assert.equal(evalNeg.evento.evaluacion_ia?.alerta_qf, false);
    assert.equal(evalNeg.evento.evaluacion_ia?.resultado_texto, MENSAJE_SIN_SENAL);
  }

  const evalPos = ejecutarEvaluacionExpedienteConfirmada({
    registro: exp,
    usuario: 'qf_test',
    rolUsuario: 'QuimicoFarmaceutico',
    paqueteVerificado: true,
    paquete: pkg,
    valores: vectorPositivoCompleto,
    alcance: ALCANCE_VALIDO,
    confirmacionDatos: true,
    conflictosCount: 0,
    invalidasCount: 0,
    requiereOCR: false,
    errorLectura: false,
    procedenciaResumen: [],
  });
  assert.equal(evalPos.ok, true);
  if (!evalPos.ok) throw new Error('Se esperaba evaluación positiva válida');
  assert.ok(evalPos.puntaje >= 0.5);
  assert.equal(evalPos.evento.evaluacion_ia?.estado_ia, 'evaluado_senal_positiva');
  assert.equal(evalPos.evento.evaluacion_ia?.alerta_qf, true);
  assert.equal(evalPos.evento.evaluacion_ia?.resultado_texto, MENSAJE_SENAL_POSITIVA_QF);

  // Asegurar que no persiste URLs ni PII
  const serializado = JSON.stringify(evalPos.evento);
  assert.equal(serializado.includes('ruta/privada/'), false);
  assert.equal(serializado.includes('PACIENTE_PRUEBA'), false);

  // 5. Idempotencia de alertas QF e invalidación por cambio de documento relevante
  const expConAlerta: RegistroError = {
    ...exp,
    historial_estados: [...exp.historial_estados, evalPos.evento],
  };
  assert.equal(obtenerEstadoIA(expConAlerta), 'evaluado_senal_positiva');
  assert.equal(esEvaluacionIAInvalidadaPorDocumentos(expConAlerta), false);
  const alertas = obtenerAlertasIA([expConAlerta, expConAlerta]);
  assert.equal(alertas.length, 1);
  assert.equal(alertas[0].mensaje, MENSAJE_SENAL_POSITIVA_QF);

  // Agregar documento NO relevante (autorizacion_eps) NO invalida
  const fpAntes = calcularFingerprintDocumentosIA(expConAlerta);
  const expConEps: RegistroError = {
    ...expConAlerta,
    autorizacion_eps: [
      {
        id_documento: 'DOC-EPS-1',
        nombre_archivo: 'eps.pdf',
        tamano: '50 KB',
        fecha_carga: '2026-12-09',
        cargado_por: 'reg',
        url: 'ruta/eps.pdf',
      },
    ],
  };
  assert.equal(calcularFingerprintDocumentosIA(expConEps), fpAntes);
  assert.equal(obtenerAlertasIA([expConEps]).length, 1);

  // Agregar o cambiar un documento RELEVANTE (formula_medica) SÍ invalida puntaje y alerta
  const expDocCambiado: RegistroError = {
    ...expConAlerta,
    formula_medica: [
      {
        id_documento: 'DOC-FM-NEW',
        nombre_archivo: 'nueva_formula.pdf',
        tamano: '95 KB',
        fecha_carga: '2026-12-09',
        cargado_por: 'reg',
        url: 'ruta/fm_new.pdf',
      },
    ],
  };
  assert.notEqual(calcularFingerprintDocumentosIA(expDocCambiado), fpAntes);
  assert.equal(esEvaluacionIAInvalidadaPorDocumentos(expDocCambiado), true);
  assert.equal(obtenerEstadoIA(expDocCambiado), 'pendiente_revision');
  assert.equal(obtenerAlertasIA([expDocCambiado]).length, 0);

  // 6. appendEventoIA con concurrencia (CAS), preservación de historial/estado_actual y deduplicación
  let filaServidor: {
    id_registro: string;
    estado_actual: RegistroError['estado_actual'];
    historial_estados: StateHistoryItem[];
    historia_clinica: RegistroError['historia_clinica'];
  } = {
    id_registro: exp.id_registro,
    estado_actual: 'ENTREGADO_QF',
    historial_estados: [...exp.historial_estados],
    historia_clinica: [...exp.historia_clinica],
  };

  let simularConflictoUnico = true;
  const storeSimulado: RegistroHistorialStore = {
    async leerHistorial(idRegistro) {
      if (idRegistro !== filaServidor.id_registro) {
        return { data: null, error: null };
      }
      return {
        data: {
          id_registro: filaServidor.id_registro,
          estado_actual: filaServidor.estado_actual,
          historial_estados: JSON.parse(JSON.stringify(filaServidor.historial_estados)),
        },
        error: null,
      };
    },
    async actualizarHistorialSiCoincide(idRegistro, historialEsperado, historialNuevo) {
      if (idRegistro !== filaServidor.id_registro) {
        return { data: [], error: null };
      }
      if (simularConflictoUnico) {
        simularConflictoUnico = false;
        // Otro usuario transicionó el trámite concurrentemente antes de nuestro write
        filaServidor.estado_actual = 'CORREGIDA_PENDIENTE_VERIFICACION';
        filaServidor.historial_estados.push({
          estado: 'CORREGIDA_PENDIENTE_VERIFICACION',
          fecha: '2026-12-09',
          hora: '10:05:00',
          usuario: 'corrector_concurrente',
        });
        return { data: [], error: null };
      }
      if (JSON.stringify(filaServidor.historial_estados) !== JSON.stringify(historialEsperado)) {
        return { data: [], error: null };
      }
      filaServidor.historial_estados = JSON.parse(JSON.stringify(historialNuevo));
      return {
        data: [
          {
            id_registro: filaServidor.id_registro,
            estado_actual: filaServidor.estado_actual,
            historial_estados: JSON.parse(JSON.stringify(filaServidor.historial_estados)),
          },
        ],
        error: null,
      };
    },
  };

  const eventoPendiente = construirEventoIA(exp, 'sistema_local', {
    estado_ia: 'pendiente_revision',
    origen: 'adjunto_documento',
    documentos_fingerprint: fpAntes,
    puntaje: null,
    alerta_qf: false,
  });

  const resCas = await appendEventoIA(exp.id_registro, eventoPendiente, storeSimulado);
  assert.equal(resCas.ok, true);
  assert.equal(filaServidor.estado_actual, 'CORREGIDA_PENDIENTE_VERIFICACION');
  assert.equal(filaServidor.historia_clinica.length, 1);
  assert.equal(filaServidor.historial_estados.length, 3);
  // El evento IA guardado heredó el estado_actual REAL del servidor tras la transición concurrente
  const ultimoEnServidor = obtenerUltimoEventoIA(filaServidor.historial_estados);
  assert.equal(ultimoEnServidor?.estado, 'CORREGIDA_PENDIENTE_VERIFICACION');
  assert.equal(ultimoEnServidor?.evaluacion_ia?.estado_ia, 'pendiente_revision');

  // Reintentar exactamente el mismo evento IA consecutivo -> deduplica sin duplicar entradas
  const resDup = await appendEventoIA(exp.id_registro, eventoPendiente, storeSimulado);
  assert.equal(resDup.ok, true);
  assert.equal(filaServidor.historial_estados.length, 3);

  // Error de escritura en servidor -> no debe reportar ok: true
  const storeFallo: RegistroHistorialStore = {
    async leerHistorial() {
      return {
        data: {
          id_registro: exp.id_registro,
          estado_actual: 'ENTREGADO_QF',
          historial_estados: [],
        },
        error: null,
      };
    },
    async actualizarHistorialSiCoincide() {
      return { data: null, error: { message: 'Error de red simulado' } };
    },
  };
  const resFallo = await appendEventoIA(exp.id_registro, eventoPendiente, storeFallo);
  assert.equal(resFallo.ok, false);

  // 7. Flujo completo de demo ficticia Bandeja -> PDF -> Extractor -> Evaluación QF (>= 0.5) -> Alerta
  const demo = construirExpedienteDemoFicticio(pkg, 'qf_demo');
  assert.equal(demo.registro.id_registro, DEMO_IA_RECORD_ID);

  const loadingTask = pdfjsLib.getDocument({ data: demo.bytesPdf.slice(0), verbosity: 0 });
  const pdfDemo = await loadingTask.promise;
  const paginasDemo: PaginaLineasPdf[] = [];
  for (let p = 1; p <= pdfDemo.numPages; p++) {
    const page = await pdfDemo.getPage(p);
    const tc = await page.getTextContent();
    paginasDemo.push({
      pagina: p,
      lineas: reconstruirLineasDeItemsPdf(tc.items as ItemTextoPdfMin[]),
    });
  }
  await pdfDemo.cleanup();
  await loadingTask.destroy();

  const extraccionDemo = combinarPaginasDocumentosNeutropenia(pkg, [
    {
      categoria: 'resultados_laboratorio',
      id_documento: demo.registro.resultados_laboratorio[0].id_documento,
      nombre_archivo: demo.registro.resultados_laboratorio[0].nombre_archivo,
      paginas: paginasDemo,
    },
  ]);

  assert.equal(extraccionDemo.noNulasCount, 26);
  assert.equal(extraccionDemo.conflictosCount, 0);
  assert.equal(extraccionDemo.estadoSugerido, 'pendiente_revision');

  const resDemoQF = ejecutarEvaluacionExpedienteConfirmada({
    registro: demo.registro,
    usuario: 'qf_demo',
    rolUsuario: 'QuimicoFarmaceutico',
    paqueteVerificado: true,
    paquete: pkg,
    valores: extraccionDemo.registro,
    alcance: ALCANCE_VALIDO,
    confirmacionDatos: true,
    conflictosCount: extraccionDemo.conflictosCount,
    invalidasCount: extraccionDemo.invalidasCount,
    requiereOCR: false,
    errorLectura: false,
    procedenciaResumen: [],
    origen: 'demo_ficticio',
  });
  assert.equal(resDemoQF.ok, true);
  if (!resDemoQF.ok) throw new Error('Falló evaluación de demo ficticia');
  assert.ok(resDemoQF.puntaje >= 0.5);

  const demoEvaluado: RegistroError = {
    ...demo.registro,
    historial_estados: [...demo.registro.historial_estados, resDemoQF.evento],
  };
  const alertasDemo = obtenerAlertasIA([demoEvaluado]);
  assert.equal(alertasDemo.length, 1);
  assert.equal(alertasDemo[0].esDemoFicticio, true);
  assert.equal(alertasDemo[0].mensaje, MENSAJE_SENAL_POSITIVA_QF);

  // 8. Flujo multi-documento con PDFs narrativo + tabla Ciclo 1 reales (jsPDF -> pdfjs-dist)
  const docHc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  docHc.setFont('helvetica', 'normal');
  docHc.setFontSize(9);
  docHc.text('Paciente: CC 999999 TEST PERSONA. Id Historia:3246277. Edad:74 a 10 m. Sexo:Masculino', 14, 18);
  docHc.text(
    docHc.splitTextToSize(
      'Paciente masculino de 74 años con linfoma difuso de células B grandes, CD20 positivo. Estadio Ann Arbor IVA con compromiso de médula ósea y enfermedad ganglionar voluminosa. Ha recibido tres ciclos de R-CHOP. Consulta previa al cuarto ciclo.',
      180
    ),
    14,
    26
  );
  docHc.text('LDH:800 U/L. Beta-2 microglobulina:3000 microgramos/L.', 14, 48);
  docHc.text(
    'No presenta fiebre superior a 38 °C, sudoración nocturna ni pérdida involuntaria de peso. Sin antecedente de diabetes mellitus. ADN de EBV negativo. ECOG:2. IPI:4, categoría High risk.',
    14,
    56,
    { maxWidth: 180 }
  );

  const docLab = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  docLab.setFont('helvetica', 'normal');
  docLab.setFontSize(9);
  docLab.text('LABORATORIOS - PRIMER CICLO', 14, 18);
  const filasLab: Array<[string, string, string]> = [
    ['Hematies', '4,1', 'x10^12/L'],
    ['Leucocitos', '2', 'x10^9/L'],
    ['Plaquetas', '300', 'x10^9/L'],
    ['Hemoglobina', '90', 'g/L'],
    ['ANC nadir', '0,1', 'x10^9/L'],
    ['Proteina C reactiva (CRP)', '45', 'mg/L'],
    ['Albumina', '32', 'g/L'],
    ['AST', '15', 'U/L'],
    ['ALT', '18', 'U/L'],
    ['Beta-2 microglobulina', '3000', 'microgramos/L'],
  ];
  let yLab = 26;
  for (const [k, v, u] of filasLab) {
    docLab.text(k, 14, yLab);
    docLab.text(v, 85, yLab);
    docLab.text(u, 120, yLab);
    yLab += 6;
  }
  docLab.text(
    'Durante el primer ciclo el recuento absoluto de neutrófilos fue inferior a 0,5 x10^9/L. Se documentó infección concomitante.',
    14,
    yLab + 6,
    { maxWidth: 180 }
  );

  const extraerPaginas = async (bytes: Uint8Array): Promise<PaginaLineasPdf[]> => {
    const task = pdfjsLib.getDocument({ data: bytes.slice(0), verbosity: 0 });
    const pdf = await task.promise;
    const pgs: PaginaLineasPdf[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      pgs.push({ pagina: p, lineas: reconstruirLineasDeItemsPdf(tc.items as ItemTextoPdfMin[]) });
    }
    await pdf.cleanup();
    await task.destroy();
    return pgs;
  };

  const paginasHcReg = await extraerPaginas(new Uint8Array(docHc.output('arraybuffer')));
  const paginasLabReg = await extraerPaginas(new Uint8Array(docLab.output('arraybuffer')));

  const extNarrativaExpediente = combinarPaginasDocumentosNeutropenia(pkg, [
    {
      categoria: 'historia_clinica',
      id_documento: exp.historia_clinica[0].id_documento,
      nombre_archivo: exp.historia_clinica[0].nombre_archivo,
      paginas: paginasHcReg,
    },
    {
      categoria: 'resultados_laboratorio',
      id_documento: exp.resultados_laboratorio[0].id_documento,
      nombre_archivo: exp.resultados_laboratorio[0].nombre_archivo,
      paginas: paginasLabReg,
    },
  ]);

  assert.equal(extNarrativaExpediente.estadoSugerido, 'pendiente_revision');
  assert.equal(extNarrativaExpediente.noNulasCount, 26);
  assert.equal(extNarrativaExpediente.conflictosCount, 0);

  const evalNarrativa = ejecutarEvaluacionExpedienteConfirmada({
    registro: exp,
    usuario: 'qf_test',
    rolUsuario: 'QuimicoFarmaceutico',
    paqueteVerificado: true,
    paquete: pkg,
    valores: extNarrativaExpediente.registro,
    alcance: ALCANCE_VALIDO,
    confirmacionDatos: true,
    conflictosCount: extNarrativaExpediente.conflictosCount,
    invalidasCount: extNarrativaExpediente.invalidasCount,
    requiereOCR: false,
    errorLectura: false,
    procedenciaResumen: [],
  });
  assert.equal(evalNarrativa.ok, true);
  if (!evalNarrativa.ok) throw new Error('Falló evaluación de expediente narrativo 26/26');
  assert.ok(Math.abs(evalNarrativa.puntaje - 0.576969457659) < 1e-6);
  assert.equal(evalNarrativa.evento.evaluacion_ia?.estado_ia, 'evaluado_senal_positiva');
  assert.equal(evalNarrativa.evento.evaluacion_ia?.alerta_qf, true);

  // 9. Expediente antiguo sin evaluar y sin PDFs -> estado inicial 'sin_evaluar', análisis manual registra evento datos_insuficientes
  const expAntiguoSinPdfs = crearExpedienteBase({
    historia_clinica: [],
    resultados_laboratorio: [],
  });
  assert.equal(obtenerEstadoIA(expAntiguoSinPdfs), 'sin_evaluar');
  const eventoSinDocs = construirEventoIA(expAntiguoSinPdfs, 'qf_test', {
    estado_ia: 'datos_insuficientes',
    origen: 'analisis_manual',
    documentos_fingerprint: calcularFingerprintDocumentosIA(expAntiguoSinPdfs),
    puntaje: null,
    alerta_qf: false,
    resumen_motivo:
      'Sin PDFs relevantes; 26/26 variables faltantes sin dato en el expediente.',
  });
  assert.equal(eventoSinDocs.evaluacion_ia?.estado_ia, 'datos_insuficientes');
  assert.equal(eventoSinDocs.evaluacion_ia?.origen, 'analisis_manual');

  console.log(
    JSON.stringify({
      ok: true,
      testsPassed: 9,
      demoScore: Number(resDemoQF.puntaje.toFixed(6)),
      narrativeScore: Number(evalNarrativa.puntaje.toFixed(6)),
      casHistoryCount: filaServidor.historial_estados.length,
    })
  );
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
