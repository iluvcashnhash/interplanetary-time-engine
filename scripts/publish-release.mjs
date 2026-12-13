import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function resolveTag(request, tag) {
  const ref = await request('GET', `/git/ref/tags/${encodeURIComponent(tag)}`, undefined, { allow404: true });
  if (!ref) return null;
  let object = ref.object;
  for (let depth = 0; object.type === 'tag' && depth < 5; depth++) {
    object = (await request('GET', `/git/tags/${object.sha}`)).object;
  }
  assert.equal(object.type, 'commit', 'Release tag must resolve to a commit');
  return object.sha;
}

function verifyAssets(release, assets) {
  assert.equal(release.assets.length, assets.length, 'Release has missing or unexpected assets');
  for (const asset of assets) {
    const matches = release.assets.filter(item => item.name === asset.name);
    assert.equal(matches.length, 1, `Expected exactly one uploaded ${asset.name}`);
    assert.equal(matches[0].state, 'uploaded', `${asset.name} is not completely uploaded`);
    assert.equal(matches[0].size, asset.bytes.length, `${asset.name} size differs`);
    assert.equal(matches[0].digest, `sha256:${digest(asset.bytes)}`, `${asset.name} checksum differs`);
  }
}

// The request adapter is injected so publication failures can be tested without remote writes.
export async function publishRelease({ tag, commit, notes, assets }, request) {
  const existingCommit = await resolveTag(request, tag);
  assert.ok(existingCommit === null || existingCommit === commit, 'Refusing to move an existing release tag');
  let release;
  for (let page = 1; ; page++) {
    const releases = await request('GET', `/releases?per_page=100&page=${page}`);
    const matches = releases.filter(item => item.tag_name === tag);
    assert.ok(matches.length <= 1, 'Multiple releases already use this tag');
    if (matches.length) { [release] = matches; break; }
    if (releases.length < 100) break;
  }
  if (release) {
    release = await request('GET', `/releases/${release.id}`);
    if (!release.draft) {
      assert.equal(existingCommit, commit, 'Published tag differs from the validated commit');
      verifyAssets(release, assets);
      return release;
    }
    assert.equal(release.target_commitish, commit, 'Existing draft belongs to another commit');
    assert.equal(release.body, notes, 'Existing draft has different release notes');
  } else {
    release = await request('POST', '/releases', {
      tag_name: tag, target_commitish: commit,
      name: `Interplanetary Time Engine ${tag}`, body: notes,
      draft: true, prerelease: false,
    });
  }
  for (const asset of assets) {
    const existing = release.assets.filter(item => item.name === asset.name);
    assert.ok(existing.length <= 1, `Duplicate draft asset ${asset.name}`);
    if (existing.length) {
      verifyAssets({ assets: existing }, [asset]);
      continue;
    }
    await request('POST', `/releases/${release.id}/assets?name=${encodeURIComponent(asset.name)}`,
      asset.bytes, { upload: true, contentType: asset.contentType });
  }
  release = await request('GET', `/releases/${release.id}`);
  verifyAssets(release, assets);
  const beforePublish = await resolveTag(request, tag);
  assert.ok(beforePublish === null || beforePublish === commit, 'Release tag changed during upload');
  const published = await request('PATCH', `/releases/${release.id}`, { draft: false, make_latest: 'true' });
  assert.equal(published.draft, false, 'Release remained a draft');
  assert.equal(await resolveTag(request, tag), commit, 'Published tag differs from the validated commit');
  return published;
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { GITHUB_ACTIONS, GITHUB_REF, GITHUB_REPOSITORY, GITHUB_SHA, GH_TOKEN } = process.env;
  assert.equal(GITHUB_ACTIONS, 'true', 'Publish through the checked GitHub Actions workflow');
  assert.equal(GITHUB_REF, 'refs/heads/main', 'Only main can publish releases');
  assert.match(GITHUB_REPOSITORY ?? '', /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  assert.match(GITHUB_SHA ?? '', /^[a-f0-9]{40}$/);
  assert.ok(GH_TOKEN, 'The release job needs its repository token');
  const output = join(root, 'release-artifacts');
  const manifest = JSON.parse(await readFile(join(output, 'release-manifest.json'), 'utf8'));
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.schema, 'ite.release.v1');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'This workflow publishes numbered stable releases');
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.tag, `v${pkg.version}`);
  assert.equal(manifest.source.commit, GITHUB_SHA, 'Artifacts came from a different commit');
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), GITHUB_SHA);
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { cwd: root, encoding: 'utf8' }).trim(), manifest.source.tree);

  const prefix = `${pkg.name}-${pkg.version}`;
  const names = [`${prefix}-demo.zip`, `${prefix}-source.zip`, `${prefix}.tgz`, 'release-manifest.json', 'SHA256SUMS'];
  assert.deepEqual(manifest.assets.map(asset => asset.name).sort(), names.slice(0, 3).sort());
  const checksumText = await readFile(join(output, 'SHA256SUMS'), 'utf8');
  const checksums = new Map(checksumText.trim().split('\n').map(line => {
    const match = /^([a-f0-9]{64})  ([A-Za-z0-9_.-]+)$/.exec(line);
    assert.ok(match, 'Invalid checksum entry');
    return [match[2], match[1]];
  }));
  assert.equal(checksums.size, 4);
  const assets = [];
  for (const name of names) {
    const path = join(output, name);
    assert.ok((await lstat(path)).isFile(), 'Only regular release files may be uploaded');
    const bytes = await readFile(path);
    if (name !== 'SHA256SUMS') assert.equal(checksums.get(name), digest(bytes), `${name} changed after verification`);
    assets.push({ name, bytes, contentType: name.endsWith('.zip') ? 'application/zip'
      : name.endsWith('.tgz') ? 'application/gzip' : name.endsWith('.json') ? 'application/json' : 'text/plain' });
  }
  const notes = await readFile(join(root, 'release', `v${pkg.version}.md`), 'utf8');
  assert.ok(notes.trim(), 'Release notes cannot be empty');
  const request = async (method, path, body, options = {}) => {
    const origin = options.upload ? 'https://uploads.github.com' : 'https://api.github.com';
    const response = await fetch(`${origin}/repos/${GITHUB_REPOSITORY}${path}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(120_000),
      headers: {
        Accept: 'application/vnd.github+json', Authorization: `Bearer ${GH_TOKEN}`,
        'X-GitHub-Api-Version': '2026-03-10',
        ...(body === undefined ? {} : { 'Content-Type': options.contentType ?? 'application/json' }),
      },
      ...(body === undefined ? {} : { body: options.upload ? body : JSON.stringify(body) }),
    });
    if (response.status === 404 && options.allow404) return null;
    assert.ok(response.ok, `GitHub ${method} ${path} returned HTTP ${response.status}`);
    return response.json();
  };
  const release = await publishRelease({ tag: manifest.tag, commit: GITHUB_SHA, notes, assets }, request);
  console.log(`Published ${release.html_url}`);
}

if (import.meta.main) await main();
