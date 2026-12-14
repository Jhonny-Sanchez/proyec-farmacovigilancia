/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface DescripcionParametroIA {
  etiquetaEs: string;
  unidadEs: string;
  ayudaEs: string;
  categoriasEs?: Record<string, string>;
}

function normalizarNombreColumna(nombre: string): string {
  return nombre
    .normalize('NFKC')
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim()
    .toLowerCase();
}

const CATALOGO_BINARIO_SI_NO: Record<string, string> = {
  '1': '1 — Sí',
  '2': '2 — No',
};

const CATALOGO_PARAMETROS_BASE: Record<string, DescripcionParametroIA> = {
  gender: {
    etiquetaEs: 'Sexo biológico',
    unidadEs: '1 = Masculino · 2 = Femenino',
    ayudaEs: 'Codificación del conjunto de datos: 1 masculino, 2 femenino.',
    categoriasEs: {
      '1': '1 — Masculino',
      '2': '2 — Femenino',
    },
  },
  diabetes: {
    etiquetaEs: 'Antecedente de diabetes',
    unidadEs: '1 = Sí · 2 = No',
    ayudaEs: 'Antecedente diagnóstico de diabetes mellitus en el paciente.',
    categoriasEs: CATALOGO_BINARIO_SI_NO,
  },
  'fever>38℃': {
    etiquetaEs: 'Fiebre mayor a 38 °C',
    unidadEs: '1 = Sí · 2 = No',
    ayudaEs: 'Presencia de fiebre superior a 38 °C (1 = Sí, 2 = No).',
    categoriasEs: CATALOGO_BINARIO_SI_NO,
  },
  night_sweats: {
    etiquetaEs: 'Sudoración nocturna',
    unidadEs: '1 = Sí · 2 = No',
    ayudaEs: 'Presencia de sudoración nocturna significativa (1 = Sí, 2 = No).',
    categoriasEs: CATALOGO_BINARIO_SI_NO,
  },
  weight_loss: {
    etiquetaEs: 'Pérdida de peso (> 10 % en 6 meses)',
    unidadEs: '1 = Sí · 2 = No',
    ayudaEs: 'Pérdida involuntaria de peso superior al 10 % en los últimos 6 meses (1 = Sí, 2 = No).',
    categoriasEs: CATALOGO_BINARIO_SI_NO,
  },
  ann_arbor_stage: {
    etiquetaEs: 'Estadio Ann Arbor',
    unidadEs: 'Clasificación clínica',
    ayudaEs: 'Estadio clínico de extensión del linfoma según Ann Arbor.',
    categoriasEs: {
      'IE ': 'Estadio IE (categoría técnica con espacio final)',
    },
  },
  age: {
    etiquetaEs: 'Edad',
    unidadEs: 'años',
    ayudaEs: 'Edad del paciente en años cumplidos.',
  },
  ecog: {
    etiquetaEs: 'Escala funcional ECOG',
    unidadEs: '0 a 5 puntos',
    ayudaEs: 'Estado funcional según escala ECOG (0 a 5).',
  },
  ldh: {
    etiquetaEs: 'Lactato deshidrogenasa (LDH basal)',
    unidadEs: 'U/L',
    ayudaEs: 'Valor basal de lactato deshidrogenasa sérica en unidades por litro.',
  },
  bone_marrow_involvement: {
    etiquetaEs: 'Compromiso de médula ósea',
    unidadEs: '1 = Sí · 2 = No',
    ayudaEs: 'Infiltración o compromiso confirmado en médula ósea (1 = Sí, 2 = No).',
    categoriasEs: CATALOGO_BINARIO_SI_NO,
  },
  ipi_score: {
    etiquetaEs: 'Puntaje IPI',
    unidadEs: '0 a 5 puntos',
    ayudaEs: 'Índice Pronóstico Internacional (0 a 5).',
  },
  ipi_risk: {
    etiquetaEs: 'Categoría de riesgo IPI',
    unidadEs: 'Nivel de riesgo',
    ayudaEs: 'Estrato de riesgo del Índice Pronóstico Internacional.',
    categoriasEs: {
      'High risk': 'Riesgo alto',
      'High-intermediate risk': 'Riesgo intermedio-alto',
      'Low-intermediate risk': 'Riesgo intermedio-bajo',
      'Low risk': 'Riesgo bajo',
      '低中危': 'Riesgo intermedio-bajo (etiqueta adicional)',
      '高中危': 'Riesgo intermedio-alto (etiqueta adicional)',
    },
  },
  rbc_cycle1: {
    etiquetaEs: 'Hematíes / glóbulos rojos (ciclo 1)',
    unidadEs: '× 10¹²/L',
    ayudaEs: 'Recuento eritrocitario en el nadir del primer ciclo.',
  },
  wbc_cycle1: {
    etiquetaEs: 'Leucocitos totales (ciclo 1)',
    unidadEs: '× 10⁹/L',
    ayudaEs: 'Recuento de glóbulos blancos en el nadir del primer ciclo.',
  },
  plt_cycle1: {
    etiquetaEs: 'Plaquetas (ciclo 1)',
    unidadEs: '× 10⁹/L',
    ayudaEs: 'Recuento plaquetario en el nadir del primer ciclo.',
  },
  hgb_cycle1: {
    etiquetaEs: 'Hemoglobina (ciclo 1)',
    unidadEs: 'g/L',
    ayudaEs: 'Concentración de hemoglobina en gramos por litro (1 g/dL = 10 g/L).',
  },
  anc_nadir_cycle1: {
    etiquetaEs: 'Neutrófilos absolutos — nadir (ciclo 1)',
    unidadEs: '× 10⁹/L',
    ayudaEs: 'Recuento absoluto de neutrófilos (ANC) más bajo registrado en el ciclo 1.',
  },
  'anc_below_0.5_cycle1': {
    etiquetaEs: 'Neutrófilos < 0,5 × 10⁹/L (ciclo 1)',
    unidadEs: '1 = Sí · 2 = No',
    ayudaEs: 'Indica si el ANC descendió por debajo de 0,5 × 10⁹/L en el ciclo 1.',
    categoriasEs: CATALOGO_BINARIO_SI_NO,
  },
  infection_cycle1: {
    etiquetaEs: 'Infección en ciclo 1',
    unidadEs: '1 = Sí · 2 = No',
    ayudaEs: 'Presencia de infección documentada durante el primer ciclo.',
    categoriasEs: CATALOGO_BINARIO_SI_NO,
  },
  crp_cycle1: {
    etiquetaEs: 'Proteína C reactiva — PCR (ciclo 1)',
    unidadEs: 'mg/L',
    ayudaEs: 'Concentración sérica de proteína C reactiva en miligramos por litro.',
  },
  alb_cycle1: {
    etiquetaEs: 'Albúmina sérica (ciclo 1)',
    unidadEs: 'g/L',
    ayudaEs: 'Albúmina en gramos por litro (1 g/dL = 10 g/L).',
  },
  ast_cycle1: {
    etiquetaEs: 'Transaminasa AST / TGO (ciclo 1)',
    unidadEs: 'U/L',
    ayudaEs: 'Aspartato aminotransferasa en unidades por litro.',
  },
  alt_cycle1: {
    etiquetaEs: 'Transaminasa ALT / TGP (ciclo 1)',
    unidadEs: 'U/L',
    ayudaEs: 'Alanina aminotransferasa en unidades por litro.',
  },
  beta2_microglobulin_cycle1: {
    etiquetaEs: 'Beta-2 microglobulina (ciclo 1)',
    unidadEs: 'ng/mL (1 µg/L = 1 ng/mL)',
    ayudaEs: 'Concentración de beta-2 microglobulina en ng/mL o µg/L.',
  },
  bulky_disease: {
    etiquetaEs: 'Enfermedad ganglionar voluminosa (≥ 5 cm)',
    unidadEs: '1 = Sí · 2 = No',
    ayudaEs: 'Presencia de masa tumoral voluminosa igual o mayor a 5 cm.',
    categoriasEs: CATALOGO_BINARIO_SI_NO,
  },
  ebv_dna: {
    etiquetaEs: 'ADN del virus Epstein-Barr (EBV)',
    unidadEs: '1 = Positivo · 2 = Negativo',
    ayudaEs: 'Resultado de ADN de EBV (si no fue estudiado, dejar sin dato).',
    categoriasEs: {
      '1': '1 — Positivo',
      '2': '2 — Negativo',
    },
  },
};

export function obtenerDescripcionParametroEs(nombreColumna: string): DescripcionParametroIA {
  const claveExacta = CATALOGO_PARAMETROS_BASE[nombreColumna];
  if (claveExacta) return claveExacta;

  const normalizado = normalizarNombreColumna(nombreColumna);
  if (CATALOGO_PARAMETROS_BASE[normalizado]) {
    return CATALOGO_PARAMETROS_BASE[normalizado];
  }

  return {
    etiquetaEs: nombreColumna,
    unidadEs: 'Parámetro del modelo',
    ayudaEs: 'Variable requerida por el modelo experimental.',
  };
}

export function traducirValorParametroEs(
  nombreColumna: string,
  valor: string | number
): string {
  const desc = obtenerDescripcionParametroEs(nombreColumna);
  const clave = String(valor);
  if (desc.categoriasEs && desc.categoriasEs[clave]) {
    return desc.categoriasEs[clave];
  }
  const normalizado = normalizarNombreColumna(nombreColumna);
  if (normalizado === 'ann_arbor_stage') {
    return valor === 'IE ' ? 'Estadio IE (con espacio técnico)' : `Estadio ${clave}`;
  }
  return clave;
}
