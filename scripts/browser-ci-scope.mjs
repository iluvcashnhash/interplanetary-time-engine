import { readFileSync } from 'node:fs';

// Consume git diff --name-only -z so spaces and newlines stay inside a path.
// Unknown paths require browser coverage; only known documentation is exempt.
const paths = readFileSync(0, 'utf8').split('\0').filter(Boolean);
const documentationOnly = path => path === 'LICENSE' ||
  (!path.includes('/') && path.endsWith('.md')) ||
  (path.startsWith('docs/') && /\.(?:md|txt|png|jpe?g|svg|webp|gif|pdf)$/.test(path));

process.stdout.write(`${paths.some(path => !documentationOnly(path))}\n`);
