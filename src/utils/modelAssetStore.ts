/**
 * Descarga compartida de modelos 3D con progreso real (AMI-20261124-03).
 *
 * Adaptado de AutoFinalRobo2 (AFR2-20261030-16 progreso reutilizable y
 * AFR2-20261111-03 precarga al conectar). Una sola descarga por URL: la
 * precarga, el loader GLTF de cada canvas y la pantalla de carga leen el mismo
 * estado, asi el ESP8266 nunca atiende dos descargas del GLB a la vez.
 *
 * Los bytes son los del cuerpo ya decodificado por el navegador. Cuando el ESP
 * sirve el archivo con Content-Encoding (gzip), Content-Length cuenta bytes
 * comprimidos y no sirve como total: en ese caso el progreso es indeterminado
 * en lugar de inventar un porcentaje.
 */

export type ModelAssetStatus = "idle" | "downloading" | "ready" | "error";

export interface ModelAssetState {
  status: ModelAssetStatus;
  loaded: number;
  total: number | null;
  attempt: number;
  startedAt: number | null;
  error?: string;
}

type Listener = (state: ModelAssetState) => void;

const RETRY_DELAYS_MS = [0, 450, 1_200, 2_500] as const;
const IDLE: ModelAssetState = { status: "idle", loaded: 0, total: null, attempt: 0, startedAt: null };

const states = new Map<string, ModelAssetState>();
const pending = new Map<string, Promise<ArrayBuffer>>();
const listeners = new Map<string, Set<Listener>>();

function absolute(url: string): string {
  return new URL(url, window.location.href).toString();
}

function publish(key: string, next: ModelAssetState) {
  states.set(key, next);
  listeners.get(key)?.forEach((listener) => listener(next));
}

function wait(delayMs: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, delayMs));
}

async function readWithProgress(key: string, response: Response, attempt: number, startedAt: number): Promise<ArrayBuffer> {
  const encoded = response.headers.get("content-encoding");
  const lengthHeader = Number(response.headers.get("content-length"));
  const total = !encoded && Number.isFinite(lengthHeader) && lengthHeader > 0 ? lengthHeader : null;

  if (!response.body) {
    const data = await response.arrayBuffer();
    publish(key, { status: "downloading", loaded: data.byteLength, total: data.byteLength, attempt, startedAt });
    return data;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      publish(key, { status: "downloading", loaded, total, attempt, startedAt });
    }
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}

async function download(key: string, init: RequestInit): Promise<ArrayBuffer> {
  let lastError: unknown = new Error(`No se pudo cargar ${key}`);
  const startedAt = Date.now();
  for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt += 1) {
    const delayMs = RETRY_DELAYS_MS[attempt];
    if (delayMs > 0) await wait(delayMs);
    publish(key, { status: "downloading", loaded: 0, total: null, attempt: attempt + 1, startedAt });
    try {
      const response = await fetch(key, {
        cache: attempt === 0 ? "force-cache" : "reload",
        credentials: "same-origin",
        ...init,
      });
      if (!response.ok) throw new Error(`No se pudo cargar ${key}: HTTP ${response.status}`);
      const data = await readWithProgress(key, response, attempt + 1, startedAt);
      publish(key, { status: "ready", loaded: data.byteLength, total: data.byteLength, attempt: attempt + 1, startedAt });
      return data;
    } catch (error) {
      lastError = error;
    }
  }
  publish(key, {
    status: "error",
    loaded: 0,
    total: null,
    attempt: RETRY_DELAYS_MS.length,
    startedAt,
    error: lastError instanceof Error ? lastError.message : String(lastError),
  });
  throw lastError;
}

/** Devuelve el ArrayBuffer del modelo; reutiliza una descarga en curso o terminada. */
export function fetchModelAsset(url: string, init: RequestInit = {}): Promise<ArrayBuffer> {
  const key = absolute(url);
  const cached = pending.get(key);
  if (cached) return cached;
  const promise = download(key, init).catch((error) => {
    pending.delete(key);
    throw error;
  });
  pending.set(key, promise);
  return promise;
}

export function getModelAssetState(url: string): ModelAssetState {
  return states.get(absolute(url)) ?? IDLE;
}

export function subscribeModelAsset(url: string, listener: Listener): () => void {
  const key = absolute(url);
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

/** Texto corto de avance: "412 KB / 863 KB" o "412 KB" si el total no se conoce. */
export function formatModelProgress(state: ModelAssetState): string {
  const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`;
  if (state.total) return `${kb(state.loaded)} / ${kb(state.total)}`;
  return state.loaded > 0 ? kb(state.loaded) : "";
}

export function modelProgressPercent(state: ModelAssetState): number | null {
  if (!state.total) return null;
  return Math.max(0, Math.min(100, Math.round((state.loaded * 100) / state.total)));
}
