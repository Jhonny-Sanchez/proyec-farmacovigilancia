/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Plug,
  Server,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

export type ProveedorIAId = 'gemini' | 'openai' | 'anthropic' | 'deepseek' | 'compatible';

export interface ProveedorIACatalogo {
  id: ProveedorIAId;
  nombre: string;
  empresa: string;
  modeloPorDefecto: string;
  variableSecreto: string;
  variablesOpcionales: string[];
  descripcionEs: string;
}

export const PROVEEDORES_IA_CATALOGO_DEFAULT: ProveedorIACatalogo[] = [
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

interface ProveedoresIAModuleProps {
  proveedorSeleccionado: ProveedorIAId;
  onCambiarProveedor: (id: ProveedorIAId) => void;
  modeloPersonalizado: string;
  onCambiarModelo: (modelo: string) => void;
  esVistaIndependiente?: boolean;
  onVolver?: () => void;
  onIrLaboratorio?: () => void;
}

export default function ProveedoresIAModule({
  proveedorSeleccionado,
  onCambiarProveedor,
  modeloPersonalizado,
  onCambiarModelo,
  esVistaIndependiente = false,
  onVolver,
  onIrLaboratorio,
}: ProveedoresIAModuleProps) {
  const [proveedores, setProveedores] = useState<ProveedorIACatalogo[]>(
    PROVEEDORES_IA_CATALOGO_DEFAULT
  );
  const [probandoConexion, setProbandoConexion] = useState(false);
  const [resultadoPrueba, setResultadoPrueba] = useState<{
    ok: boolean;
    mensaje: string;
    proveedor: string;
    modelo?: string;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/ia/proveedores', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { proveedores?: ProveedorIACatalogo[] } | null) => {
        if (Array.isArray(data?.proveedores) && data.proveedores.length > 0) {
          setProveedores(data.proveedores);
        }
      })
      .catch(() => {
        // Mantiene el catálogo base si el entorno es estático
      });
    return () => controller.abort();
  }, []);

  const proveedorActual = useMemo(
    () =>
      proveedores.find((p) => p.id === proveedorSeleccionado) ??
      proveedores[0] ??
      PROVEEDORES_IA_CATALOGO_DEFAULT[0],
    [proveedores, proveedorSeleccionado]
  );

  const manejarProbarConexion = async () => {
    if (probandoConexion) return;
    setProbandoConexion(true);
    setResultadoPrueba(null);

    try {
      const resp = await fetch('/api/ia/probar-proveedor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proveedor: proveedorActual.id,
          modeloOpcional: modeloPersonalizado.trim() || undefined,
        }),
      });
      const payload = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        proveedor?: string;
        modelo?: string;
        respuesta?: string;
        error?: string;
      } | null;

      if (!resp.ok || !payload?.ok) {
        setResultadoPrueba({
          ok: false,
          proveedor: proveedorActual.nombre,
          mensaje:
            payload?.error ||
            `No se pudo validar la conexión con ${proveedorActual.nombre} (código ${resp.status}).`,
        });
        return;
      }

      setResultadoPrueba({
        ok: true,
        proveedor: payload.proveedor || proveedorActual.nombre,
        modelo: payload.modelo || modeloPersonalizado.trim() || proveedorActual.modeloPorDefecto,
        mensaje: payload.respuesta || 'Conexión confirmada desde el servidor.',
      });
    } catch {
      setResultadoPrueba({
        ok: false,
        proveedor: proveedorActual.nombre,
        mensaje: `No fue posible contactar la ruta del servidor para probar ${proveedorActual.nombre}.`,
      });
    } finally {
      setProbandoConexion(false);
    }
  };

  return (
    <div className={esVistaIndependiente ? 'max-w-5xl mx-auto space-y-6 pb-8' : ''}>
      {esVistaIndependiente && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {onVolver && (
            <button
              type="button"
              onClick={onVolver}
              className="inline-flex items-center gap-1.5 text-xs text-[#9CA3AF] hover:text-[#F3F4F6] transition font-semibold"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Volver al Dashboard
            </button>
          )}
          {onIrLaboratorio && (
            <button
              type="button"
              onClick={onIrLaboratorio}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#131B2E] hover:bg-[#1F2937] border border-[#22D3EE]/40 text-xs font-semibold text-[#22D3EE] transition"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              Abrir Laboratorio de IA
            </button>
          )}
        </div>
      )}

      <section
        id="ai-lab-providers-connector"
        aria-label="Módulo de conexión con empresas de inteligencia artificial"
        className="bg-[#131B2E] border border-[#22D3EE]/35 rounded-xl p-5 sm:p-6 space-y-5 shadow-lg"
      >
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-[#1F2937] pb-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#22D3EE]">
              <Plug className="w-4 h-4" aria-hidden="true" />
              <span>Conexión con empresas de IA externa</span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-[#F3F4F6]">
              Proveedores compatibles: Google Gemini, OpenAI, Anthropic Claude, DeepSeek y otros
            </h3>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Elija la empresa y el modelo para generar explicaciones educativas en español sobre simulaciones sintéticas. Por seguridad, las llaves API privadas nunca se escriben ni guardan en el navegador: se configuran en el servidor mediante{' '}
              <strong className="text-[#F3F4F6]">Configuración &gt; Secretos</strong> y ningún expediente real de paciente se envía a servicios externos.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1120] border border-[#1F2937] text-[11px] text-[#9CA3AF] shrink-0 self-start">
            <Server className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
            Llaves seguras en servidor
          </span>
        </div>

        {/* Tarjetas de selección rápida de proveedor */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {proveedores.map((prov) => {
            const activo = prov.id === proveedorActual.id;
            return (
              <button
                key={prov.id}
                id={`ai-provider-card-${prov.id}`}
                type="button"
                onClick={() => {
                  onCambiarProveedor(prov.id);
                  onCambiarModelo('');
                  setResultadoPrueba(null);
                }}
                aria-pressed={activo}
                className={`text-left rounded-xl p-3 border transition space-y-1 ${
                  activo
                    ? 'bg-[#0B1120] border-[#22D3EE] ring-1 ring-[#22D3EE]/40'
                    : 'bg-[#0B1120]/70 border-[#1F2937] hover:border-[#374151]'
                }`}
              >
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#22D3EE]">
                  {prov.empresa}
                </span>
                <span className="block text-xs font-bold text-[#F3F4F6] leading-snug">
                  {prov.nombre}
                </span>
                <span className="block text-[10px] font-mono text-[#9CA3AF] truncate">
                  {prov.variableSecreto}
                </span>
              </button>
            );
          })}
        </div>

        {/* Selector detallado y modelo opcional */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="ai-provider-select"
              className="block text-xs font-semibold text-[#D1D5DB]"
            >
              Proveedor seleccionado
            </label>
            <select
              id="ai-provider-select"
              value={proveedorActual.id}
              onChange={(e) => {
                onCambiarProveedor(e.target.value as ProveedorIAId);
                onCambiarModelo('');
                setResultadoPrueba(null);
              }}
              className="w-full rounded-lg bg-[#0B1120] border border-[#1F2937] focus:border-[#22D3EE] focus:outline-none px-3 py-2 text-xs text-[#F3F4F6]"
            >
              {proveedores.map((prov) => (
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
              value={modeloPersonalizado}
              onChange={(e) => {
                onCambiarModelo(e.target.value);
                setResultadoPrueba(null);
              }}
              placeholder={`Predeterminado: ${proveedorActual.modeloPorDefecto}`}
              className="w-full rounded-lg bg-[#0B1120] border border-[#1F2937] focus:border-[#22D3EE] focus:outline-none px-3 py-2 text-xs text-[#F3F4F6] placeholder:text-[#6B7280]"
            />
            <p className="text-[11px] text-[#9CA3AF]">
              Si se deja vacío, el servidor usará el modelo predeterminado del proveedor.
            </p>
          </div>
        </div>

        {/* Guía clara de variable secreta en servidor + botón de comprobación */}
        <div className="bg-[#0B1120] border border-[#1F2937] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 text-xs text-[#D1D5DB]">
            <div className="flex items-center gap-2 font-semibold text-[#F3F4F6]">
              <KeyRound className="w-4 h-4 text-[#22D3EE] shrink-0" aria-hidden="true" />
              <span>Cómo conectar la llave API de {proveedorActual.nombre}</span>
            </div>
            <p className="text-[#9CA3AF] leading-relaxed">
              1. Abra <strong className="text-[#F3F4F6]">Configuración &gt; Secretos</strong> (o variables de entorno del servidor) y agregue el secreto{' '}
              <code className="font-mono text-[#22D3EE] bg-[#131B2E] px-1.5 py-0.5 rounded">
                {proveedorActual.variableSecreto}
              </code>
              {proveedorActual.variablesOpcionales.length > 0 && (
                <>
                  {' '}
                  (opcionales:{' '}
                  <code className="font-mono text-[#D1D5DB]">
                    {proveedorActual.variablesOpcionales.join(', ')}
                  </code>
                  )
                </>
              )}
              .<br />
              2. Pulse <strong className="text-[#F3F4F6]">Verificar conexión en el servidor</strong> para comprobar que el proveedor responde sin exponer la llave al navegador.
            </p>
          </div>

          <button
            id="ai-provider-test-btn"
            type="button"
            onClick={() => void manejarProbarConexion()}
            disabled={probandoConexion}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#22D3EE] hover:bg-[#06B6D4] disabled:opacity-50 text-[#0B1120] font-bold text-xs transition whitespace-nowrap shrink-0"
          >
            {probandoConexion ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            )}
            {probandoConexion
              ? `Probando ${proveedorActual.nombre}…`
              : 'Verificar conexión en el servidor'}
          </button>
        </div>

        {resultadoPrueba && (
          <div
            id="ai-provider-test-result"
            role={resultadoPrueba.ok ? 'status' : 'alert'}
            className={`rounded-lg px-4 py-3 text-xs flex items-start gap-2.5 border ${
              resultadoPrueba.ok
                ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                : 'bg-red-950/35 border-red-500/40 text-red-200'
            }`}
          >
            {resultadoPrueba.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div className="space-y-0.5">
              <p className="font-bold">
                {resultadoPrueba.ok
                  ? `Conexión verificada con ${resultadoPrueba.proveedor}${
                      resultadoPrueba.modelo ? ` (${resultadoPrueba.modelo})` : ''
                    }`
                  : `No se pudo verificar ${resultadoPrueba.proveedor}`}
              </p>
              <p className="leading-relaxed">{resultadoPrueba.mensaje}</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
