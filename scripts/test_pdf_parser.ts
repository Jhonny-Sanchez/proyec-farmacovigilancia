/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { puntuar } from '../src/lib/motor_neutropenia.mjs';
import type { PaqueteModeloNeutropenia } from '../src/lib/motor_neutropenia_types';
import {
  generarPdfFicticioBytes,
  MENSAJE_PDF_SIN_TEXTO_OCR,
  parsearPaginasPdfNeutropenia,
  reconstruirLineasDeItemsPdf,
  type ItemTextoPdfMin,
  type PaginaLineasPdf,
} from '../src/lib/pdfNeutropeniaParser';

const pkg = JSON.parse(
  readFileSync('./public/modelo_web_neutropenia.json', 'utf8')
) as PaqueteModeloNeutropenia;

async function runTests() {
  // 1. PDF demo end-to-end: jsPDF -> bytes -> pdfjs-dist -> parser -> puntuar
  const pdfBytes = generarPdfFicticioBytes(pkg);
  assert.ok(pdfBytes.byteLength > 500, 'El PDF generado debe tener contenido válido');

  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0), verbosity: 0 });
  const pdfDoc = await loadingTask.promise;
  const paginasDemo: PaginaLineasPdf[] = [];
  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const tc = await page.getTextContent();
    paginasDemo.push({
      pagina: p,
      lineas: reconstruirLineasDeItemsPdf(tc.items as ItemTextoPdfMin[]),
    });
  }
  await pdfDoc.cleanup();
  await loadingTask.destroy();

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

  // 6. Categoría inválida y tipo inválido (string "1" en lugar de número 1, texto en campo numérico)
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

  console.log(
    JSON.stringify({
      ok: true,
      testsPassed: 7,
      demoPages: paginasDemo.length,
      demoDiff: diffDemo,
    })
  );
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
