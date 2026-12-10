/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ValorEntradaNeutropenia = number | string | null;

export type RegistroEntradaNeutropenia = Record<string, ValorEntradaNeutropenia>;

export interface PreprocesadorNeutropenia {
  numeric: string[];
  categorical: string[];
  medians: number[];
  means: number[];
  scales: number[];
  modes: Array<string | number>;
  categories: Array<Array<string | number>>;
}

export interface CapaRedNeutropenia {
  activation: 'relu' | 'sigmoid';
  kernel: number[][];
  bias: number[];
}

export interface VectorPruebaNeutropenia {
  input: RegistroEntradaNeutropenia;
  transformed: number[];
  keras_score: number;
}

export interface PaqueteModeloNeutropenia {
  format: string;
  purpose: string;
  clinical_use: boolean;
  output: string;
  historical_threshold: number;
  input_columns: string[];
  input_dimension: number;
  preprocessor: PreprocesadorNeutropenia;
  layers: CapaRedNeutropenia[];
  source_sha256?: Record<string, string>;
  versions?: Record<string, string>;
  validation: {
    passed: boolean;
    kind: string;
    count: number;
    tolerance: number;
    max_abs_error?: number;
    clinical_validation: boolean;
  };
  test_vectors: VectorPruebaNeutropenia[];
}

export interface ResultadoVerificacionPaquete {
  casos: number;
  errorMaximo: number;
}
