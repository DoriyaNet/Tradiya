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

export function createTauriProxyFetch(proxyUrl?: string): typeof fetch {
  if (!isTauriEnvironment()) {
    return globalThis.fetch.bind(globalThis);
  }
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!init?.method || init.method.toUpperCase() === 'GET') {
      try {
        const text = await invokeTauri<string>('proxy_http_get', {
          url,
          proxyUrl: proxyUrl || null,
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
