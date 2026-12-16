import { copyFile, mkdir } from 'node:fs/promises';

// Copy the grammars and queries from the locked upstream packages without
// distributing their native Node bindings.
const output = new URL('./dist/tree-sitter/', import.meta.url);
const modules = new URL('./node_modules/', import.meta.url);
const packages = {
  'tree-sitter-javascript': ['LICENSE', 'queries/highlights.scm', 'queries/highlights-jsx.scm'],
  'tree-sitter-rust': ['LICENSE', 'queries/highlights.scm', 'tree-sitter-rust.wasm'],
  'tree-sitter-typescript': ['LICENSE', 'queries/highlights.scm', 'tree-sitter-typescript.wasm', 'tree-sitter-tsx.wasm'],
};

for (const [pkg, files] of Object.entries(packages)) {
  for (const file of files) {
    const relative = `${pkg}/${file}`;
    const destination = new URL(relative, output);
    await mkdir(new URL('.', destination), { recursive: true });
    await copyFile(new URL(relative, modules), destination);
  }
}
