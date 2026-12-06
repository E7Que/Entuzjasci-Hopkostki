// Opcjonalny LOKALNY wrapper na panel - panel działa też bez tego, prosto pod
// https://enho.pl/panel (patrz README).
// Ten serwer tylko serwuje pliki z ./public i przekazuje resztę żądań 1:1 do bota na Supabase -
// hasło panelu wpisuje się w przeglądarce (tak samo jak w wersji hostowanej), więc nie trzeba
// go tu konfigurować.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, 'public');
export const DEFAULT_BOT_URL = 'https://ucjmbdogtzztrkorqzjq.supabase.co/functions/v1/hopkostki-bot';

const STATIC_FILES = new Set([
  '',
  'index.html',
  'panel.html',
  'panel',
  'app.js',
  'style.css',
  'icons.svg',
  'site.css',
  'particles.js',
  'motion.js',
  'snow.js',
  'rb.js',
  'rb-scanner.js',
  'rb-pillar.js',
  'rb-aurora.js',
  'rb-chrome.js',
  'vendor/gsap.min.js',
  'vendor/ScrollTrigger.min.js',
  'vendor/lenis.min.js',
  'vendor/lenis.css',
  'ranking.html',
  'ranking',
  'event.html',
  'event',
  'img/banner.webp',
  'img/banner-960.webp',
  'img/banner-1600.webp',
  'img/banner-2400.webp',
  'img/banner-3840.webp',
  'img/banner-og.jpg',
  'img/icon.webp',
  'img/favicon.png',
  'img/apple-touch-icon.png',
]);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const MAX_BODY = 5 * 1024 * 1024; // banery wgrywane w panelu (base64)

// Prosty parser .env (bez zależności). Nie nadpisuje zmiennych ustawionych w systemie.
export function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match || line.trim().startsWith('#')) continue;
    const value = match[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

function sendText(res, status, contentType, body) {
  res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('Za duże żądanie'));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStatic(res, name) {
  // Lokalnie „/” otwiera od razu panel (na stronie publicznej „/” prowadzi do rankingu, a panel jest pod /panel).
  let file = path.join(PUBLIC_DIR, name === '' ? 'panel.html' : name);
  // Jak GitHub Pages: /event → event.html (strona eventów), /ranking → ranking.html.
  if (!fs.existsSync(file) && !path.extname(file) && fs.existsSync(`${file}.html`)) file = `${file}.html`;
  if (!fs.existsSync(file)) return sendText(res, 404, 'text/plain; charset=utf-8', 'Nie znaleziono');
  sendText(res, 200, MIME[path.extname(file)] ?? 'application/octet-stream', fs.readFileSync(file));
}

export function createPanelServer({ botUrl = DEFAULT_BOT_URL, host = '127.0.0.1', fetchImpl = fetch } = {}) {
  // Przezroczysty proxy: to samo hasło (nagłówek x-panel-password) albo sesja z kodu /login
  // (x-panel-session), które przeglądarka wysyła sama, idą prosto do bota na Supabase pod tę samą
  // względną ścieżkę (/status, /config, /guild, …).
  async function proxy(req, res, url) {
    const target = `${botUrl.replace(/\/+$/, '')}/panel${url.pathname}${url.search}`;
    try {
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);
      const headers = { 'Content-Type': 'application/json' };
      for (const name of ['x-panel-password', 'x-panel-session']) if (req.headers[name]) headers[name] = req.headers[name];
      const upstream = await fetchImpl(target, { method: req.method, headers, body });
      const text = await upstream.text();
      sendText(res, upstream.status, 'application/json; charset=utf-8', text || '{}');
    } catch (error) {
      sendText(res, 502, 'application/json; charset=utf-8', JSON.stringify({ error: `Nie można połączyć się z botem na Supabase: ${error.message}` }));
    }
  }

  return http.createServer((req, res) => {
    // Ochrona przed DNS rebinding: przy nasłuchu lokalnym akceptujemy tylko lokalne nagłówki Host.
    const hostname = String(req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
    if (LOCAL_HOSTS.has(host) && !LOCAL_HOSTS.has(hostname)) {
      res.writeHead(403);
      return res.end('Niedozwolony host');
    }
    const url = new URL(req.url, 'http://localhost');
    const name = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (req.method === 'GET' && STATIC_FILES.has(name)) return serveStatic(res, name);
    return proxy(req, res, url);
  });
}

// Uruchomienie: npm run panel
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnv(path.join(HERE, '..', '.env'));
  const port = Number(process.env.PANEL_PORT) || 3000;
  const host = process.env.PANEL_HOST || '127.0.0.1';
  const botUrl = process.env.BOT_URL || DEFAULT_BOT_URL;

  if (!LOCAL_HOSTS.has(host)) console.warn('⚠️  Panel nasłuchuje poza localhost - każdy w sieci zobaczy stronę logowania panelu!');

  const server = createPanelServer({ botUrl, host });
  server.listen(port, host, () => {
    console.log(`🖥️  Panel: http://localhost:${port}`);
    console.log(`🔗 Bot na Supabase: ${botUrl}`);
    console.log('Hasło wpisujesz w przeglądarce po otwarciu strony (Supabase → Edge Functions → Secrets → PANEL_PASSWORD, albo wygenerowane samo przez bota).');
  });
  server.on('error', (error) => console.error(`❌ Panel nie wystartował (port ${port}): ${error.message}`));
}
