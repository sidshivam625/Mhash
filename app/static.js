// Serves the built React app (frontend/dist). Unknown paths without a file extension get index.html so client-side
// routes such as /c/FF-ABCD2345 work when opened directly or from a QR code.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2', '.map': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8'
};
const NOT_BUILT = 'The web app has not been built yet. Run "npm run web:build" (or use "npm run web:dev" for development).';

/** @returns {(pathname: string) => Promise<{status:number, headers:Record<string,string>, body:Buffer|string}|null>} null = not ours (e.g. /api). */
export function createStaticHandler(root) {
  const base = path.resolve(root);
  const isInside = candidate => candidate === base || candidate.startsWith(base + path.sep);

  async function file(candidate) {
    const info = await stat(candidate).catch(() => null);
    return info?.isFile() ? candidate : null;
  }
  const fallback = async () => {
    const index = await file(path.join(base, 'index.html'));
    return index
      ? { status: 200, headers: { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' }, body: await readFile(index) }
      : { status: 503, headers: { 'Content-Type': TYPES['.txt'] }, body: NOT_BUILT };
  };

  return async function serve(pathname) {
    if (pathname === '/api' || pathname.startsWith('/api/')) return null;
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch { return { status: 400, headers: { 'Content-Type': TYPES['.txt'] }, body: 'Bad request.' }; }
    if (decoded.includes('\0')) return { status: 400, headers: { 'Content-Type': TYPES['.txt'] }, body: 'Bad request.' };

    if (decoded.split('/').some(segment => segment.startsWith('.'))) return { status: 404, headers: { 'Content-Type': TYPES['.txt'] }, body: 'Not found.' };   // dotfiles are never served
    const candidate = path.resolve(base, '.' + path.posix.normalize('/' + decoded));
    if (!isInside(candidate)) return { status: 404, headers: { 'Content-Type': TYPES['.txt'] }, body: 'Not found.' };

    const extension = path.extname(candidate).toLowerCase();
    if (!extension) return fallback();                                      // a client-side route
    const found = await file(candidate);
    if (!found || !TYPES[extension]) return { status: 404, headers: { 'Content-Type': TYPES['.txt'] }, body: 'Not found.' };
    const hashed = decoded.startsWith('/assets/');                          // Vite fingerprints everything under /assets
    return {
      status: 200,
      headers: { 'Content-Type': TYPES[extension], 'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' },
      body: await readFile(found)
    };
  };
}
