import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const gameDir = path.resolve(__dirname, '..');
const entryFile = path.join(gameDir, 'src/main.js');
const templateFile = path.join(gameDir, 'index.html');
const tmpBundle = path.join(gameDir, 'dist.bundle.js');
const distDir = path.join(gameDir, 'dist');
const distHtml = path.join(distDir, 'portais-de-luz.html');
const deliverablesDir = '/workspace/deliverables';
const deliverableHtml = path.join(deliverablesDir, 'sky-portals-etapa2.html');

const localEsbuild = path.join(
  gameDir,
  'node_modules/.bin',
  process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild'
);
const esbuildBin = fs.existsSync(localEsbuild) ? localEsbuild : '/app/node_modules/.bin/esbuild';
const extraNodePath = fs.existsSync('/app/node_modules') ? '/app/node_modules' : '';
const nodePath = [path.join(gameDir, 'node_modules'), extraNodePath].filter(Boolean).join(path.delimiter);

if (esbuild?.buildSync) {
  esbuild.buildSync({
    entryPoints: [entryFile],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    minify: true,
    outfile: tmpBundle,
  });
} else {
  execFileSync(
    esbuildBin,
    [
      entryFile,
      '--bundle',
      '--format=iife',
      '--target=es2020',
      '--minify',
      `--outfile=${tmpBundle}`,
    ],
    {
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, NODE_PATH: nodePath },
    }
  );
}

const bundledJs = fs.readFileSync(tmpBundle, 'utf8');
const templateHtml = fs.readFileSync(templateFile, 'utf8');
const standaloneHtml = templateHtml.replace(
  '<script type="module" src="/src/main.js"></script>',
  () => `<script>${bundledJs}</script>`
);

fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(distHtml, standaloneHtml, 'utf8');
if (fs.existsSync(deliverablesDir)) {
  fs.writeFileSync(deliverableHtml, standaloneHtml, 'utf8');
}
fs.unlinkSync(tmpBundle);

const sizeKb = (Buffer.byteLength(standaloneHtml, 'utf8') / 1024).toFixed(1);
console.log(`Build de Portais de Luz concluído com sucesso! (${sizeKb} KB)`);
console.log(`- Arquivo autossuficiente: ${distHtml}`);
