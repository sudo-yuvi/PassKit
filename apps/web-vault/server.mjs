import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const publicDir = path.join(__dirname, 'public');
const packagesDir = path.join(repoRoot, 'packages');

const PORT = Number(process.env.PORT ?? 4173);
const HOST = process.env.HOST ?? '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.ts': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self' https://*.supabase.co",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

function safeResolve(baseDir, relPath) {
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = path.resolve(baseDir, normalized);
  if (!full.startsWith(baseDir + path.sep) && full !== baseDir) {
    return null;
  }
  return full;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');

  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);

  try {
    if (pathname.startsWith('/packages/')) {
      const target = safeResolve(packagesDir, pathname.slice('/packages/'.length));
      if (!target || !target.endsWith('.ts')) {
        res.writeHead(404).end('Not found');
        return;
      }
      const source = await fs.readFile(target, 'utf8');
      const js = stripTypeScriptTypes(source, { mode: 'strip', sourceUrl: pathname });
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end(js);
      return;
    }

    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const target = safeResolve(publicDir, rel);
    if (!target) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    const content = await fs.readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
    res.end(content);
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(500).end('Internal server error');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`PassKit Web Vault running at http://${HOST}:${PORT}`);
});
