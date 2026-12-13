import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/release-publish-scope.mjs', import.meta.url));

test('release publication scope uses version intent across the complete push', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'ite-release-scope-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: directory, encoding: 'utf8' }).trim();
  git('init', '-q');
  const commit = (version, testCommand) => {
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ version, scripts: { test: testCommand } }));
    git('add', 'package.json');
    git('-c', 'user.name=Scope Test', '-c', 'user.email=scope-test@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Scope fixture');
    return git('rev-parse', 'HEAD');
  };
  const initial = commit('0.2.0', 'node old-tests.mjs');
  const scriptsOnly = commit('0.2.0', 'node all-tests.mjs');
  const newVersion = commit('0.2.1', 'node all-tests.mjs');
  const laterEdit = commit('0.2.1', 'node changed-tests.mjs');
  const invalidVersion = commit('not-a-version', 'node changed-tests.mjs');
  const cases = [
    ['unchanged version after script edit', 'push', initial, scriptsOnly, false],
    ['new version', 'push', scriptsOnly, newVersion, true],
    ['version bump followed by another commit', 'push', scriptsOnly, laterEdit, true],
    ['later edit after an already released version', 'push', newVersion, laterEdit, false],
    ['pull request does not publish', 'pull_request', scriptsOnly, newVersion, false],
    ['explicit manual retry', 'workflow_dispatch', '', laterEdit, true],
    ['new branch without comparison history', 'push', '0'.repeat(40), laterEdit, false],
    ['missing base', 'push', '', laterEdit, false],
    ['unavailable base object', 'push', 'f'.repeat(40), laterEdit, false],
    ['malformed base revision', 'push', '--help', laterEdit, false],
    ['malformed head revision', 'push', scriptsOnly, '--help', false],
    ['invalid version metadata', 'push', scriptsOnly, invalidVersion, false],
  ];
  for (const [name, eventName, before, head, expected] of cases) {
    await t.test(name, () => {
      const result = spawnSync(process.execPath, [script], {
        cwd: directory, encoding: 'utf8',
        env: { ...process.env, GITHUB_EVENT_NAME: eventName, ITE_BASE_SHA: before, ITE_HEAD_SHA: head },
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), String(expected));
    });
  }
});
