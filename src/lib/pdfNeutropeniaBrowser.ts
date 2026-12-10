/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PaqueteModeloNeutropenia } from './motor_neutropenia_types';
import {
  parsearPaginasPdfNeutropenia,
  reconstruirLineasDeItemsPdf,
  type ItemTextoPdfMin,
  type PaginaLineasPdf,
  type ResultadoExtraccionPdf,
} from './pdfNeutropeniaParser';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * Extrae texto real de todas las páginas de un archivo PDF en el navegador usando pdfjs-dist
 * (worker empaquetado con Vite) sin enviar el archivo a servicios externos ni guardarlo.
 */
export async function extraerYParsearArchivoPdf(
  archivo: File,
  paquete: PaqueteModeloNeutropenia
): Promise<ResultadoExtraccionPdf> {
  const buffer = await archivo.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  const tareaCarga = pdfjsLib.getDocument({ data: bytes.slice(0) });
  const pdf = await tareaCarga.promise;

  try {
    const paginas: PaginaLineasPdf[] = [];

    for (let numPagina = 1; numPagina <= pdf.numPages; numPagina++) {
      const pagina = await pdf.getPage(numPagina);
      const contenido = await pagina.getTextContent();
      const lineas = reconstruirLineasDeItemsPdf(contenido.items as ItemTextoPdfMin[]);
      paginas.push({
        pagina: numPagina,
        lineas,
      });
    }

    return parsearPaginasPdfNeutropenia(paquete, paginas);
  } finally {
    await pdf.cleanup();
    await tareaCarga.destroy();
  }
}
