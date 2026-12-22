import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

const ALLOWED_EXCHANGE_HOSTS = new Set([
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

interface ProxyPayload {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: string;
  proxyUrl?: string;
}

function forwardViaHttpProxy(
  target: URL,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  proxyUrlStr: string,
): Promise<{ status: number; body: string }> {
  const proxy = new URL(proxyUrlStr);
  const targetPort = target.port ? Number(target.port) : target.protocol === 'https:' ? 443 : 80;
  const proxyPort = proxy.port ? Number(proxy.port) : 80;

  return new Promise((resolve, reject) => {
    const connectReq = http.request({
      host: proxy.hostname,
      port: proxyPort,
      method: 'CONNECT',
      path: `${target.hostname}:${targetPort}`,
    });

    connectReq.on('connect', (res, socket: net.Socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`Proxy CONNECT failed: HTTP ${res.statusCode}`));
        return;
      }

      const sendRequest = (stream: net.Socket | tls.TLSSocket) => {
        const req = (target.protocol === 'https:' ? https : http).request(
          {
            hostname: target.hostname,
            port: targetPort,
            path: `${target.pathname}${target.search}`,
            method,
            headers: {
              ...headers,
              Host: target.host,
              ...(body ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}),
            },
            createConnection: () => stream,
          },
          (upstreamRes) => {
            const chunks: Buffer[] = [];
            upstreamRes.on('data', (chunk: Buffer) => chunks.push(chunk));
            upstreamRes.on('end', () => {
              resolve({
                status: upstreamRes.statusCode ?? 502,
                body: Buffer.concat(chunks).toString('utf8'),
              });
            });
          },
        );
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
      };

      if (target.protocol === 'https:') {
        const tlsSocket = tls.connect({
          socket,
          servername: target.hostname,
        });
        tlsSocket.on('error', reject);
        tlsSocket.once('secureConnect', () => sendRequest(tlsSocket));
      } else {
        sendRequest(socket);
      }
    });

    connectReq.on('error', reject);
    connectReq.setTimeout(15_000, () => {
      connectReq.destroy(new Error('Proxy CONNECT timeout'));
    });
    connectReq.end();
  });
}

function tradiyaExchangeProxyPlugin(): Plugin {
  return {
    name: 'tradiya-exchange-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__tradiya_exchange_proxy', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ status: 405, body: JSON.stringify({ msg: 'Method Not Allowed' }) }));
          return;
        }

        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', async () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as ProxyPayload;
            const targetUrl = new URL(payload.url ?? '');
            if (
              targetUrl.protocol !== 'https:' ||
              !ALLOWED_EXCHANGE_HOSTS.has(targetUrl.hostname.toLowerCase())
            ) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  status: 403,
                  body: JSON.stringify({ msg: `Host not allowed: ${targetUrl.hostname}` }),
                }),
              );
              return;
            }

            const method = (payload.method ?? 'GET').toUpperCase();
            const headers: Record<string, string> = {};
            if (payload.headers) {
              for (const [k, v] of Object.entries(payload.headers)) {
                const lower = k.toLowerCase();
                if (lower === 'host' || lower === 'content-length' || lower === 'origin') continue;
                headers[k] = String(v);
              }
            }

            let result: { status: number; body: string };
            const proxyUrl = payload.proxyUrl?.trim();
            if (proxyUrl) {
              result = await forwardViaHttpProxy(
                targetUrl,
                method,
                headers,
                payload.body,
                proxyUrl,
              );
            } else {
              const upstream = await fetch(targetUrl.toString(), {
                method,
                headers,
                body: method === 'GET' || method === 'HEAD' ? undefined : payload.body,
              });
              result = {
                status: upstream.status,
                body: await upstream.text(),
              };
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result));
          } catch (err) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                status: 502,
                body: JSON.stringify({
                  msg: err instanceof Error ? err.message : String(err),
                }),
              }),
            );
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), tradiyaExchangeProxyPlugin()],
  server: {
    port: 5173,
    strictPort: true,
  },
});
