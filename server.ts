import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODELO_GEMINI = 'gemini-4-hydrogen';

interface CampoImputadoEntrada {
  nombre: string;
  tipoImputacion: 'mediana' | 'moda';
}

interface SolicitudInterpretarExperimento {
  puntaje: number;
  umbralReferencia?: number;
  camposIngresados: number;
  totalCampos: number;
  camposImputados?: CampoImputadoEntrada[];
  origen?: 'manual' | 'test_vector' | 'pdf_sintetico';
}

function obtenerClienteGemini(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function validarSolicitud(
  body: unknown
): { ok: true; datos: SolicitudInterpretarExperimento } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'El cuerpo de la solicitud debe ser un objeto JSON válido.' };
  }

  const raw = body as Record<string, unknown>;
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
        !/^[a-zA-Z0-9_.-]{1,64}$/.test(entry.nombre) ||
        (entry.tipoImputacion !== 'mediana' && entry.tipoImputacion !== 'moda')
      ) {
        return {
          ok: false,
          error: 'Cada elemento de "camposImputados" debe incluir nombre técnico y tipoImputacion válido.',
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
      puntaje,
      umbralReferencia,
      camposIngresados,
      totalCampos,
      camposImputados,
      origen: origenPermitido,
    },
  };
}

async function iniciarServidor() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.post('/api/gemini/interpretar-experimento', async (req: Request, res: Response) => {
    const validacion = validarSolicitud(req.body);
    if ('error' in validacion) {
      res.status(400).json({ error: validacion.error });
      return;
    }

    const ai = obtenerClienteGemini();
    if (!ai) {
      res.status(503).json({
        error:
          'La variable GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets.',
      });
      return;
    }

    const { puntaje, umbralReferencia = 0.5, camposIngresados, totalCampos, camposImputados = [], origen } =
      validacion.datos;

    const listaImputados =
      camposImputados.length > 0
        ? camposImputados.map((c) => `${c.nombre} (${c.tipoImputacion})`).join(', ')
        : 'ninguno';

    const prompt = [
      'Resume brevemente en español (máximo 130 palabras, 3 viñetas cortas) el significado metodológico del siguiente resultado sintético del Laboratorio de IA:',
      `- Puntaje experimental calculado: ${puntaje.toFixed(6)}`,
      `- Umbral de referencia experimental: ${umbralReferencia}`,
      `- Origen de la prueba sintética: ${origen}`,
      `- Variables ingresadas manualmente/PDF sintético: ${camposIngresados} de ${totalCampos}`,
      `- Variables completadas por imputación del preprocesador: ${listaImputados}`,
      'Contexto fijo del experimento retrospectivo Colab: cohorte académica 714 registros (4,06% positivos), prueba 143 registros (6 positivos, sensibilidad 33,33%, precisión 33,33%, AP 35,26%).',
      'Aclara explícitamente que el puntaje no está calibrado como porcentaje de riesgo y no constituye recomendación clínica ni reemplaza la revisión farmacéutica.',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODELO_GEMINI,
        contents: prompt,
        config: {
          systemInstruction:
            'Eres un asistente académico de bioestadística y farmacovigilancia. Respondes únicamente con explicaciones educativas claras en español sobre métricas de modelos experimentales y efecto de la imputación. Nunca inventas datos clínicos ni das indicaciones terapéuticas.',
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      const texto = response.text?.trim();
      if (!texto) {
        res.status(502).json({
          error: 'El servicio de Gemini devolvió una respuesta vacía para esta consulta sintética.',
        });
        return;
      }

      res.json({
        ok: true,
        modelo: MODELO_GEMINI,
        explicacion: texto,
      });
    } catch (err) {
      const mensajeRaw = err instanceof Error ? err.message : 'Error al consultar Gemini.';
      const status = (err as { status?: number })?.status;
      if (status === 400 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(mensajeRaw)) {
        res.status(502).json({
          error:
            'La clave GEMINI_API_KEY fue rechazada o no tiene permisos. Verifica el valor configurado en Settings > Secrets.',
        });
        return;
      }
      if (status === 429 || /RESOURCE_EXHAUSTED/i.test(mensajeRaw)) {
        res.status(429).json({
          error:
            'Se alcanzó el límite de cuota de la API de Gemini. Intenta nuevamente en unos segundos.',
        });
        return;
      }
      res.status(502).json({
        error: 'No se pudo obtener la explicación desde Gemini en este momento.',
      });
    }
  });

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
