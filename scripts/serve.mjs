import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

function serveStatus(response, code, headers = {}) {
  response.writeHead(code, headers);
  response.end();
}

export async function serveDemo(port = 4173) {
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', [
      "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src data:",
      "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ].join('; '));

    const method = request.method;
    if (method !== 'GET' && method !== 'HEAD') {
      return serveStatus(response, 405, { Allow: 'GET, HEAD' });
    }
    let path;
    try {
      path = decodeURIComponent(request.url.split('?', 1)[0]);
    } catch {
      return serveStatus(response, 400);
    }
    if (path === '/' || path === '/demo') {
      return serveStatus(response, 302, { Location: '/demo/' });
    }
    if (path === '/demo/') path = '/demo/index.html';
    const match = /^\/(demo|src)\/([a-z0-9-]+(\.(?:css|html|js)))$/.exec(path);
    if (!match || (match[1] === 'src' && match[3] !== '.js')) return serveStatus(response, 404);
    const [, directory, filename, extension] = match;
    try {
      const root = await realpath(dist);
      const file = await realpath(join(root, directory, filename));
      if (dirname(file) !== join(root, directory)) return serveStatus(response, 404);
      const body = await readFile(file);
      response.writeHead(200, { 'Content-Type': contentTypes[extension], 'Content-Length': body.length });
      response.end(method === 'HEAD' ? undefined : body);
    } catch (error) {
      const status = ['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code) ? 404 : 500;
      return serveStatus(response, status);
    }
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

if (import.meta.main) {
  await serveDemo();
  console.log('Interplanetary Time Engine · http://localhost:4173/');
}
