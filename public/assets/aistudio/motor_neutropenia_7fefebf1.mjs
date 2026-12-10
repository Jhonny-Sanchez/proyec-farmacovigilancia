// Motor local del experimento academico. No es una probabilidad clinica calibrada.
export function preprocesar(paquete, registro) {
  const pp = paquete.preprocessor;
  for (const nombre of paquete.input_columns) {
    if (!Object.prototype.hasOwnProperty.call(registro, nombre)) {
      throw new Error("Falta el campo: " + nombre + ". Use null si el dato esta ausente.");
    }
  }
  const faltante = valor => valor === null || valor === undefined;
  const salida = pp.numeric.map((campo, i) => {
    const valor = registro[campo];
    if (!faltante(valor) && (typeof valor !== "number" || !Number.isFinite(valor))) {
      throw new Error("Valor numerico invalido: " + campo);
    }
    const x = faltante(valor) ? pp.medians[i] : valor;
    return (x - pp.means[i]) / pp.scales[i];
  });
  pp.categorical.forEach((campo, i) => {
    const x = faltante(registro[campo]) ? pp.modes[i] : registro[campo];
    if (!pp.categories[i].includes(x)) throw new Error("Categoria desconocida: " + campo);
    for (const categoria of pp.categories[i]) salida.push(x === categoria ? 1 : 0);
  });
  if (salida.length !== paquete.input_dimension || !salida.every(Number.isFinite)) {
    throw new Error("Dimension o valores de preprocesamiento invalidos.");
  }
  return salida;
}
export function puntuar(paquete, registro) {
  let x = preprocesar(paquete, registro);
  for (const capa of paquete.layers) {
    if (capa.kernel.length !== x.length || capa.bias.length !== capa.kernel[0]?.length) {
      throw new Error("Pesos incompatibles.");
    }
    x = capa.bias.map((b, j) => {
      const z = x.reduce((s, valor, i) => s + valor * capa.kernel[i][j], b);
      if (capa.activation === "relu") return Math.max(0, z);
      if (capa.activation === "sigmoid") return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
      throw new Error("Activacion no compatible.");
    });
  }
  if (x.length !== 1 || !Number.isFinite(x[0])) throw new Error("Salida invalida.");
  return x[0];
}
export function verificarPaquete(paquete) {
  if (paquete.format !== "farmaco-neutropenia-web-v1" || !paquete.validation?.passed) {
    throw new Error("Paquete sin verificacion de conversion.");
  }
  let errorMaximo = 0;
  for (const prueba of paquete.test_vectors) {
    const v = preprocesar(paquete, prueba.input);
    if (v.some((x, i) => Math.abs(x - prueba.transformed[i]) > 1e-8)) {
      throw new Error("El preprocesamiento no reproduce la referencia.");
    }
    const error = Math.abs(puntuar(paquete, prueba.input) - prueba.keras_score);
    errorMaximo = Math.max(errorMaximo, error);
    if (error > paquete.validation.tolerance) throw new Error("La inferencia no reproduce Keras.");
  }
  if (!paquete.test_vectors.length) throw new Error("No hay pruebas de referencia.");
  return { casos: paquete.test_vectors.length, errorMaximo };
}
