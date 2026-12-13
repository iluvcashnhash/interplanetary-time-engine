import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, version as esbuildVersion } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'release-artifacts');
const environment = { ...process.env, TZ: 'UTC', npm_config_update_notifier: 'false' };

function run(command, args, cwd = root) {
  try {
    return execFileSync(command, args, {
      cwd, env: environment, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (error) {
    const detail = [error.stdout, error.stderr].filter(Boolean).join('\n').trim();
    throw new Error(`${command} ${args.join(' ')} failed${detail ? `:\n${detail}` : ''}`, { cause: error });
  }
}

function npm(args) {
  return process.env.npm_execpath
    ? run(process.execPath, [process.env.npm_execpath, ...args])
    : run('npm', args);
}

async function filesBelow(directory, prefix = '') {
  const files = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix + item.name;
    if (item.isDirectory()) files.push(...await filesBelow(join(directory, item.name), `${relative}/`));
    else if (item.isFile()) files.push(relative);
    else throw new Error(`Release input must be a regular file: ${join(directory, item.name)}`);
  }
  return files.sort();
}

function replaceOnce(text, search, replacement) {
  assert.equal(text.split(search).length, 2, `Expected exactly one HTML entry: ${search}`);
  return text.replace(search, () => replacement);
}

async function describeAsset(name, kind) {
  const bytes = await readFile(join(output, name));
  return { name, kind, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function main() {
  assert.equal(process.argv.length, 2, 'Usage: node scripts/package-release.mjs');
  const packageJson = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
  const { name, version } = packageJson;
  assert.match(name, /^[a-z0-9][a-z0-9-]*$/, 'Release filenames require an unscoped package name');
  assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/, 'Invalid release version');
  assert.equal(lock.version, version, 'package-lock.json version must match package.json');
  assert.equal(lock.packages?.['']?.version, version, 'Lockfile root version must match package.json');
  assert.equal(lock.name, name, 'Lockfile package name must match package.json');

  const status = run('git', ['status', '--porcelain', '--untracked-files=normal']);
  assert.equal(status, '', `Release packaging requires a clean committed checkout:\n${status}`);
  const commit = run('git', ['rev-parse', 'HEAD']);
  const tree = run('git', ['rev-parse', 'HEAD^{tree}']);
  const committedPackage = JSON.parse(run('git', ['show', 'HEAD:package.json']));
  assert.equal(committedPackage.version, version, 'Release version must be committed');
  assert.equal(committedPackage.name, name, 'Release package name must be committed');
  if (process.env.RELEASE_TAG) assert.equal(process.env.RELEASE_TAG, `v${version}`, 'Tag and package version differ');
  const epoch = Number(run('git', ['show', '-s', '--format=%ct', 'HEAD']));
  assert.ok(Number.isSafeInteger(epoch) && epoch >= 315532800, 'Commit timestamp must fit the ZIP date range');
  const committedAt = new Date(epoch * 1000).toISOString();

  // Rebuild here so an old ignored dist directory cannot silently become a release.
  console.log(npm(['run', 'build']));
  const sourceModules = (await filesBelow(join(root, 'src')))
    .filter(file => file.endsWith('.ts') && !file.endsWith('.d.ts'));
  const expectedModules = sourceModules.flatMap(file => [file.slice(0, -3) + '.js', file.slice(0, -3) + '.d.ts']).sort();
  assert.deepEqual(await filesBelow(join(root, 'dist', 'src')), expectedModules,
    'dist/src contains stale or unexpected files; use a fresh checkout to package a release');

  const bundled = await build({
    absWorkingDir: root,
    entryPoints: ['dist/demo/app.js'],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
    metafile: true,
  });
  assert.equal(bundled.outputFiles.length, 1, 'Offline demo must have one JavaScript bundle');
  for (const artifact of Object.values(bundled.metafile.outputs)) {
    assert.equal(artifact.imports.length, 0, 'Offline demo must not depend on external modules');
  }
  const script = bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const css = (await readFile(join(root, 'dist', 'demo', 'styles.css'), 'utf8')).replace(/<\/style/gi, '<\\/style');
  let html = await readFile(join(root, 'dist', 'demo', 'index.html'), 'utf8');
  html = replaceOnce(html, '<link rel="stylesheet" href="./styles.css">', `<style>\n${css}\n</style>`);
  html = replaceOnce(html, '<script type="module" src="./app.js"></script>', '');
  // A classic IIFE runs immediately, unlike the original deferred module in <head>.
  html = replaceOnce(html, '</body>', `<script>\n${script}\n</script>\n</body>`);

  await mkdir(output, { recursive: true });
  const temporary = await mkdtemp(join(tmpdir(), 'ite-release-'));
  try {
    const prefix = `${name}-${version}`;
    const demoName = `${prefix}-demo.zip`;
    const sourceName = `${prefix}-source.zip`;
    const demoFolder = `${prefix}-demo`;
    const demoPath = join(temporary, demoFolder);
    await mkdir(demoPath);
    await writeFile(join(demoPath, 'index.html'), html, { mode: 0o644 });
    await copyFile(join(root, 'LICENSE'), join(demoPath, 'LICENSE'));
    const instructions = await readFile(join(root, 'release', 'START-HERE.md'), 'utf8');
    await writeFile(join(demoPath, 'START-HERE.md'), instructions
      .replaceAll('{{VERSION}}', version).replaceAll('{{COMMIT}}', commit), { mode: 0o644 });
    await writeFile(join(demoPath, 'RELEASE.json'), JSON.stringify({
      schema: 'ite.release.v1', name, version, source: { commit, tree, committedAt },
    }, null, 2) + '\n', { mode: 0o644 });
    const demoFiles = (await filesBelow(demoPath)).map(file => `${demoFolder}/${file}`);
    for (const file of demoFiles) {
      await chmod(join(temporary, file), 0o644);
      await utimes(join(temporary, file), epoch, epoch);
    }
    // -X omits extra filesystem attributes; UTC + commit mtimes make repeated builds stable.
    const temporaryDemoZip = join(temporary, demoName);
    run('zip', ['-X', '-q', '-9', temporaryDemoZip, ...demoFiles], temporary);
    await copyFile(temporaryDemoZip, join(output, demoName));

    run('git', ['archive', '--format=zip', `--prefix=${prefix}-source/`, `--output=${join(output, sourceName)}`, commit]);
    const packed = JSON.parse(npm(['pack', '--ignore-scripts', '--json', '--pack-destination', temporary]));
    assert.equal(packed.length, 1, 'Expected one npm package');
    assert.equal(packed[0].name, name, 'Unexpected packed package name');
    assert.equal(packed[0].version, version, 'Unexpected packed package version');
    assert.equal(packed[0].filename, `${prefix}.tgz`, 'Unexpected npm archive filename');
    const libraryName = packed[0].filename;
    await copyFile(join(temporary, libraryName), join(output, libraryName));

    const assets = await Promise.all([
      describeAsset(demoName, 'offline-browser-demo'),
      describeAsset(sourceName, 'source'),
      describeAsset(libraryName, 'npm-package'),
    ]);
    const manifest = {
      schema: 'ite.release.v1', name, version, tag: `v${version}`,
      source: { commit, tree, committedAt },
      build: { node: process.version, esbuild: esbuildVersion },
      requirements: {
        demo: 'Current browser with JavaScript and BigInt; no Node.js or network needed',
        library: `Node.js ${packageJson.engines.node}`,
        source: `Node.js ${packageJson.engines.node}, npm and Git`,
      },
      assets,
    };
    await writeFile(join(output, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    const checksums = [...assets, await describeAsset('release-manifest.json', 'manifest')]
      .sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
      .map(asset => `${asset.sha256}  ${asset.name}`).join('\n') + '\n';
    await writeFile(join(output, 'SHA256SUMS'), checksums);
    console.log(`Release ${manifest.tag} from ${commit}`);
    console.log(checksums.trim());
    console.log(`Assets: ${output}`);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

await main();
