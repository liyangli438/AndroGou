import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';
import http from 'node:http';
import https from 'node:https';

/**
 * Dev/Preview proxy middleware for API JSON requests in browser preview mode.
 * Follows 301/302 redirects automatically and forwards custom KuGou gateway headers.
 */
function kugouDirectProxyPlugin(): Plugin {
  const forwardWithRedirects = (
    targetUrl: string,
    method: string,
    headers: Record<string, string>,
    bodyBuf: Buffer | null,
    res: http.ServerResponse,
    redirectsLeft = 4,
  ) => {
    const target = new URL(targetUrl);
    const client = target.protocol === 'https:' ? https : http;
    const reqHeaders = { ...headers };
    if (bodyBuf && bodyBuf.length > 0 && method === 'POST') {
      reqHeaders['Content-Length'] = String(bodyBuf.length);
    } else {
      delete reqHeaders['Content-Length'];
    }

    const proxyReq = client.request(
      target,
      {
        method,
        headers: reqHeaders,
        rejectUnauthorized: false,
      },
      (proxyRes) => {
        const status = proxyRes.statusCode || 200;
        if (
          [301, 302, 303, 307, 308].includes(status) &&
          proxyRes.headers.location &&
          redirectsLeft > 0
        ) {
          const nextUrl = new URL(proxyRes.headers.location, target).toString();
          proxyRes.resume();
          forwardWithRedirects(
            nextUrl,
            status === 303 ? 'GET' : method,
            headers,
            status === 303 ? null : bodyBuf,
            res,
            redirectsLeft - 1,
          );
          return;
        }

        res.statusCode = status;
        const passHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
        for (const h of passHeaders) {
          const val = proxyRes.headers[h];
          if (val) res.setHeader(h, val);
        }
        res.setHeader('X-Final-Url', target.toString());
        res.setHeader('Access-Control-Expose-Headers', 'X-Final-Url');
        res.setHeader('Access-Control-Allow-Origin', '*');
        proxyRes.pipe(res);
      },
    );

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
      }
      res.end(JSON.stringify({ status: 0, error: err.message }));
    });

    if (bodyBuf && bodyBuf.length > 0 && method === 'POST') {
      proxyReq.write(bodyBuf);
    }
    proxyReq.end();
  };

  const handler = (req: http.IncomingMessage, res: http.ServerResponse, next: () => void) => {
    if (!req.url?.startsWith('/__kg_proxy__')) {
      next();
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, x-kg-headers');
      res.end();
      return;
    }

    try {
      const parsed = new URL(req.url, 'http://localhost');
      const targetUrl = parsed.searchParams.get('url');
      if (!targetUrl) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Missing url param' }));
        return;
      }

      const forwardHeaders: Record<string, string> = {
        'User-Agent': 'Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi',
        Accept: '*/*',
      };

      if (req.headers['content-type']) {
        forwardHeaders['Content-Type'] = String(req.headers['content-type']);
      }
      if (req.headers.range) {
        forwardHeaders.Range = String(req.headers.range);
      }

      const rawCustom = req.headers['x-kg-headers'];
      if (typeof rawCustom === 'string' && rawCustom) {
        try {
          const customObj = JSON.parse(rawCustom) as Record<string, string>;
          for (const [k, v] of Object.entries(customObj)) {
            if (v !== undefined && v !== null) {
              forwardHeaders[k] = String(v);
            }
          }
        } catch {
          // ignore
        }
      }

      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const bodyBuf = chunks.length > 0 ? Buffer.concat(chunks) : null;
        forwardWithRedirects(targetUrl, req.method || 'GET', forwardHeaders, bodyBuf, res);
      });
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ status: 0, error: String(err) }));
    }
  };

  return {
    name: 'echo-kugou-direct-proxy',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [vue(), tailwindcss(), kugouDirectProxyPlugin()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
  },
});
