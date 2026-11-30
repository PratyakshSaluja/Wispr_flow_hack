// Brik Voice server: serves the built app from dist/ and two small API routes.
// Plain Node http, no framework. Works with no environment variables at all.
//   GET  /api/health     -> { ok: true, ai: boolean }
//   POST /api/interpret  -> { command: string | null, reason?: string }
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const MAX_BODY = 8 * 1024; // bytes
const MAX_TEXT = 500; // characters
const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
};

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    ...BASE_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

// ---------- static files ----------

/** Resolve a URL path inside ROOT, or null if it escapes ROOT or is malformed. */
function resolveSafe(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const full = path.resolve(ROOT, '.' + path.posix.normalize('/' + decoded));
  return full === ROOT || full.startsWith(ROOT + path.sep) ? full : null;
}

async function fileAt(full) {
  try {
    const s = await stat(full);
    return s.isFile() ? s : null;
  } catch {
    return null;
  }
}

function cacheFor(full) {
  if (full.endsWith('index.html')) return 'no-cache';
  if (full.startsWith(path.join(ROOT, 'assets') + path.sep)) return 'public, max-age=31536000, immutable'; // hashed names
  return 'public, max-age=3600';
}

async function serveStatic(req, res, urlPath) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...BASE_HEADERS, Allow: 'GET, HEAD' });
    return res.end();
  }
  let full = resolveSafe(urlPath);
  if (!full) {
    res.writeHead(400, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad request');
  }
  let info = await fileAt(full);
  if (!info) {
    // Missing file with an extension (e.g. /assets/x.js) is a real 404; anything else is a client route.
    if (path.extname(full)) {
      res.writeHead(404, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    full = path.join(ROOT, 'index.html');
    info = await fileAt(full);
    if (!info) {
      res.writeHead(503, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('App not built. Run: npm run build');
    }
  }
  res.writeHead(200, {
    ...BASE_HEADERS,
    'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': cacheFor(full),
    'Last-Modified': info.mtime.toUTCString(),
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(full)
    .on('error', () => res.destroy())
    .pipe(res);
}

// ---------- request body ----------

function readBody(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (declared > MAX_BODY) return reject(Object.assign(new Error('too large'), { status: 413 }));
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ---------- AI rewrite (optional) ----------

const SYSTEM = `You turn a spoken request to an operations dashboard into ONE short canonical English command, or null.

The dashboard belongs to a small Indian online home-and-living brand. The user speaks English, Hindi, Hinglish (Hindi in Latin letters) or Devanagari, and dictation may mis-hear words. Rewrite what they meant into the simple English the dashboard's rule parser understands. Never answer the question yourself, never invent numbers, never add words the user did not mean.

Vocabulary the parser knows:
- Screens: overview, orders, deliveries (also parcels, shipments), inventory (stock), campaigns (ads), report (daily report, summary).
- Statuses: not shipped, in transit, out for delivery, delivered, failed delivery (NDR), returns (RTO), back at warehouse (RTO delivered), cancelled, not delivered, stuck.
- Couriers: Delhivery, Shiprocket, Shadowfax, ElasticRun.
- Payment: COD (cash on delivery), prepaid. Channels: website (Shopify), Amazon. Ad channels: Meta, Amazon ads, WhatsApp.
- Cities: Delhi, Mumbai, Bengaluru, Hyderabad, Pune, Chennai, Kolkata, Ahmedabad, Jaipur, Lucknow, Indore, Chandigarh, Kochi, Surat.
- Products: jute rug, cushion covers, bedsheet, curtains, table lamp, throw, planter, wall mirror.
- Time: today, yesterday, this week, last week, this month, last month, last N days, all time.
- Numbers: "more than N attempts", "failed twice", "above 3000", "under 1000", "high value".
- Questions: how many, how much, RTO rate, which city / which courier has the most <status>, by city, by courier, by product.
- Sorting: highest amount, cheapest, oldest, newest, most attempts.
- Follow-ups: only <X>, what about <X>, remove <X>, clear filters, go back, open the second one, next, previous, close.
- Actions: order 10234, why did order 10234 come back, where is order 10234, mark these for reattempt, add them to the call list, export, dark mode, light mode, help.

Examples:
- "pichle hafte ke COD wale returns dikhao" -> "show COD returns from last week"
- "जयपुर में कितने ऑर्डर फेल हुए" -> "how many failed deliveries in Jaipur"
- "show me the delhi very parcels that are atke hue" -> "show stuck Delhivery parcels"
- "inko dobara bhejo" -> "mark these for reattempt"
- "what's the weather" -> null

Reply with the command only (or null when it is not a request this dashboard can handle).`;

let aiPromise = null;
function loadAi() {
  aiPromise ??= (async () => {
    const [{ default: Anthropic }, { z }, { zodOutputFormat }] = await Promise.all([
      import('@anthropic-ai/sdk'),
      import('zod'),
      import('@anthropic-ai/sdk/helpers/zod'),
    ]);
    const Schema = z.object({ command: z.string().nullable() });
    const client = new Anthropic({ timeout: 20_000, maxRetries: 1 });
    return { Anthropic, client, format: zodOutputFormat(Schema) };
  })();
  aiPromise.catch(() => {
    aiPromise = null; // allow a retry if the import failed
  });
  return aiPromise;
}

async function interpret(text, context) {
  const { Anthropic, client, format } = await loadAi();
  try {
    const response = await client.messages.parse({
      model: process.env.BRIK_AI_MODEL || 'claude-opus-5-5',
      max_tokens: 4000,
      system: SYSTEM,
      messages: [{ role: 'user', content: `Screen: ${context}\nHeard: ${text}` }],
      output_config: { effort: 'low', format },
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) return { command: null, reason: 'not understood' };
    const cmd = response.parsed_output.command?.replace(/\s+/g, ' ').trim().slice(0, 200);
    return cmd && cmd.toLowerCase() !== 'null' ? { command: cmd } : { command: null, reason: 'not understood' };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { command: null, reason: 'AI key rejected' };
    if (err instanceof Anthropic.RateLimitError) return { command: null, reason: 'AI busy, try again' };
    if (err instanceof Anthropic.APIError) return { command: null, reason: 'AI unavailable' };
    return { command: null, reason: 'AI unavailable' };
  }
}

async function handleInterpret(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'method not allowed' });
  }
  let raw;
  try {
    raw = await readBody(req);
  } catch (err) {
    return sendJson(res, err.status === 413 ? 413 : 400, { error: err.status === 413 ? 'body too large' : 'bad request' });
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return sendJson(res, 400, { error: 'invalid JSON' });
  }
  const text = typeof body?.text === 'string' ? body.text.trim().slice(0, MAX_TEXT) : '';
  const context = typeof body?.context === 'string' ? body.context.trim().slice(0, MAX_TEXT) : '';
  if (!text) return sendJson(res, 400, { error: 'text is required' });
  if (!aiEnabled()) return sendJson(res, 200, { command: null, reason: 'key not set' });
  try {
    return sendJson(res, 200, await interpret(text, context || 'overview'));
  } catch {
    return sendJson(res, 200, { command: null, reason: 'AI unavailable' });
  }
}

// ---------- routing ----------

const server = createServer(async (req, res) => {
  let pathname;
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch {
    return sendJson(res, 400, { error: 'bad request' });
  }
  try {
    if (pathname === '/api/health') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'method not allowed' });
      return sendJson(res, 200, { ok: true, ai: aiEnabled() });
    }
    if (pathname === '/api/interpret') return await handleInterpret(req, res);
    if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' });
    return await serveStatic(req, res, pathname);
  } catch {
    if (!res.headersSent) sendJson(res, 500, { error: 'server error' });
    else res.destroy();
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(PORT, () => {
  console.log(`Brik Voice on http://localhost:${PORT} (AI fallback ${aiEnabled() ? 'on' : 'off: key not set'})`);
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
