import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'release-artifacts');
const environment = { ...process.env, npm_config_update_notifier: 'false' };

function run(command, args, cwd = root) {
  try {
    return execFileSync(command, args, {
      cwd, env: environment, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const detail = [error.stdout, error.stderr].filter(Boolean).join('\n').trim();
    throw new Error(`${command} ${args.join(' ')} failed${detail ? `:\n${detail}` : ''}`, { cause: error });
  }
}

function npm(args, cwd) {
  return process.env.npm_execpath
    ? run(process.execPath, [process.env.npm_execpath, ...args], cwd)
    : run('npm', args, cwd);
}

const json = async file => JSON.parse(await readFile(file, 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function zipEntries(archive, prefix) {
  const entries = run('unzip', ['-Z1', archive]).trim().split('\n');
  assert.ok(entries.length > 0, 'Archive must contain files');
  assert.equal(new Set(entries).size, entries.length, 'Archive must not contain duplicate entries');
  for (const entry of entries) {
    assert.ok(entry.startsWith(prefix + '/'), `Unexpected archive root: ${entry}`);
    assert.ok(!entry.includes('\\') && !entry.split('/').some(part => part === '..' || part === '.'),
      `Unsafe archive path: ${entry}`);
  }
  return entries.filter(entry => !entry.endsWith('/')).map(entry => entry.slice(prefix.length + 1)).sort();
}

async function verifyLibrary(tarball, directory, name, version) {
  await mkdir(directory);
  await writeFile(join(directory, 'package.json'), JSON.stringify({ private: true, type: 'module' }) + '\n');
  npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--package-lock=false', tarball], directory);
  const installed = await json(join(directory, 'node_modules', name, 'package.json'));
  assert.equal(installed.version, version);
  assert.deepEqual(installed.dependencies ?? {}, {}, 'The library must have no runtime dependencies');
  assert.ok((await lstat(join(directory, 'node_modules', name, 'dist/src/index.js'))).isFile());
  assert.ok((await lstat(join(directory, 'node_modules', name, 'dist/src/index.d.ts'))).isFile());

  // Run the documented causal sequence from the installed tarball, not the repository build.
  const example = `import assert from 'node:assert/strict';
import { SECOND, Simulation, createScenario, replay } from ${JSON.stringify(name)};
const simulation = new Simulation(createScenario('round-trip'));
simulation.advanceTo(600n * SECOND);
assert.equal(simulation.view().messages.find(m => m.kind === 'request').receivedAtUs, 600n * SECOND);
simulation.advanceTo(720n * SECOND);
assert.equal(simulation.view().messages.find(m => m.kind === 'response').sentAtUs, 720n * SECOND);
const restored = Simulation.fromSnapshot(JSON.stringify(simulation.snapshot()));
restored.advanceTo(1320n * SECOND - 1n);
assert.equal(restored.view('earth').worlds.find(w => w.profile.id === 'earth').knowledge.some(r => r.from === 'mars'), false);
restored.advanceTo(1320n * SECOND);
const report = restored.view('earth').worlds.find(w => w.profile.id === 'earth').knowledge.find(r => r.from === 'mars');
assert.equal(report.observedAtUs, 720n * SECOND);
assert.equal(report.receivedAtUs, 1320n * SECOND);
assert.equal(report.facts.completedRequests, 1);
assert.deepEqual(replay(JSON.stringify(restored.exportReplay())).snapshot(), restored.snapshot());
console.log('Installed library: 600/720/1320-second round trip, snapshot and replay passed.');
`;
  await writeFile(join(directory, 'consumer.mjs'), example);
  console.log(run(process.execPath, ['consumer.mjs'], directory).trim());
  await writeFile(join(directory, 'consumer.ts'), `import { Simulation, createScenario, type SimulationView } from ${JSON.stringify(name)};
const simulation = new Simulation(createScenario('round-trip'));
const view: SimulationView = simulation.view('earth');
const timestamp: bigint = view.nowUs;
console.log(timestamp);
`);
  run(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '--strict',
    '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', 'consumer.ts'], directory);
  console.log('Installed library: public TypeScript declarations passed.');
}

async function verifyBrowser(entry) {
  const { PLAYWRIGHT_MODULE, PLAYWRIGHT_EXECUTABLE_PATH, PLAYWRIGHT_NO_SANDBOX } = process.env;
  const { chromium } = await import(PLAYWRIGHT_MODULE ?? 'playwright');
  const browser = await chromium.launch({
    headless: true,
    ...(PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: PLAYWRIGHT_EXECUTABLE_PATH } : {}),
    ...(PLAYWRIGHT_NO_SANDBOX === '1' ? { args: ['--no-sandbox'] } : {}),
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', offline: true });
    const page = await context.newPage();
    const errors = [];
    const network = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('request', request => { if (/^https?:/i.test(request.url())) network.push(request.url()); });
    const byId = id => page.locator(`#${id}`);
    const time = async () => BigInt(await byId('elapsed').getAttribute('data-microseconds'));
    const knowledge = world => page.locator(`[data-world="${world}"] .crew`).getAttribute('data-facts');
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    await page.goto(pathToFileURL(entry).href);
    await page.locator('[data-activity="paused"]').waitFor();
    assert.equal(await page.locator('.world').count(), 3, 'Standalone file renders all settlements');
    assert.equal(await time(), 0n);

    for (const language of ['en', 'ru']) {
      await page.locator(`[data-language="${language}"]`).click();
      assert.equal(await page.locator('html').getAttribute('lang'), language);
      for (const connected of [false, true]) {
        await byId('preset').selectOption('blackout');
        await byId('perspective').selectOption('observer');
        if (connected) await byId('link-toggle').click();
        await byId('from').selectOption('earth');
        await byId('to').selectOption('mars');
        const request = `Release check ${language} ${connected ? 'connected' : 'queued'}`;
        await byId('request-text').fill(request);
        await byId('send').click();
        const row = byId('signals').locator('.entry').filter({ hasText: request });
        assert.equal(await row.count(), 1);
        assert.equal(await row.getAttribute('data-signal-status'), connected ? 'inflight' : 'queued');
        assert.equal(await byId('request-text').inputValue(), '');
        assert.equal(await byId('request-feedback').textContent(), language === 'en'
          ? 'Request created. Follow its status in Signals.'
          : 'Запрос создан. Следите за его статусом в разделе «Сигналы».');
      }
      await page.setViewportSize({ width: 320, height: 900 });
      assert.equal(await overflow(), false, `${language} standalone demo fits a 320px screen`);
      await page.setViewportSize({ width: 1440, height: 900 });
    }

    await page.locator('[data-language="en"]').click();
    await byId('preset').selectOption('round-trip');
    await byId('perspective').selectOption('earth');
    for (const expected of [600_000_000n, 720_000_000n]) {
      await byId('next').click();
      assert.equal(await time(), expected);
      assert.equal(await knowledge('mars'), 'unknown', 'Earth cannot see remote work before the reply');
      assert.equal(await byId('network-signals').locator('[data-signal-id]').count(), 0);
    }
    await byId('next').click();
    assert.equal(await time(), 1_320_000_000n);
    assert.equal(await knowledge('mars'), 'report');
    assert.equal(await page.locator('[data-world="mars"] .facts dd').first().textContent(), '1');

    for (const format of ['snapshot', 'replay']) {
      const pending = page.waitForEvent('download');
      await byId(format).click();
      const download = await pending;
      const bytes = await readFile(await download.path());
      assert.equal(JSON.parse(bytes.toString('utf8')).schema, `ite.${format}.v1`);
      await byId('reset').click();
      assert.equal(await time(), 0n);
      await byId('import-file').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: bytes });
      await page.getByText('Simulation restored.', { exact: true }).waitFor();
      assert.equal(await time(), 1_320_000_000n);
      assert.equal(await knowledge('mars'), 'report');
    }
    assert.deepEqual(network, [], 'The standalone demo must not request network assets');
    assert.deepEqual(errors, [], 'The standalone demo must not log browser errors');
    console.log('Offline file:// demo: EN/RU, 320px layout, queueing, causality, JSON export/import passed.');
  } finally {
    await browser.close();
  }
}

async function main() {
  assert.equal(process.argv.length, 2, 'Usage: node scripts/verify-release.mjs');
  const pkg = await json(join(root, 'package.json'));
  const manifest = await json(join(output, 'release-manifest.json'));
  const { name, version } = pkg;
  const prefix = `${name}-${version}`;
  assert.equal(manifest.schema, 'ite.release.v1');
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, version);
  assert.equal(manifest.tag, `v${version}`);
  assert.equal(manifest.source.commit, run('git', ['rev-parse', 'HEAD']).trim(), 'Artifacts must come from this exact commit');
  assert.equal(manifest.source.tree, run('git', ['rev-parse', 'HEAD^{tree}']).trim());
  const expected = new Map([
    [`${prefix}-demo.zip`, 'offline-browser-demo'],
    [`${prefix}-source.zip`, 'source'],
    [`${prefix}.tgz`, 'npm-package'],
  ]);
  assert.equal(manifest.assets.length, expected.size);
  assert.deepEqual(manifest.assets.map(asset => asset.name).sort(), [...expected.keys()].sort());
  assert.deepEqual((await readdir(output)).sort(), [...expected.keys(), 'release-manifest.json', 'SHA256SUMS'].sort(),
    'Release output contains unexpected files; package from a fresh checkout or use a fresh output directory');
  const sums = new Map();
  for (const line of (await readFile(join(output, 'SHA256SUMS'), 'utf8')).trim().split('\n')) {
    const match = /^([a-f0-9]{64})  ([a-zA-Z0-9._-]+)$/.exec(line);
    assert.ok(match, `Invalid checksum line: ${line}`);
    assert.ok(!sums.has(match[2]), 'Checksum entries must be unique');
    sums.set(match[2], match[1]);
  }
  assert.deepEqual([...sums.keys()].sort(), [...expected.keys(), 'release-manifest.json'].sort());
  for (const [file, digest] of sums) assert.equal(hash(await readFile(join(output, file))), digest, `Checksum mismatch: ${file}`);
  for (const asset of manifest.assets) {
    assert.equal(asset.kind, expected.get(asset.name));
    assert.equal(asset.sha256, sums.get(asset.name));
    assert.equal(asset.bytes, (await lstat(join(output, asset.name))).size);
  }
  console.log(`Release ${manifest.tag}: all checksums and revision metadata passed.`);

  const temporary = await mkdtemp(join(tmpdir(), 'ite-release-verify-'));
  try {
    const sourceZip = join(output, `${prefix}-source.zip`);
    const sourceFiles = zipEntries(sourceZip, `${prefix}-source`);
    const tracked = run('git', ['ls-tree', '-rz', 'HEAD']).split('\0').filter(Boolean).map(record => {
      const match = /^(100644|100755) blob ([a-f0-9]{40})\t([\s\S]+)$/.exec(record);
      assert.ok(match, 'Source archive verification supports regular committed files only');
      return { file: match[3], sha: match[2] };
    });
    assert.deepEqual(sourceFiles, tracked.map(item => item.file).sort(), 'Source ZIP must contain exactly the committed files');
    run('unzip', ['-q', sourceZip, '-d', temporary]);
    for (const { file, sha } of tracked) {
      const path = join(temporary, `${prefix}-source`, file);
      assert.ok((await lstat(path)).isFile(), `Unexpected source file type: ${file}`);
      const bytes = await readFile(path);
      const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      assert.equal(blob, sha, `Source archive differs from the commit: ${file}`);
    }
    console.log(`Source ZIP: all ${tracked.length} committed files match Git blob hashes.`);
    const demoZip = join(output, `${prefix}-demo.zip`);
    assert.deepEqual(zipEntries(demoZip, `${prefix}-demo`), ['LICENSE', 'RELEASE.json', 'START-HERE.md', 'index.html']);
    run('unzip', ['-q', demoZip, '-d', temporary]);
    const demoRoot = join(temporary, `${prefix}-demo`);
    const demoMetadata = await json(join(demoRoot, 'RELEASE.json'));
    assert.equal(demoMetadata.name, name);
    assert.equal(demoMetadata.version, version);
    assert.deepEqual(demoMetadata.source, manifest.source);
    await verifyLibrary(join(output, `${prefix}.tgz`), join(temporary, 'consumer'), name, version);
    await verifyBrowser(join(demoRoot, 'index.html'));
    console.log(`Release ${manifest.tag}: verification complete.`);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

await main();
