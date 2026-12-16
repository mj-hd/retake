import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Mermaid's upstream browser bundles inline their own DOMPurify. Bundle the
// package's core entry instead so npm's locked DOMPurify override takes effect.
const directory = fileURLToPath(new URL('.', import.meta.url));
const output = join(directory, 'dist/mermaid.js');
const { metafile, outputFiles } = await build({
  absWorkingDir: directory,
  stdin: {
    contents: 'import mermaid from "mermaid"; window.mermaid = mermaid;',
    resolveDir: directory,
  },
  outfile: output,
  bundle: true,
  write: false,
  metafile: true,
  minify: true,
  legalComments: 'inline',
  platform: 'browser',
  format: 'iife',
});

// Check the modules that actually contributed bytes, not just package-lock.
const [built] = Object.values(metafile.outputs);
const sources = Object.keys(built.inputs);
const purifier = sources.filter((file) => /(?:^|\/)node_modules\/dompurify\/dist\//.test(file));
if (sources.some((file) => /\/mermaid\/dist\/mermaid\.(?:esm\.|min\.)/.test(file)) ||
    purifier.length !== 1) {
  throw new Error('Expected Mermaid core and exactly one external DOMPurify module in the bundle');
}
const manifest = JSON.parse(await readFile(resolve(directory, dirname(purifier[0]), '../package.json'), 'utf8'));
const config = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
if (manifest.version !== config.overrides.mermaid.dompurify) {
  throw new Error(`Unexpected DOMPurify version in Mermaid bundle: ${manifest.version}`);
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, outputFiles[0].contents);
