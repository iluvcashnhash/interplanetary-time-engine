import { copyFile, mkdir, readdir } from 'node:fs/promises';

const source = new URL('../demo/', import.meta.url);
const destination = new URL('../dist/demo/', import.meta.url);
let files;
try {
  files = await readdir(source, { withFileTypes: true });
} catch (error) {
  if (error.code !== 'ENOENT') {
    throw error;
  }
  files = [];
}

const assets = files.filter((file) => file.isFile() && /\.(html|css)$/.test(file.name));
if (assets.length > 0) {
  await mkdir(destination, { recursive: true });
  await Promise.all(assets.map(({ name }) => copyFile(
    new URL(encodeURIComponent(name), source),
    new URL(encodeURIComponent(name), destination),
  )));
}
