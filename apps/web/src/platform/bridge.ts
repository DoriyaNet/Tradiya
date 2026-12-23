// Platform bridge detecting Tauri 2 vs standard Web browser

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  }
}

export function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && typeof window.__TAURI_INTERNALS__?.invoke === 'function';
}

export async function invokeTauri<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T | null> {
  if (!isTauriEnvironment()) return null;
  return window.__TAURI_INTERNALS__!.invoke!<T>(cmd, args);
}

export async function minimizeWindow(): Promise<void> {
  try {
    await invokeTauri('window_minimize');
  } catch {
    // Ignore outside Tauri
  }
}

export async function toggleMaximizeWindow(): Promise<boolean> {
  try {
    const res = await invokeTauri<boolean>('window_toggle_maximize');
    return Boolean(res);
  } catch {
    return false;
  }
}

export async function isWindowMaximized(): Promise<boolean> {
  try {
    const res = await invokeTauri<boolean>('window_is_maximized');
    return Boolean(res);
  } catch {
    return false;
  }
}

export async function closeWindow(): Promise<void> {
  try {
    await invokeTauri('window_close');
  } catch {
    // Ignore outside Tauri
  }
}

export async function sendDesktopOrWebNotification(title: string, body: string): Promise<void> {
  if (isTauriEnvironment()) {
    try {
      await invokeTauri('send_native_notification', { title, body });
      return;
    } catch {
      // Fallback to Web Notification API
    }
  }
  if (typeof Notification !== 'undefined') {
    if (Notification.permission === 'granted') {
      new Notification(title, { body });
    } else if (Notification.permission !== 'denied') {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        new Notification(title, { body });
      }
    }
  }
}

function extractRequestHeaders(headersInit?: HeadersInit): Record<string, string> | null {
  if (!headersInit) return null;
  const out: Record<string, string> = {};
  if (typeof Headers !== 'undefined' && headersInit instanceof Headers) {
    headersInit.forEach((value, key) => {
      out[key] = value;
    });
  } else if (Array.isArray(headersInit)) {
    for (const entry of headersInit) {
      if (Array.isArray(entry) && entry.length >= 2) {
        out[String(entry[0])] = String(entry[1]);
      }
    }
  } else {
    for (const [k, v] of Object.entries(headersInit)) {
      if (v !== undefined) out[k] = String(v);
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

const DEV_PROXY_HOSTS = new Set([
  'api.binance.com',
  'data-api.binance.vision',
  'testnet.binance.vision',
  'fapi.binance.com',
  'testnet.binancefuture.com',
  'www.okx.com',
  'api.bybit.com',
  'api-testnet.bybit.com',
  'api.bitget.com',
  'api.gateio.ws',
  'fx-api-testnet.gateio.ws',
]);

function isProxyableExchangeUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'https:' && DEV_PROXY_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function fetchViaDevProxy(
  url: string,
  method: string,
  headers: Record<string, string> | null,
  body: string | undefined,
  proxyUrl: string | undefined,
  signal?: AbortSignal | null,
): Promise<Response> {
  const devRes = await globalThis.fetch('/__tradiya_exchange_proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      method,
      url,
      headers: headers ?? undefined,
      body,
      proxyUrl: proxyUrl?.trim() || undefined,
    }),
    signal,
  });
  const payload = (await devRes.json()) as HttpProxyResponse;
  return new Response(payload.body, {
    status: payload.status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function createTauriProxyFetch(proxyUrl?: string): typeof fetch {
  const trimmedProxy = proxyUrl?.trim() || '';
  if (!isTauriEnvironment()) {
    const isDev = Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV);
    if (!isDev) {
      return globalThis.fetch.bind(globalThis);
    }
    return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET' && isProxyableExchangeUrl(url)) {
        const headers = extractRequestHeaders(init?.headers);
        if (trimmedProxy) {
          return fetchViaDevProxy(url, 'GET', headers, undefined, trimmedProxy, init?.signal);
        }
        try {
          return await globalThis.fetch(input, init);
        } catch {
          return fetchViaDevProxy(url, 'GET', headers, undefined, undefined, init?.signal);
        }
      }
      return globalThis.fetch(input, init);
    };
  }
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!init?.method || init.method.toUpperCase() === 'GET') {
      try {
        const headers = extractRequestHeaders(init?.headers);
        const text = await invokeTauri<string>('proxy_http_get', {
          url,
          proxyUrl: trimmedProxy || null,
          headers,
        });
        if (typeof text === 'string') {
          return new Response(text, {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      } catch {
        // fallback to browser fetch
      }
    }
    return globalThis.fetch(input, init);
  };
}

interface HttpProxyResponse {
  status: number;
  body: string;
}

export function createExchangeApiFetch(proxyUrl?: string): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = extractRequestHeaders(init?.headers);
    const body = typeof init?.body === 'string' ? init.body : undefined;

    if (isTauriEnvironment()) {
      const res = await invokeTauri<HttpProxyResponse>('proxy_http_request', {
        method,
        url,
        proxyUrl: proxyUrl?.trim() || null,
        headers,
        body: body ?? null,
      });
      if (!res) {
        throw new Error('Tauri proxy_http_request returned null');
      }
      return new Response(res.body, {
        status: res.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if ((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV) {
      const devRes = await globalThis.fetch('/__tradiya_exchange_proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method,
          url,
          headers: headers ?? undefined,
          body,
          proxyUrl: proxyUrl?.trim() || undefined,
        }),
        signal: init?.signal,
      });
      const payload = (await devRes.json()) as HttpProxyResponse;
      return new Response(payload.body, {
        status: payload.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return globalThis.fetch(input, init);
  };
}

export interface DesktopSkinFile {
  path: string;
  base64: string;
}

export async function getDesktopSkinsDir(): Promise<string | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const res = await invokeTauri<string>('skins_get_dir');
    return typeof res === 'string' ? res : null;
  } catch {
    return null;
  }
}

export async function listDesktopSkinFolders(): Promise<string[]> {
  if (!isTauriEnvironment()) return [];
  try {
    const res = await invokeTauri<string[]>('skins_list_folders');
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function readDesktopSkinFolder(folderName: string): Promise<DesktopSkinFile[]> {
  if (!isTauriEnvironment()) return [];
  try {
    const res = await invokeTauri<DesktopSkinFile[]>('skins_read_folder', { folderName });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export async function writeDesktopSkinFolder(
  folderName: string,
  files: DesktopSkinFile[],
): Promise<string | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const res = await invokeTauri<string>('skins_write_folder', { folderName, files });
    return typeof res === 'string' ? res : null;
  } catch {
    return null;
  }
}

export async function deleteDesktopSkinFolder(folderName: string): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    await invokeTauri<void>('skins_delete_folder', { folderName });
    return true;
  } catch {
    return false;
  }
}

export async function openDesktopSkinsDir(folderName?: string): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    await invokeTauri<void>('skins_open_dir', { folderName: folderName ?? null });
    return true;
  } catch {
    return false;
  }
}
