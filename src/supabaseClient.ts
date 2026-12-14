import { createClient } from '@supabase/supabase-js';

// Las variables de entorno (.env) tienen prioridad; si no existen se usan
// estos valores del proyecto. La clave "publishable" (anon) es pública por
// diseño: viaja en el navegador de cada usuario y la seguridad real la
// aplican las políticas RLS de la base de datos.
const SUPABASE_URL_DEFAULT = 'https://nwwtvuptqxphcprzaueb.supabase.co';
const SUPABASE_KEY_DEFAULT = 'sb_publishable_GdZz5fp1dmQACQkIb5Ry7w_iMnZVhzC';

function esUrlSupabaseValida(valor: unknown): valor is string {
  if (typeof valor !== 'string') return false;
  const limpia = valor.trim();
  if (!limpia || /tu_proyecto|your[_-]|placeholder|example\.com/i.test(limpia)) return false;
  try {
    const parsed = new URL(limpia);
    return parsed.protocol === 'https:' && !parsed.hostname.includes('_');
  } catch {
    return false;
  }
}

function esClavePublicaSupabaseValida(valor: unknown): valor is string {
  if (typeof valor !== 'string') return false;
  const limpia = valor.trim();
  if (!limpia || /tu_clave|your[_-]|placeholder|example/i.test(limpia)) return false;
  return limpia.startsWith('sb_publishable_') || limpia.startsWith('eyJ');
}

const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : undefined;
const rawSupabaseUrl = esUrlSupabaseValida(env?.VITE_SUPABASE_URL)
  ? env!.VITE_SUPABASE_URL.trim()
  : SUPABASE_URL_DEFAULT;
const supabaseUrl = rawSupabaseUrl
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');
const supabaseAnonKey = esClavePublicaSupabaseValida(env?.VITE_SUPABASE_ANON_KEY)
  ? env!.VITE_SUPABASE_ANON_KEY.trim()
  : SUPABASE_KEY_DEFAULT;

let preferirProxySameOrigin = false;

function aUrlProxySameOrigin(urlOriginal: string): string | null {
  if (typeof window === 'undefined' || !supabaseUrl.startsWith('https://')) {
    return null;
  }
  if (!urlOriginal.startsWith(supabaseUrl)) {
    return null;
  }
  const rutaRelativa = urlOriginal.slice(supabaseUrl.length);
  if (!rutaRelativa || rutaRelativa.startsWith('/')) {
    return `/api/supabase${rutaRelativa || '/'}`;
  }
  return `/api/supabase/${rutaRelativa}`;
}

export const fetchSupabaseConRespaldo: typeof fetch = async (input, init) => {
  const urlOriginal =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  const proxyUrl = aUrlProxySameOrigin(urlOriginal);
  const copiaRequest = input instanceof Request ? input.clone() : null;

  const ejecutarViaProxy = async (): Promise<Response | null> => {
    if (!proxyUrl) return null;
    const proxyInput = copiaRequest
      ? new Request(proxyUrl, {
          method: copiaRequest.method,
          headers: copiaRequest.headers,
          body: init?.body,
          signal: init?.signal ?? copiaRequest.signal,
        })
      : proxyUrl;
    const respProxy = await fetch(proxyInput, copiaRequest ? undefined : init);
    if (respProxy.headers.get('x-supabase-proxy') === '1') {
      preferirProxySameOrigin = true;
      return respProxy;
    }
    return null;
  };

  if (preferirProxySameOrigin && proxyUrl) {
    const respProxy = await ejecutarViaProxy();
    if (respProxy) return respProxy;
  }

  try {
    return await fetch(input, init);
  } catch (err) {
    if (proxyUrl) {
      try {
        const respProxy = await ejecutarViaProxy();
        if (respProxy) return respProxy;
      } catch {
        // Propaga el error original si el proxy tampoco responde
      }
    }
    throw err;
  }
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: {
    fetch: fetchSupabaseConRespaldo,
  },
});
