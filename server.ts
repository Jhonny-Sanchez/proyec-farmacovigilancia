import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type ProveedorIAId = 'gemini' | 'openai' | 'anthropic' | 'deepseek' | 'compatible';

interface DefinicionProveedorIA {
  id: ProveedorIAId;
  nombre: string;
  empresa: string;
  modeloPorDefecto: string;
  variableSecreto: string;
  variablesOpcionales: string[];
  descripcionEs: string;
}

const PROVEEDORES_IA: readonly DefinicionProveedorIA[] = [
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
] as const;

interface CampoImputadoEntrada {
  nombre: string;
  tipoImputacion: 'mediana' | 'moda';
}

interface SolicitudInterpretarExperimento {
  proveedor: ProveedorIAId;
  modeloOpcional?: string;
  puntaje: number;
  umbralReferencia?: number;
  camposIngresados: number;
  totalCampos: number;
  camposImputados?: CampoImputadoEntrada[];
  origen?: 'manual' | 'test_vector' | 'pdf_sintetico';
}

function esProveedorValido(valor: unknown): valor is ProveedorIAId {
  return (
    valor === 'gemini' ||
    valor === 'openai' ||
    valor === 'anthropic' ||
    valor === 'deepseek' ||
    valor === 'compatible'
  );
}

function validarUrlExternaSegura(urlTexto: string): string | null {
  try {
    const parsed = new URL(urlTexto.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

const SUPABASE_BASE_URL_PROXY = (() => {
  const envUrl = process.env.VITE_SUPABASE_URL?.trim() || '';
  const esPlaceholder =
    !envUrl || /tu_proyecto|your[_-]|placeholder|example\.com/i.test(envUrl);
  const raw = esPlaceholder ? 'https://nwwtvuptqxphcprzaueb.supabase.co' : envUrl;
  const normalizada = raw
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  const segura = validarUrlExternaSegura(normalizada);
  if (!segura) return null;
  try {
    return new URL(segura).hostname.includes('_')
      ? 'https://nwwtvuptqxphcprzaueb.supabase.co'
      : segura;
  } catch {
    return 'https://nwwtvuptqxphcprzaueb.supabase.co';
  }
})();

const CABECERAS_PROXY_SUPABASE_ENTRADA = new Set([
  'apikey',
  'authorization',
  'content-type',
  'prefer',
  'range',
  'accept',
  'accept-profile',
  'content-profile',
  'x-client-info',
  'x-upsert',
]);

const CABECERAS_PROXY_SUPABASE_SALIDA = [
  'content-type',
  'content-range',
  'content-disposition',
  'cache-control',
] as const;

async function manejarProxySupabase(req: Request, res: Response) {
  res.setHeader('x-supabase-proxy', '1');

  if (!SUPABASE_BASE_URL_PROXY) {
    res.status(503).json({ error: 'URL de Supabase no configurada o inválida en el servidor.' });
    return;
  }

  const metodo = req.method.toUpperCase();
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(metodo)) {
    res.status(405).json({ error: 'Método HTTP no permitido.' });
    return;
  }

  const rutaConQuery = req.url || '/';
  const [soloRuta] = rutaConQuery.split('?');
  if (
    !/^\/(rest|storage|auth)\/v1(\/|$)/.test(soloRuta) ||
    soloRuta.includes('..') ||
    soloRuta.includes('\\') ||
    soloRuta.includes('@') ||
    soloRuta.includes('//')
  ) {
    res.status(400).json({ error: 'Ruta de Supabase no permitida.' });
    return;
  }

  let destino: URL;
  try {
    destino = new URL(rutaConQuery, `${SUPABASE_BASE_URL_PROXY}/`);
    if (destino.origin !== new URL(SUPABASE_BASE_URL_PROXY).origin) {
      res.status(400).json({ error: 'Destino fuera del origen de Supabase.' });
      return;
    }
  } catch {
    res.status(400).json({ error: 'Ruta de solicitud inválida.' });
    return;
  }

  const cabecerasReenvio = new Headers();
  for (const [clave, valor] of Object.entries(req.headers)) {
    const k = clave.toLowerCase();
    if (!CABECERAS_PROXY_SUPABASE_ENTRADA.has(k) || valor === undefined) continue;
    cabecerasReenvio.set(k, Array.isArray(valor) ? valor.join(', ') : valor);
  }

  try {
    const tieneCuerpo = !['GET', 'HEAD', 'OPTIONS'].includes(metodo);
    const cuerpoBuffer =
      tieneCuerpo && Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : undefined;

    const upstream = await fetch(destino.toString(), {
      method: metodo,
      headers: cabecerasReenvio,
      body: cuerpoBuffer ? new Uint8Array(cuerpoBuffer) : undefined,
    });

    res.status(upstream.status);
    for (const nombreCab of CABECERAS_PROXY_SUPABASE_SALIDA) {
      const v = upstream.headers.get(nombreCab);
      if (v) res.setHeader(nombreCab, v);
    }

    if (metodo === 'HEAD') {
      res.end();
      return;
    }

    const bytes = Buffer.from(await upstream.arrayBuffer());
    res.send(bytes);
  } catch {
    res.status(502).json({
      error: 'No se pudo contactar a Supabase desde el servidor proxy.',
    });
  }
}

function validarSolicitud(
  body: unknown
): { ok: true; datos: SolicitudInterpretarExperimento } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'El cuerpo de la solicitud debe ser un objeto JSON válido.' };
  }

  const raw = body as Record<string, unknown>;

  const proveedor: ProveedorIAId =
    raw.proveedor === undefined ? 'gemini' : esProveedorValido(raw.proveedor) ? raw.proveedor : 'gemini';
  if (raw.proveedor !== undefined && !esProveedorValido(raw.proveedor)) {
    return { ok: false, error: 'El proveedor de IA seleccionado no es válido.' };
  }

  let modeloOpcional: string | undefined;
  if (raw.modeloOpcional !== undefined && raw.modeloOpcional !== '') {
    if (
      typeof raw.modeloOpcional !== 'string' ||
      !/^[a-zA-Z0-9._:/-]{2,80}$/.test(raw.modeloOpcional.trim())
    ) {
      return {
        ok: false,
        error: 'El nombre de modelo opcional contiene caracteres inválidos.',
      };
    }
    modeloOpcional = raw.modeloOpcional.trim();
  }

  const puntaje = raw.puntaje;
  if (typeof puntaje !== 'number' || !Number.isFinite(puntaje) || puntaje < 0 || puntaje > 1) {
    return { ok: false, error: 'El campo "puntaje" debe ser un número finito entre 0 y 1.' };
  }

  const umbralReferencia =
    raw.umbralReferencia === undefined ? 0.5 : raw.umbralReferencia;
  if (
    typeof umbralReferencia !== 'number' ||
    !Number.isFinite(umbralReferencia) ||
    umbralReferencia < 0 ||
    umbralReferencia > 1
  ) {
    return {
      ok: false,
      error: 'El campo "umbralReferencia" debe ser un número finito entre 0 y 1.',
    };
  }

  const camposIngresados = raw.camposIngresados;
  const totalCampos = raw.totalCampos;
  if (
    typeof camposIngresados !== 'number' ||
    !Number.isInteger(camposIngresados) ||
    camposIngresados < 0 ||
    camposIngresados > 26
  ) {
    return { ok: false, error: 'El campo "camposIngresados" debe ser un entero entre 0 y 26.' };
  }

  if (
    typeof totalCampos !== 'number' ||
    !Number.isInteger(totalCampos) ||
    totalCampos < 1 ||
    totalCampos > 26
  ) {
    return { ok: false, error: 'El campo "totalCampos" debe ser un entero entre 1 y 26.' };
  }

  const origenPermitido =
    raw.origen === 'manual' || raw.origen === 'test_vector' || raw.origen === 'pdf_sintetico'
      ? raw.origen
      : 'manual';

  const camposImputados: CampoImputadoEntrada[] = [];
  if (raw.camposImputados !== undefined) {
    if (!Array.isArray(raw.camposImputados) || raw.camposImputados.length > 26) {
      return {
        ok: false,
        error: 'El campo "camposImputados" debe ser un arreglo de máximo 26 elementos.',
      };
    }
    for (const item of raw.camposImputados) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return { ok: false, error: 'Formato inválido en "camposImputados".' };
      }
      const entry = item as Record<string, unknown>;
      if (
        typeof entry.nombre !== 'string' ||
        !/^[a-zA-Z0-9_.\u4e00-\u9fff℃（）=，<>-]{1,80}$/.test(entry.nombre) ||
        (entry.tipoImputacion !== 'mediana' && entry.tipoImputacion !== 'moda')
      ) {
        return {
          ok: false,
          error: 'Cada elemento de "camposImputados" debe incluir nombre técnico y tipo de imputación válido.',
        };
      }
      camposImputados.push({
        nombre: entry.nombre,
        tipoImputacion: entry.tipoImputacion,
      });
    }
  }

  return {
    ok: true,
    datos: {
      proveedor,
      modeloOpcional,
      puntaje,
      umbralReferencia,
      camposIngresados,
      totalCampos,
      camposImputados,
      origen: origenPermitido,
    },
  };
}

const INSTRUCCION_SISTEMA_ES =
  'Eres un asistente académico de bioestadística y farmacovigilancia. Respondes únicamente con explicaciones educativas claras en español sobre métricas de modelos experimentales y el efecto de la imputación. Nunca inventas datos clínicos ni emites indicaciones terapéuticas.';

async function consultarGemini(
  apiKey: string,
  modelo: string,
  prompt: string
): Promise<string> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  const response = await ai.models.generateContent({
    model: modelo,
    contents: prompt,
    config: {
      systemInstruction: INSTRUCCION_SISTEMA_ES,
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.LOW,
      },
    },
  });
  return response.text?.trim() ?? '';
}

async function consultarChatCompletions(
  endpointUrl: string,
  apiKey: string,
  modelo: string,
  prompt: string
): Promise<string> {
  const resp = await fetch(endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: modelo,
      messages: [
        { role: 'system', content: INSTRUCCION_SISTEMA_ES },
        { role: 'user', content: prompt },
      ],
      max_tokens: 350,
    }),
  });

  const payload = (await resp.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  } | null;

  if (!resp.ok) {
    const err = new Error(payload?.error?.message || `Error HTTP ${resp.status}`) as Error & {
      status?: number;
    };
    err.status = resp.status;
    throw err;
  }

  return payload?.choices?.[0]?.message?.content?.trim() ?? '';
}

async function consultarAnthropic(
  apiKey: string,
  modelo: string,
  prompt: string
): Promise<string> {
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: modelo,
      max_tokens: 350,
      system: INSTRUCCION_SISTEMA_ES,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  const payload = (await resp.json().catch(() => null)) as {
    content?: Array<{ type?: string; text?: string }>;
    error?: { message?: string };
  } | null;

  if (!resp.ok) {
    const err = new Error(payload?.error?.message || `Error HTTP ${resp.status}`) as Error & {
      status?: number;
    };
    err.status = resp.status;
    throw err;
  }

  const bloqueTexto = payload?.content?.find((c) => c.type === 'text')?.text;
  return bloqueTexto?.trim() ?? '';
}

async function ejecutarConsultaProveedorIA(
  definicion: DefinicionProveedorIA,
  apiKey: string,
  modeloOpcional: string | undefined,
  prompt: string
): Promise<{ modeloUsado: string; texto: string }> {
  let modeloUsado = modeloOpcional || definicion.modeloPorDefecto;
  let texto = '';

  if (definicion.id === 'gemini') {
    texto = await consultarGemini(apiKey, modeloUsado, prompt);
  } else if (definicion.id === 'openai') {
    modeloUsado =
      modeloOpcional || process.env.OPENAI_MODEL?.trim() || definicion.modeloPorDefecto;
    texto = await consultarChatCompletions(
      'https://api.openai.com/v1/chat/completions',
      apiKey,
      modeloUsado,
      prompt
    );
  } else if (definicion.id === 'deepseek') {
    modeloUsado =
      modeloOpcional || process.env.DEEPSEEK_MODEL?.trim() || definicion.modeloPorDefecto;
    texto = await consultarChatCompletions(
      'https://api.deepseek.com/chat/completions',
      apiKey,
      modeloUsado,
      prompt
    );
  } else if (definicion.id === 'anthropic') {
    modeloUsado =
      modeloOpcional || process.env.ANTHROPIC_MODEL?.trim() || definicion.modeloPorDefecto;
    texto = await consultarAnthropic(apiKey, modeloUsado, prompt);
  } else {
    const baseUrlRaw = process.env.AI_COMPATIBLE_BASE_URL?.trim();
    const baseUrlSegura = baseUrlRaw ? validarUrlExternaSegura(baseUrlRaw) : null;
    if (!baseUrlSegura) {
      const err = new Error(
        'Falta configurar AI_COMPATIBLE_BASE_URL con una dirección HTTPS pública válida en Configuración > Secretos.'
      ) as Error & { statusLocal?: number };
      err.statusLocal = 503;
      throw err;
    }
    modeloUsado =
      modeloOpcional || process.env.AI_COMPATIBLE_MODEL?.trim() || definicion.modeloPorDefecto;
    const endpoint = baseUrlSegura.endsWith('/chat/completions')
      ? baseUrlSegura
      : `${baseUrlSegura}/chat/completions`;
    texto = await consultarChatCompletions(endpoint, apiKey, modeloUsado, prompt);
  }

  return { modeloUsado, texto };
}

function responderErrorProveedorIA(
  res: Response,
  definicion: DefinicionProveedorIA,
  err: unknown
) {
  const statusLocal = (err as { statusLocal?: number })?.statusLocal;
  const mensajeRaw = err instanceof Error ? err.message : 'Error al consultar el proveedor.';
  if (statusLocal === 503) {
    res.status(503).json({ error: mensajeRaw });
    return;
  }
  const status = (err as { status?: number })?.status;
  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|PERMISSION_DENIED|invalid_api_key|authentication/i.test(mensajeRaw)
  ) {
    res.status(502).json({
      error: `La clave ${definicion.variableSecreto} de ${definicion.nombre} fue rechazada o no tiene permisos. Verifica el valor configurado en Configuración > Secretos.`,
    });
    return;
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|rate_limit|quota/i.test(mensajeRaw)) {
    res.status(429).json({
      error: `Se alcanzó el límite de cuota en ${definicion.nombre}. Intenta nuevamente en unos segundos.`,
    });
    return;
  }
  res.status(502).json({
    error: `No se pudo contactar a ${definicion.nombre} en este momento.`,
  });
}

async function manejarPruebaProveedor(req: Request, res: Response) {
  const raw =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};

  const proveedor: ProveedorIAId =
    raw.proveedor === undefined ? 'gemini' : esProveedorValido(raw.proveedor) ? raw.proveedor : 'gemini';
  if (raw.proveedor !== undefined && !esProveedorValido(raw.proveedor)) {
    res.status(400).json({ error: 'El proveedor de IA seleccionado no es válido.' });
    return;
  }

  let modeloOpcional: string | undefined;
  if (raw.modeloOpcional !== undefined && raw.modeloOpcional !== '') {
    if (
      typeof raw.modeloOpcional !== 'string' ||
      !/^[a-zA-Z0-9._:/-]{2,80}$/.test(raw.modeloOpcional.trim())
    ) {
      res.status(400).json({ error: 'El nombre de modelo opcional contiene caracteres inválidos.' });
      return;
    }
    modeloOpcional = raw.modeloOpcional.trim();
  }

  const definicion = PROVEEDORES_IA.find((p) => p.id === proveedor)!;
  const apiKey = process.env[definicion.variableSecreto]?.trim();
  if (!apiKey) {
    res.status(503).json({
      error: `La clave ${definicion.variableSecreto} para ${definicion.nombre} no está configurada en el servidor. Agrégala en Configuración > Secretos (Settings > Secrets).`,
    });
    return;
  }

  try {
    const { modeloUsado, texto } = await ejecutarConsultaProveedorIA(
      definicion,
      apiKey,
      modeloOpcional,
      'Responde únicamente con una frase breve en español confirmando que la conexión académica está activa (sin datos clínicos).'
    );
    if (!texto) {
      res.status(502).json({
        error: `El proveedor ${definicion.nombre} devolvió una respuesta vacía al verificar la conexión.`,
      });
      return;
    }
    res.json({
      ok: true,
      proveedor: definicion.nombre,
      modelo: modeloUsado,
      respuesta: texto,
    });
  } catch (err) {
    responderErrorProveedorIA(res, definicion, err);
  }
}

async function manejarInterpretacionIA(req: Request, res: Response) {
  const validacion = validarSolicitud(req.body);
  if ('error' in validacion) {
    res.status(400).json({ error: validacion.error });
    return;
  }

  const {
    proveedor,
    modeloOpcional,
    puntaje,
    umbralReferencia = 0.5,
    camposIngresados,
    totalCampos,
    camposImputados = [],
    origen,
  } = validacion.datos;

  const definicion = PROVEEDORES_IA.find((p) => p.id === proveedor)!;
  const apiKey = process.env[definicion.variableSecreto]?.trim();
  if (!apiKey) {
    res.status(503).json({
      error: `La clave ${definicion.variableSecreto} para ${definicion.nombre} no está configurada en el servidor. Agrégala en Configuración > Secretos (Settings > Secrets).`,
    });
    return;
  }

  const listaImputados =
    camposImputados.length > 0
      ? camposImputados.map((c) => `${c.nombre} (${c.tipoImputacion})`).join(', ')
      : 'ninguno';

  const origenTexto =
    origen === 'test_vector'
      ? 'caso de referencia técnica'
      : origen === 'pdf_sintetico'
        ? 'documento PDF ficticio'
        : 'entrada manual sintética';

  const prompt = [
    'Resume brevemente en español (máximo 130 palabras, 3 viñetas cortas) el significado metodológico del siguiente resultado sintético del Laboratorio de IA:',
    `- Puntaje experimental calculado: ${puntaje.toFixed(6)}`,
    `- Umbral de referencia experimental: ${umbralReferencia}`,
    `- Origen de la prueba sintética: ${origenTexto}`,
    `- Variables ingresadas: ${camposIngresados} de ${totalCampos}`,
    `- Variables completadas por imputación del preprocesador: ${listaImputados}`,
    'Contexto fijo del experimento retrospectivo: cohorte académica de 714 registros (4,06 % positivos), muestra de prueba de 143 registros (6 positivos, sensibilidad 33,33 %, precisión 33,33 %, AP 35,26 %).',
    'Aclara explícitamente en español que el puntaje no está calibrado como porcentaje de riesgo y no constituye recomendación clínica ni reemplaza la revisión farmacéutica.',
  ].join('\n');

  try {
    const { modeloUsado, texto } = await ejecutarConsultaProveedorIA(
      definicion,
      apiKey,
      modeloOpcional,
      prompt
    );

    if (!texto) {
      res.status(502).json({
        error: `El proveedor ${definicion.nombre} devolvió una respuesta vacía para esta consulta sintética.`,
      });
      return;
    }

    res.json({
      ok: true,
      proveedor: definicion.nombre,
      modelo: modeloUsado,
      explicacion: texto,
    });
  } catch (err) {
    responderErrorProveedorIA(res, definicion, err);
  }
}

async function iniciarServidor() {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    '/api/supabase',
    express.raw({ type: '*/*', limit: '25mb' }),
    manejarProxySupabase
  );

  const jsonLimitado = express.json({ limit: '32kb' });

  app.get('/api/ia/proveedores', (_req: Request, res: Response) => {
    res.json({
      proveedores: PROVEEDORES_IA.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        empresa: p.empresa,
        modeloPorDefecto: p.modeloPorDefecto,
        variableSecreto: p.variableSecreto,
        variablesOpcionales: p.variablesOpcionales,
        descripcionEs: p.descripcionEs,
      })),
    });
  });

  app.post('/api/ia/probar-proveedor', jsonLimitado, manejarPruebaProveedor);
  app.post('/api/ia/interpretar-experimento', jsonLimitado, manejarInterpretacionIA);
  app.post('/api/gemini/interpretar-experimento', jsonLimitado, manejarInterpretacionIA);

  app.all('/api/{*splat}', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Ruta de API no encontrada.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const puerto = Number(process.env.PORT) || 3000;
  app.listen(puerto, '0.0.0.0', () => {
    console.log(`Servidor ejecutándose en http://0.0.0.0:${puerto}`);
  });
}

void iniciarServidor();
