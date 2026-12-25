// @ts-check
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowShiftOrchestrator } from './orchestrator.js';
import { SUPPORTED_BROWSERS } from './types.js';
import { parseTabIndices } from './urls.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '..', 'ui');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

/**
 * Send a JSON HTTP response.
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {unknown} payload
 */
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Read and parse JSON request body.
 * @param {http.IncomingMessage} req
 */
async function readJsonBody(req) {
  /** @type {Buffer[]} */
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

/**
 * Create the local BrowShift HTTP server instance (without binding a port yet).
 * @param {Object} [options]
 * @param {BrowShiftOrchestrator} [options.orchestrator]
 */
export function createServer(options = {}) {
  const orchestrator = options.orchestrator ?? new BrowShiftOrchestrator();

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    try {
      // API routes
      if (pathname === '/api/doctor' && req.method === 'GET') {
        const report = await orchestrator.doctor();
        return sendJson(res, 200, report);
      }

      if (pathname === '/api/windows' && req.method === 'GET') {
        const data = await orchestrator.listAllWindows();
        return sendJson(res, 200, data);
      }

      if (pathname === '/api/history' && req.method === 'GET') {
        return sendJson(res, 200, { history: orchestrator.getHistory() });
      }

      if (pathname === '/api/transfer' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const from = String(body.source?.browser ?? '').toLowerCase();
        const to = String(body.target?.browser ?? '').toLowerCase();
        if (!SUPPORTED_BROWSERS.includes(/** @type {any} */ (from)) || !SUPPORTED_BROWSERS.includes(/** @type {any} */ (to))) {
          return sendJson(res, 400, { error: 'Invalid source or target browser. Use chrome, safari, or firefox.' });
        }

        const mode = body.source?.mode === 'all' || body.source?.mode === 'indices' ? body.source.mode : 'active';
        const indices = mode === 'indices' ? parseTabIndices(body.source?.indices ?? []) : [];

        const result = await orchestrator.transfer({
          source: {
            browser: /** @type {any} */ (from),
            windowSelector: body.source?.windowSelector || undefined,
            mode,
            indices,
          },
          target: {
            browser: /** @type {any} */ (to),
            windowSelector: body.target?.windowSelector || undefined,
            createIfNotRunning: Boolean(body.target?.createIfNotRunning),
            createNewWindow: Boolean(body.target?.createNewWindow),
          },
          options: {
            closeSource: Boolean(body.options?.closeSource),
            replaceBlankTarget: body.options?.replaceBlankTarget !== false,
            skipDuplicates: body.options?.skipDuplicates !== false,
            nonHttpPolicy: body.options?.nonHttpPolicy || 'skip',
            focusTarget: Boolean(body.options?.focusTarget),
            dryRun: Boolean(body.options?.dryRun),
          },
        });
        return sendJson(res, result.ok ? 200 : 422, result);
      }

      // Static UI files
      const safePath = pathname === '/' ? '/index.html' : pathname;
      const resolved = path.resolve(UI_DIR, `.${safePath}`);
      if (!resolved.startsWith(UI_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      const content = await fs.readFile(resolved);
      const ext = path.extname(resolved);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
    } catch (err) {
      if (/** @type {any} */ (err)?.code === 'ENOENT') {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

/**
 * Start the local BrowShift HTTP server on 127.0.0.1.
 * @param {Object} [options]
 * @param {number} [options.port=4747]
 * @param {BrowShiftOrchestrator} [options.orchestrator]
 * @returns {Promise<{ server: http.Server, url: string }>}
 */
export function startServer(options = {}) {
  const port = options.port ?? 4747;
  const server = createServer({ orchestrator: options.orchestrator });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      const url = `http://127.0.0.1:${actualPort}`;
      console.log(`BrowShift UI running locally at ${url} (no browser extension required)`);
      resolve({ server, url });
    });
  });
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('server.js')) {
  const port = Number(process.env.PORT ?? 4747);
  startServer({ port }).catch((err) => {
    console.error(`Failed to start BrowShift UI: ${err.message}`);
    process.exit(1);
  });
}
