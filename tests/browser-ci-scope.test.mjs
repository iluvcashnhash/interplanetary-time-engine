import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/browser-ci-scope.mjs', import.meta.url));
const cases = [
  ['no changes', [], false],
  ['documentation and screenshots only', ['README.md', 'README.ru.md', 'docs/api.md', 'docs/images/sandbox.png', 'LICENSE'], false],
  ['source change alongside docs', ['docs/api.md', 'src/snapshot.ts'], true],
  ['demo styles', ['demo/styles.css'], true],
  ['CI and dependency changes', ['.github/workflows/ci.yml', 'package-lock.json'], true],
  ['unknown paths fail closed', ['new-directory/unknown.file'], true],
  ['executable files inside docs fail closed', ['docs/example.mjs'], true],
  ['filenames with spaces', ['docs/usage guide.md'], false],
  ['newline in a runtime filename', ['demo/custom\nnotes.md'], true],
  ['newline in one documentation filename', ['docs/one\ntwo.md'], false],
];

for (const [name, files, required] of cases) {
  test(`browser CI scope: ${name}`, () => {
    const input = files.length === 0 ? '' : `${files.join('\0')}\0`;
    const result = spawnSync(process.execPath, [script], { input, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), String(required));
  });
}
