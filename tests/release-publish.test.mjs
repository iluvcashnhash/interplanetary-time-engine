import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { publishRelease } from '../scripts/publish-release.mjs';

const commit = 'a'.repeat(40);
const input = { tag: 'v0.2.0', commit, notes: 'Reviewed release notes', assets: [
  { name: 'demo.zip', bytes: Buffer.from('verified demo'), contentType: 'application/zip' },
  { name: 'SHA256SUMS', bytes: Buffer.from('verified checksum'), contentType: 'text/plain' },
] };
const metadata = asset => ({ name: asset.name, state: 'uploaded', size: asset.bytes.length,
  digest: `sha256:${createHash('sha256').update(asset.bytes).digest('hex')}` });

function github({ tagCommit = null, release = null, corruptUpload = false, failUpload = false } = {}) {
  const writes = [];
  const request = async (method, path, body, options = {}) => {
    if (method !== 'GET') writes.push({ method, path, body });
    if (path.startsWith('/git/ref/tags/')) return tagCommit ? { object: { type: 'commit', sha: tagCommit } } : null;
    if (method === 'GET' && path.startsWith('/releases?')) return release ? [structuredClone(release)] : [];
    if (method === 'GET' && path === '/releases/1') return structuredClone(release);
    if (method === 'POST' && path === '/releases') {
      release = { id: 1, ...body, assets: [], html_url: 'https://github.com/example/repo/releases/tag/v0.2.0' };
      return structuredClone(release);
    }
    if (options.upload) {
      if (failUpload) throw new Error('GitHub upload returned HTTP 503');
      const name = new URL(`https://uploads.github.com${path}`).searchParams.get('name');
      const asset = metadata({ name, bytes: body });
      if (corruptUpload) asset.digest = `sha256:${'0'.repeat(64)}`;
      release.assets.push(asset);
      return asset;
    }
    if (method === 'PATCH' && path === '/releases/1') {
      assert.equal(release.assets.length, input.assets.length, 'No publication before all uploads');
      release.draft = body.draft;
      tagCommit = release.target_commitish;
      return structuredClone(release);
    }
    throw new Error(`Unexpected request ${method} ${path}`);
  };
  return { request, writes, state: () => release };
}

test('publication happens only after every asset passes GitHub checksum verification', async () => {
  const api = github();
  const release = await publishRelease(input, api.request);
  assert.equal(release.draft, false);
  assert.equal(api.writes[0].body.draft, true);
  assert.equal(api.writes.at(-1).method, 'PATCH');
});

test('an interrupted upload leaves the release private as a draft', async () => {
  const api = github({ failUpload: true });
  await assert.rejects(publishRelease(input, api.request), /HTTP 503/);
  assert.equal(api.state().draft, true);
  assert.ok(api.writes.every(write => write.method !== 'PATCH'));
});

test('an uploaded checksum mismatch cannot publish a release', async () => {
  const api = github({ corruptUpload: true });
  await assert.rejects(publishRelease(input, api.request), /checksum differs/);
  assert.ok(api.writes.every(write => write.method !== 'PATCH'));
});

test('an existing tag for another commit is never moved or overwritten', async () => {
  const api = github({ tagCommit: 'b'.repeat(40) });
  await assert.rejects(publishRelease(input, api.request), /Refusing to move/);
  assert.deepEqual(api.writes, []);
});

test('rerunning an already matching published release makes no writes', async () => {
  const api = github({ tagCommit: commit, release: { id: 1, tag_name: input.tag, draft: false,
    target_commitish: commit, body: input.notes, assets: input.assets.map(metadata) } });
  await publishRelease(input, api.request);
  assert.deepEqual(api.writes, []);
});

test('a different existing draft is preserved without writes', async () => {
  const api = github({ release: { id: 1, tag_name: input.tag, draft: true,
    target_commitish: 'b'.repeat(40), body: input.notes, assets: [] } });
  await assert.rejects(publishRelease(input, api.request), /another commit/);
  assert.deepEqual(api.writes, []);
});
