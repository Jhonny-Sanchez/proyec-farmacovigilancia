/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { puntuar } from '../src/lib/motor_neutropenia.mjs';
import type { PaqueteModeloNeutropenia } from '../src/lib/motor_neutropenia_types';
import {
  DATA_DICTIONARY_MENDELEY_REF,
  MENSAJE_PDF_SIN_TEXTO_OCR,
  combinarPaginasDocumentosNeutropenia,
  generarPdfDesdeLineasBytes,
  generarPdfFicticioBytes,
  parsearPaginasPdfNeutropenia,
  reconstruirLineasDeItemsPdf,
  type ItemTextoPdfMin,
  type PaginaLineasPdf,
} from '../src/lib/pdfNeutropeniaParser';

const pkg = JSON.parse(
  readFileSync('./public/modelo_web_neutropenia.json', 'utf8')
) as PaqueteModeloNeutropenia;

async function extraerPaginasDesdeBytesPdf(pdfBytes: Uint8Array): Promise<PaginaLineasPdf[]> {
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0), verbosity: 0 });
  const pdfDoc = await loadingTask.promise;
  const paginas: PaginaLineasPdf[] = [];
  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const tc = await page.getTextContent();
    paginas.push({
      pagina: p,
      lineas: reconstruirLineasDeItemsPdf(tc.items as ItemTextoPdfMin[]),
    });
  }
  await pdfDoc.cleanup();
  await loadingTask.destroy();
  return paginas;
}

function crearPdfRegresionNarrativaYTablaBytes(): Uint8Array {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  const p1 = [
    'Paciente: CC 999999 TEST PERSONA. Id Historia:3246277. Edad:74 a 10 m. Sexo:Masculino',
    'Paciente masculino de 74 años con linfoma difuso de células B grandes, CD20 positivo. Estadio Ann Arbor IVA con compromiso de médula ósea y enfermedad ganglionar voluminosa. Ha recibido tres ciclos de R-CHOP. Consulta previa al cuarto ciclo.',
    'LDH:800 U/L. Beta-2 microglobulina:3000 microgramos/L.',
    'Durante el primer ciclo presentó nadir de neutrófilos de 0,1 x 10^9/L asociado a episodio infeccioso que se resolvió.',
    'No presenta fiebre superior a 38 °C, sudoración nocturna ni pérdida involuntaria de peso. Sin antecedente de diabetes mellitus. ADN de EBV negativo. ECOG:2. IPI:4, categoría High risk.',
  ];

  let y = 16;
  for (const bloque of p1) {
    const frags = doc.splitTextToSize(bloque, 180) as string[];
    for (const f of frags) {
      doc.text(f, 14, y);
      y += 5.5;
    }
    y += 2;
  }

  // Página 2 con tabla posicionada por columnas X para probar reconstrucción real con pdfjs
  doc.addPage();
  y = 18;
  doc.setFont('helvetica', 'bold');
  doc.text('LABORATORIOS - PRIMER CICLO', 14, y);
  y += 8;
  doc.setFont('helvetica', 'normal');

  const tabla: Array<[string, string, string]> = [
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

  for (const [col1, col2, col3] of tabla) {
    doc.text(col1, 14, y);
    doc.text(col2, 85, y);
    doc.text(col3, 120, y);
    y += 6;
  }

  y += 4;
  const p2Narrativa = [
    'Durante el primer ciclo el recuento absoluto de neutrófilos fue inferior a 0,5 x10^9/L. Se documentó infección concomitante, con resolución antes de consulta actual.',
    'TA120/70, temperatura36,5, peso60, talla150, superficie1,8, ECOG2',
  ];
  for (const bloque of p2Narrativa) {
    const frags = doc.splitTextToSize(bloque, 180) as string[];
    for (const f of frags) {
      doc.text(f, 14, y);
      y += 5.5;
    }
    y += 2;
  }

  return new Uint8Array(doc.output('arraybuffer'));
}

async function runTests() {
  // 1. PDF demo end-to-end: jsPDF -> bytes -> pdfjs-dist -> parser -> puntuar
  const pdfBytes = generarPdfFicticioBytes(pkg);
  assert.ok(pdfBytes.byteLength > 500, 'El PDF generado debe tener contenido válido');
  const paginasDemo = await extraerPaginasDesdeBytesPdf(pdfBytes);

  const resDemo = parsearPaginasPdfNeutropenia(pkg, paginasDemo);
  assert.equal(resDemo.textoDetectado, true);
  assert.equal(resDemo.errorGeneral, null);
  assert.equal(resDemo.encontradasCount, 26);
  assert.equal(resDemo.faltantesCount, 0);
  assert.equal(resDemo.conflictosCount, 0);
  assert.equal(resDemo.invalidasCount, 0);
  assert.equal(resDemo.puedeRevisarYUsar, true);
  assert.equal(resDemo.coincideVectorReferencia, true);

  for (const col of pkg.input_columns) {
    assert.ok(
      Object.is(resDemo.registro[col], pkg.test_vectors[0].input[col]),
      `Valor distinto en ${col}`
    );
  }

  const puntajeDemo = puntuar(pkg, resDemo.registro);
  const diffDemo = Math.abs(puntajeDemo - pkg.test_vectors[0].keras_score);
  assert.ok(diffDemo <= 1e-5, `Diferencia esperada <= 1e-5, obtenida: ${diffDemo}`);

  // 2. PDF escaneado sin texto -> error claro OCR
  const resOcr = parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['   ', ''] }]);
  assert.equal(resOcr.textoDetectado, false);
  assert.equal(resOcr.errorGeneral, MENSAJE_PDF_SIN_TEXTO_OCR);
  assert.equal(resOcr.puedeRevisarYUsar, false);
  assert.equal(resOcr.coincideVectorReferencia, false);

  // 3. Faltantes -> conserva null, preserva espacios exactos ("IE ") y no marca verificacion de referencia
  const resFaltantes = parsearPaginasPdfNeutropenia(pkg, [
    { pagina: 1, lineas: ['field_6 = 65', 'ann_arbor_stage = "IE "'] },
    { pagina: 2, lineas: ['gender（1=male，2=female） = 2'] },
  ]);
  assert.equal(resFaltantes.textoDetectado, true);
  assert.equal(resFaltantes.encontradasCount, 3);
  assert.equal(resFaltantes.faltantesCount, 23);
  assert.equal(resFaltantes.conflictosCount, 0);
  assert.equal(resFaltantes.invalidasCount, 0);
  assert.equal(resFaltantes.puedeRevisarYUsar, true);
  assert.equal(resFaltantes.coincideVectorReferencia, false);
  assert.equal(resFaltantes.registro['age'], 65);
  assert.equal(resFaltantes.registro['ann_arbor_stage'], 'IE ');
  assert.equal(resFaltantes.registro['gender（1=male，2=female）'], 2);
  assert.equal(resFaltantes.registro['ldh'], null);
  assert.ok(Number.isFinite(puntuar(pkg, resFaltantes.registro)));

  // 4. Todas las 26 variables vacías (null) -> bloquea revisión/cálculo
  const resTodoVacio = parsearPaginasPdfNeutropenia(pkg, [
    { pagina: 1, lineas: ['Documento sin datos', 'field_6 = null', 'field_26 = 99'] },
  ]);
  assert.equal(resTodoVacio.noNulasCount, 0);
  assert.equal(resTodoVacio.puedeRevisarYUsar, false);

  // 5. Conflicto (alias field_6 vs clave exacta age con valores diferentes)
  const resConflicto = parsearPaginasPdfNeutropenia(pkg, [
    { pagina: 1, lineas: ['field_6 = 61'] },
    { pagina: 2, lineas: ['age = 62'] },
  ]);
  assert.equal(resConflicto.conflictosCount, 1);
  assert.equal(resConflicto.filas[6].estado, 'conflicto');
  assert.equal(resConflicto.puedeRevisarYUsar, false);
  assert.equal(resConflicto.coincideVectorReferencia, false);

  // 6. Categoría inválida y tipo inválido
  const resInvalido = parsearPaginasPdfNeutropenia(pkg, [
    {
      pagina: 1,
      lineas: [
        'field_0 = "1"',
        'field_5 = "ETAPA_INEXISTENTE"',
        'field_6 = "sesenta"',
      ],
    },
  ]);
  assert.equal(resInvalido.invalidasCount, 3);
  assert.equal(resInvalido.filas[0].estado, 'invalido');
  assert.equal(resInvalido.filas[5].estado, 'invalido');
  assert.equal(resInvalido.filas[6].estado, 'invalido');
  assert.equal(resInvalido.puedeRevisarYUsar, false);

  // 7. Otro PDF con las 26 variables válidas pero distintas a test_vectors[0] -> no debe declarar verificación
  const lineasOtroPdf = pkg.input_columns.map((col, idx) => {
    const val = col === 'age' ? 50 : pkg.test_vectors[0].input[col];
    return `field_${idx} = ${JSON.stringify(val)}`;
  });
  const resOtro = parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: lineasOtroPdf }]);
  assert.equal(resOtro.encontradasCount, 26);
  assert.equal(resOtro.puedeRevisarYUsar, true);
  assert.equal(resOtro.coincideVectorReferencia, false);

  // 8. Regresión real jsPDF -> pdfjs-dist de historia clínica narrativa + tabla ciclo 1 (26/26)
  const regBytes = crearPdfRegresionNarrativaYTablaBytes();
  const paginasReg = await extraerPaginasDesdeBytesPdf(regBytes);
  const resRegMulti = combinarPaginasDocumentosNeutropenia(pkg, [
    {
      categoria: 'historia_clinica',
      id_documento: 'DOC-REG-1',
      nombre_archivo: 'hc_ciclo1_sintetica.pdf',
      paginas: paginasReg,
    },
  ]);
  assert.equal(resRegMulti.estadoSugerido, 'pendiente_revision');
  assert.equal(resRegMulti.noNulasCount, 26);
  assert.equal(resRegMulti.faltantesCount, 0);
  assert.equal(resRegMulti.conflictosCount, 0);
  assert.equal(resRegMulti.invalidasCount, 0);

  const vectorEsperadoReg = [
    1,
    2,
    2,
    2,
    2,
    'IVA',
    74,
    2,
    800,
    1,
    4,
    'High risk',
    4.1,
    2,
    300,
    90,
    0.1,
    1,
    1,
    45,
    32,
    15,
    18,
    3000,
    1,
    2,
  ];
  const vectorObtenidoReg = pkg.input_columns.map((col) => resRegMulti.registro[col]);
  assert.deepEqual(vectorObtenidoReg, vectorEsperadoReg);

  // Asegurar que no se filtraron números administrativos ni vitales
  assert.notEqual(resRegMulti.registro['age'], 999999);
  assert.notEqual(resRegMulti.registro['age'], 3246277);
  assert.ok(resRegMulti.evidenciaAlcance?.dlbcl);
  assert.ok(resRegMulti.evidenciaAlcance?.rchop);

  // Verificar puntuación exacta del caso de regresión
  const scoreReg = puntuar(pkg, resRegMulti.registro);
  assert.ok(
    Math.abs(scoreReg - 0.576969457659) < 1e-6,
    `Puntaje esperado ~0.576969457659, obtenido: ${scoreReg}`
  );

  // Verificar procedencia y referencia al diccionario Mendeley
  const filaB2m = resRegMulti.filas.find((f) => f.nombre === 'beta2_microglobulin_cycle1');
  assert.equal(filaB2m?.estado, 'candidato_revisar');
  assert.ok(filaB2m?.notaConversion?.includes('ng/mL'));
  assert.ok(DATA_DICTIONARY_MENDELEY_REF.includes('10.17632/jzsrvtbwsn.1'));

  // 9. Faltantes reales permanecen null (no imputación por 0/no/mediana)
  const resSoloEdad = parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Edad: 58 años'] }]);
  assert.equal(resSoloEdad.registro['age'], 58);
  assert.equal(resSoloEdad.registro['diabetes（1=yes，2=no）'], null);
  assert.equal(resSoloEdad.registro['ebv_dna（1=yes，2=no）'], null);
  assert.equal(resSoloEdad.registro['wbc_cycle1'], null);

  // 10. weight_loss: positivo inespecífico ("2 kg") -> null; >10% en 6 meses -> 1; negativo -> 2
  const resPesoInespecifico = parsearPaginasPdfNeutropenia(pkg, [
    { pagina: 1, lineas: ['Refiere pérdida de peso de 2 kg en el último mes.'] },
  ]);
  assert.equal(resPesoInespecifico.registro['weight_loss'], null);
  assert.ok(
    resPesoInespecifico.filas.find((f) => f.nombre === 'weight_loss')?.motivoFaltante?.includes('10')
  );

  const resPesoCuant = parsearPaginasPdfNeutropenia(pkg, [
    { pagina: 1, lineas: ['Presentó pérdida involuntaria de peso >10 % en los últimos 6 meses.'] },
  ]);
  assert.equal(resPesoCuant.registro['weight_loss'], 1);

  // 11. Antecedentes familiares de diabetes no contaminan diabetes del paciente
  const resFamilia = parsearPaginasPdfNeutropenia(pkg, [
    { pagina: 1, lineas: ['Antecedentes familiares: madre con diabetes mellitus, niega diabetes en padre.'] },
  ]);
  assert.equal(resFamilia.registro['diabetes（1=yes，2=no）'], null);

  // 12. ebv_dna no estudiado / pendiente -> null (NA=not tested), jamás 2
  const resEbvNA = parsearPaginasPdfNeutropenia(pkg, [
    { pagina: 1, lineas: ['ADN de EBV no estudiado; resultado de EBV pendiente.'] },
  ]);
  assert.equal(resEbvNA.registro['ebv_dna（1=yes，2=no）'], null);
  assert.ok(
    resEbvNA.filas.find((f) => f.nombre === 'ebv_dna（1=yes，2=no）')?.motivoFaltante?.includes('NA')
  );

  // 13. Cláusulas condicionales / signos de alarma / riesgo futuro -> null
  const resCondicional = parsearPaginasPdfNeutropenia(pkg, [
    {
      pagina: 1,
      lineas: [
        'Signos de alarma: acudir a urgencias si presenta fiebre > 38 °C.',
        'Alto riesgo futuro de infección en próximos ciclos.',
      ],
    },
  ]);
  assert.equal(resCondicional.registro['fever>38℃'], null);
  assert.equal(resCondicional.registro['infection_cycle1（1=yes，2=no）'], null);

  // 14. Conflicto narrativo en LDH -> detectado sin elegir arbitrariamente
  const resConfLdh = parsearPaginasPdfNeutropenia(pkg, [
    { pagina: 1, lineas: ['LDH: 420 U/L.'] },
    { pagina: 2, lineas: ['LDH basal 810 U/L.'] },
  ]);
  assert.equal(resConfLdh.conflictosCount, 1);
  assert.equal(resConfLdh.filas[8].estado, 'conflicto');
  assert.equal(resConfLdh.puedeRevisarYUsar, false);

  // 15. Laboratorios de ciclo 4 / otros ciclos NO deben llenar *_cycle1
  const resCiclo4 = parsearPaginasPdfNeutropenia(pkg, [
    {
      pagina: 1,
      lineas: [
        'LABORATORIOS - CICLO 4',
        'Hemoglobina | 85 | g/L',
        'Durante el cuarto ciclo presentó ANC nadir de 0,3 x10^9/L e infección.',
      ],
    },
  ]);
  assert.equal(resCiclo4.registro['hgb_cycle1'], null);
  assert.equal(resCiclo4.registro['anc_nadir_cycle1'], null);
  assert.equal(resCiclo4.registro['infection_cycle1（1=yes，2=no）'], null);
  assert.match(
    resCiclo4.filas.find((f) => f.nombre === 'hgb_cycle1')?.motivoFaltante ?? '',
    /primer ciclo|ciclo 1/i
  );

  // 16. Coma decimal, conversiones explícitas de unidades y rechazo de laboratorio sin unidad
  const convBytes = generarPdfDesdeLineasBytes([
    'LABORATORIOS - PRIMER CICLO',
    'Hemoglobina: 9 g/dL. ANC nadir: 100 células/microlitro. Beta-2 microglobulina: 3 mg/L.',
    'PCR: 4,5 mg/dL. Albumina: 3,2 g/dL.',
    'Leucocitos: 2,5',
  ]);
  const paginasConv = await extraerPaginasDesdeBytesPdf(convBytes);
  const resConv = parsearPaginasPdfNeutropenia(pkg, paginasConv);
  assert.equal(resConv.registro['hgb_cycle1'], 90);
  assert.equal(resConv.registro['anc_nadir_cycle1'], 0.1);
  assert.equal(resConv.registro['anc_below_0.5_cycle1（1=yes，2=no）'], 1); // derivado de 0.1 < 0.5
  assert.equal(resConv.registro['beta2_microglobulin_cycle1'], 3000);
  assert.equal(resConv.registro['crp_cycle1'], 45);
  assert.equal(resConv.registro['alb_cycle1'], 32);
  assert.equal(resConv.registro['wbc_cycle1'], null); // sin unidad explícita

  // 17. Ceros explícitos preservados (ECOG 0, IPI 0)
  const resCeros = parsearPaginasPdfNeutropenia(pkg, [
    { pagina: 1, lineas: ['Paciente con ECOG: 0 e IPI: 0 (Low risk).'] },
  ]);
  assert.equal(resCeros.registro['ecog'], 0);
  assert.equal(resCeros.registro['ipi_score'], 0);
  assert.equal(resCeros.registro['ipi_risk'], 'Low risk');

  // 18. Continuación multipágina de tabla Ciclo 1 + sinónimos/abreviaturas reordenadas + bulky < 5cm
  const resSin = parsearPaginasPdfNeutropenia(pkg, [
    {
      pagina: 1,
      lineas: [
        'Sexo femenino, 62 años de edad. Linfoma DLBCL estadio IIE.',
        'Presenta diaforesis nocturna y conglomerado tumoral bulky 4,5 cm. Infiltración de médula ósea ausente.',
        'LABORATORIOS - PRIMER CICLO',
        'Hb | 11,5 | g/dL',
      ],
    },
    {
      pagina: 2,
      lineas: [
        'TGO | 28 | U/L',
        'TGP | 34 | U/L',
        'B2M | 2,4 | mg/L',
      ],
    },
  ]);
  assert.equal(resSin.registro['gender（1=male，2=female）'], 2);
  assert.equal(resSin.registro['age'], 62);
  assert.equal(resSin.registro['ann_arbor_stage'], 'IIE');
  assert.equal(resSin.registro['night_sweats'], 1);
  assert.equal(resSin.registro['bulky_disease（1=yes，2=no）'], 2);
  assert.equal(resSin.registro['bone_marrow_involvement'], 2);
  assert.equal(resSin.registro['hgb_cycle1'], 115);
  assert.equal(resSin.registro['ast_cycle1'], 28);
  assert.equal(resSin.registro['alt_cycle1'], 34);
  assert.equal(resSin.registro['beta2_microglobulin_cycle1'], 2400);

  // 19. Diabetes no debe marcarse 1 por menciones no concluyentes (desconocida, tamizaje, descartar, etc.)
  const casosDiabNull = [
    'Diabetes: desconocida.',
    'Diabetes no estudiada.',
    'Descartar diabetes mellitus.',
    'Sin información sobre diabetes.',
    'Tamizaje para diabetes.',
  ];
  for (const lineaDiab of casosDiabNull) {
    const r = parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: [lineaDiab] }]);
    assert.equal(r.registro['diabetes（1=yes，2=no）'], null, `Se esperaba null en: ${lineaDiab}`);
    assert.ok(
      r.filas.find((f) => f.nombre.startsWith('diabetes'))?.motivoFaltante,
      `Falta motivoFaltante en: ${lineaDiab}`
    );
  }
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Antecedente personal de diabetes mellitus tipo 2.'] }])
      .registro['diabetes（1=yes，2=no）'],
    1
  );
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Diabetes: no.'] }])
      .registro['diabetes（1=yes，2=no）'],
    2
  );

  // 20. Respuesta pospuesta en fiebre >38 °C y otros binarios (sí / no / desconocida)
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Fiebre >38 °C: no.'] }]).registro['fever>38℃'],
    2
  );
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Fiebre >38 ℃: sí.'] }]).registro['fever>38℃'],
    1
  );
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Fiebre >38 °C: desconocida.'] }]).registro['fever>38℃'],
    null
  );
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Compromiso de médula ósea: negativo.'] }])
      .registro['bone_marrow_involvement'],
    2
  );
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Compromiso de médula ósea: desconocido.'] }])
      .registro['bone_marrow_involvement'],
    null
  );
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Enfermedad voluminosa bulky: pendiente.'] }])
      .registro['bulky_disease（1=yes，2=no）'],
    null
  );

  // 21. weight_loss estricto >10% en 6 meses (no aceptar 10% exacto, >=10% ambiguo ni sin periodo)
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Pérdida de peso del 10% en 6 meses.'] }])
      .registro['weight_loss'],
    null
  );
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Pérdida de peso >= 10% en 6 meses.'] }])
      .registro['weight_loss'],
    null
  );
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Pérdida de peso del 12%.'] }])
      .registro['weight_loss'],
    null
  );
  assert.equal(
    parsearPaginasPdfNeutropenia(pkg, [{ pagina: 1, lineas: ['Pérdida de peso del 12% en 6 meses.'] }])
      .registro['weight_loss'],
    1
  );

  console.log(
    JSON.stringify({
      ok: true,
      testsPassed: 21,
      demoPages: paginasDemo.length,
      demoDiff: diffDemo,
      regressionScore: Number(scoreReg.toFixed(12)),
    })
  );
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

