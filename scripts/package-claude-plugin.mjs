#!/usr/bin/env node
// Package an already signed/notarized arm64 app; never build or install it.
// MCPB is a ZIP plus a manifest. Use the OS zip command, without npm packages.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MCPB_NAME = 'retake-macos-aarch64.mcpb';
export const PLUGIN_NAME = 'retake-claude-plugin-macos-aarch64.zip';
export const CATALOG_NAME = 'retake-claude-marketplace.json';
const RELEASE_BASE = 'https://github.com/mj-hd/retake/releases/download';

export const readJson = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
const writeJson = (filename, data) => {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o644 });
};

export function metadata(root, version) {
  const plugin = readJson(path.join(root, '.claude-plugin/plugin.json'));
  const manifest = readJson(path.join(root, 'packaging/mcpb/manifest.json'));
  const catalog = readJson(path.join(root, '.claude-plugin/marketplace.json'));
  const appConfig = readJson(path.join(root, 'ui/src-tauri/tauri.conf.json'));
  for (const [name, data] of [['plugin', plugin], ['MCPB', manifest], ['app', appConfig]]) {
    if (data.version !== version) throw new Error(`${name} version ${data.version} does not match ${version}`);
  }
  const source = catalog.plugins[0].source;
  if (source.source !== 'archive' || source.url !== `${RELEASE_BASE}/v${version}/${PLUGIN_NAME}`) {
    throw new Error("Marketplace source must point at this version's plugin ZIP");
  }
  if (source.sha256 !== undefined) throw new Error('Source catalog must not contain a stale build digest');
  if (plugin.mcpServers !== './servers/retake.mcpb') {
    throw new Error('Plugin must load the MCPB shipped inside its ZIP');
  }
  return { plugin, manifest, catalog };
}

export function treeEntries(directory) {
  // Never dereference a link and silently change a signed app on extraction.
  const entries = [];
  function visit(current) {
    for (const name of fs.readdirSync(current).sort()) {
      const source = path.join(current, name);
      const stat = fs.lstatSync(source);
      if (stat.isSymbolicLink()) throw new Error(`Symlinks cannot be packaged without changing the app: ${source}`);
      if (!stat.isFile() && !stat.isDirectory()) throw new Error(`Unsupported bundle entry: ${source}`);
      entries.push({ source, relative: path.relative(directory, source), stat });
      if (stat.isDirectory()) visit(source);
    }
  }
  if (!fs.lstatSync(directory).isDirectory()) throw new Error(`Expected a directory: ${directory}`);
  visit(directory);
  return entries;
}

export function checkPluginLimits(archiveSize, entries) {
  // Claude Code's documented archive-source download/extraction limits.
  if (archiveSize > 256 * 1024 ** 2) throw new Error("Plugin ZIP exceeds Claude Code's 256 MiB download limit");
  const files = entries.filter(entry => entry.stat.isFile());
  const total = files.reduce((sum, entry) => sum + entry.stat.size, 0);
  if (entries.length > 100_000 || total > 1024 ** 3) throw new Error("Plugin ZIP exceeds Claude Code's extraction limits");
  if (files.some(entry => entry.stat.size > 512 * 1024 ** 2)) throw new Error('Plugin ZIP contains a file larger than 512 MiB');
  if (total > 50 * archiveSize) throw new Error("Plugin ZIP exceeds Claude Code's compression-ratio limit");
}

export async function sha256(filename) {
  const digest = createHash('sha256');
  for await (const block of fs.createReadStream(filename)) digest.update(block);
  return digest.digest('hex');
}

export async function packagePlugin({ root = ROOT, app, output, version, run = execFileSync }) {
  const { plugin, manifest, catalog } = metadata(root, version);
  app = fs.realpathSync(app);
  output = path.resolve(output);
  if (path.basename(app) !== 'Retake.app') throw new Error('Expected the signed Retake.app');
  const info = JSON.parse(run('/usr/bin/plutil', [
    '-convert', 'json', '-o', '-', path.join(app, 'Contents/Info.plist'),
  ], { encoding: 'utf8' }));
  if (info.CFBundleShortVersionString !== version) throw new Error('Signed app version does not match the plugin');
  if (info.CFBundleExecutable !== 'retake-desktop') throw new Error('Unexpected app executable');
  const required = [
    'Contents/MacOS/retake-desktop',
    'Contents/Resources/runtime/node',
    'Contents/Resources/chromium/chrome-headless-shell',
    'Contents/Resources/runtime/LICENSE',
    'Contents/Resources/workers/web-capture/index.js',
    'Contents/Resources/workers/web-capture/node_modules/playwright/package.json',
    'Contents/Resources/ui/dist/index.html',
  ];
  for (const relative of required) {
    const filename = path.join(app, relative);
    const info = fs.statSync(filename, { throwIfNoEntry: false });
    if (!info?.isFile() || info.size === 0) {
      throw new Error(`Required bundled runtime file is missing or empty: ${relative}`);
    }
  }
  for (const relative of required.slice(0, 3)) {
    if (!(fs.statSync(path.join(app, relative)).mode & 0o111)) {
      throw new Error(`Bundled executable is not executable: ${relative}`);
    }
  }
  // Validate input trees before writing anything; do not filter the sealed app.
  treeEntries(app);
  const skillSource = path.join(root, '.agents/skills/retake');
  const skillEntries = treeEntries(skillSource);
  if (!skillEntries.some(entry => entry.relative === 'SKILL.md' && entry.stat.isFile())) {
    throw new Error('Retake skill is missing');
  }
  fs.mkdirSync(output, { recursive: true });
  const staging = fs.mkdtempSync(path.join(output, '.retake-plugin-'));
  const copy = (source, destination) => fs.cpSync(source, destination, { recursive: true });
  // ZIPOPT can change zip's behavior even when every argument is explicit.
  const zipEnv = { ...process.env };
  delete zipEnv.ZIPOPT;
  try {
    const bundleDirectory = path.join(staging, 'bundle');
    writeJson(path.join(bundleDirectory, 'manifest.json'), manifest);
    fs.mkdirSync(path.join(bundleDirectory, 'server'));
    copy(path.join(root, 'packaging/mcpb/start.sh'), path.join(bundleDirectory, 'server/start.sh'));
    copy(app, path.join(bundleDirectory, 'server/Retake.app'));
    const mcpb = path.join(staging, MCPB_NAME);
    run('/usr/bin/zip', ['-q', '-r', '-9', mcpb, 'manifest.json', 'server'], {
      cwd: bundleDirectory, env: zipEnv, stdio: 'pipe',
    });

    const pluginDirectory = path.join(staging, 'plugin');
    writeJson(path.join(pluginDirectory, '.claude-plugin/plugin.json'), plugin);
    fs.mkdirSync(path.join(pluginDirectory, 'servers'));
    copy(mcpb, path.join(pluginDirectory, 'servers/retake.mcpb'));
    copy(skillSource, path.join(pluginDirectory, '.agents/skills/retake'));
    for (const name of ['README.md', 'README.ja.md', 'LICENSE']) copy(path.join(root, name), path.join(pluginDirectory, name));
    const pluginZip = path.join(staging, PLUGIN_NAME);
    // Store the already-compressed MCPB rather than compressing it twice.
    run('/usr/bin/zip', ['-q', '-r', '-9', '-n', '.mcpb', pluginZip, '.'], {
      cwd: pluginDirectory, env: zipEnv, stdio: 'pipe',
    });
    checkPluginLimits(fs.statSync(pluginZip).size, treeEntries(pluginDirectory));

    // Release-local catalog pins the tag URL and the exact plugin ZIP digest.
    catalog.plugins[0].source.sha256 = await sha256(pluginZip);
    catalog.plugins[0].version = version;
    const catalogPath = path.join(staging, CATALOG_NAME);
    writeJson(catalogPath, catalog);
    const artifacts = [mcpb, pluginZip, catalogPath];
    for (const filename of artifacts) {
      const checksum = `${filename}.sha256`;
      fs.writeFileSync(checksum, `${await sha256(filename)}  ${path.basename(filename)}\n`);
    }
    // Only expose release files once all packaging and checks succeed.
    for (const filename of artifacts) {
      fs.renameSync(`${filename}.sha256`, path.join(output, `${path.basename(filename)}.sha256`));
      fs.renameSync(filename, path.join(output, path.basename(filename)));
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: {
      app: { type: 'string' }, output: { type: 'string', default: path.join(ROOT, 'dist') },
      version: { type: 'string' },
    } });
    if (!values.app || !values.version) throw new Error('Usage: node scripts/package-claude-plugin.mjs --app Retake.app --version vX.Y.Z [--output dist]');
    if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Package the Claude plugin on macOS Apple Silicon');
    await packagePlugin({ ...values, version: values.version.replace(/^v/, '') });
    console.log(`Packaged ${MCPB_NAME}, ${PLUGIN_NAME}, and ${CATALOG_NAME}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
