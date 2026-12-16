// Offline tests with tiny fake apps. No builds, installs, or real MCP launches.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import {
  ROOT, MCPB_NAME, PLUGIN_NAME, CATALOG_NAME, readJson, metadata, treeEntries,
  checkPluginLimits, sha256, packagePlugin,
} from './package-claude-plugin.mjs';

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'retake-plugin-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'repo');
  const output = path.join(base, 'dist');
  for (const relative of [
    '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json',
    'packaging/mcpb/manifest.json', 'packaging/mcpb/start.sh',
    'ui/src-tauri/tauri.conf.json', '.agents/skills/retake/SKILL.md',
    'README.md', 'README.ja.md', 'LICENSE',
  ]) {
    const destination = path.join(root, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(ROOT, relative), destination);
  }
  const version = readJson(path.join(root, '.claude-plugin/plugin.json')).version;
  const app = path.join(base, 'signed app', 'Retake.app');
  fs.mkdirSync(path.join(app, 'Contents'), { recursive: true });
  // Inject only plutil's reader so the same fixtures can run on Linux in CI.
  const info = { CFBundleShortVersionString: version, CFBundleExecutable: 'retake-desktop' };
  fs.writeFileSync(path.join(app, 'Contents/Info.plist'), JSON.stringify(info));
  const run = (command, args, options) => command === '/usr/bin/plutil'
    ? fs.readFileSync(args.at(-1), 'utf8') : execFileSync(command, args, options);
  for (const relative of [
    'MacOS/retake-desktop', 'Resources/runtime/node', 'Resources/chromium/chrome-headless-shell',
    'Resources/runtime/LICENSE',
    'Resources/workers/web-capture/index.js',
    'Resources/workers/web-capture/node_modules/playwright/package.json',
    'Resources/ui/dist/index.html', '_CodeSignature/CodeResources',
  ]) {
    const filename = path.join(app, 'Contents', relative);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, `fixture: ${relative}`);
  }
  for (const relative of ['MacOS/retake-desktop', 'Resources/runtime/node', 'Resources/chromium/chrome-headless-shell']) {
    fs.chmodSync(path.join(app, 'Contents', relative), 0o755);
  }
  return { base, root, app, output, version, run };
}

function snapshot(directory) {
  return Object.fromEntries(treeEntries(directory).filter(entry => entry.stat.isFile())
    .map(entry => [entry.relative, fs.readFileSync(entry.source).toString('base64')]));
}

test('plugin contains the exact MCPB, skill, metadata, app bytes, and executable modes', async t => {
  const f = fixture(t);
  const before = snapshot(f.app);
  await packagePlugin(f);
  const plugin = path.join(f.base, 'extracted plugin');
  execFileSync('/usr/bin/unzip', ['-q', path.join(f.output, PLUGIN_NAME), '-d', plugin]);
  const pluginMetadata = readJson(path.join(plugin, '.claude-plugin/plugin.json'));
  assert.equal(pluginMetadata.mcpServers, './servers/retake.mcpb');
  assert.equal(pluginMetadata.version, f.version);
  assert.ok(fs.existsSync(path.join(plugin, '.agents/skills/retake/SKILL.md')));
  assert.equal(await sha256(path.join(plugin, 'servers/retake.mcpb')), await sha256(path.join(f.output, MCPB_NAME)));
  const bundle = path.join(f.base, 'extracted bundle');
  execFileSync('/usr/bin/unzip', ['-q', path.join(plugin, 'servers/retake.mcpb'), '-d', bundle]);
  const manifest = readJson(path.join(bundle, 'manifest.json'));
  assert.equal(manifest.version, f.version);
  assert.deepEqual(manifest.compatibility.platforms, ['darwin']);
  assert.deepEqual(manifest.server.mcp_config.args, ['${__dirname}/server/start.sh']);
  assert.deepEqual(snapshot(path.join(bundle, 'server/Retake.app')), before);
  assert.deepEqual(snapshot(f.app), before);
  for (const relative of [manifest.server.entry_point,
    'server/Retake.app/Contents/Resources/runtime/node',
    'server/Retake.app/Contents/Resources/chromium/chrome-headless-shell']) {
    assert.equal(fs.statSync(path.join(bundle, relative)).mode & 0o777, 0o755);
  }
  const entry = readJson(path.join(f.output, CATALOG_NAME)).plugins[0];
  assert.equal(entry.source.sha256, await sha256(path.join(f.output, PLUGIN_NAME)));
  assert.ok(entry.source.url.includes(`/v${f.version}/`));
  assert.equal(entry.version, f.version);
  for (const filename of [MCPB_NAME, PLUGIN_NAME, CATALOG_NAME]) {
    assert.equal(fs.readFileSync(path.join(f.output, `${filename}.sha256`), 'utf8'),
      `${await sha256(path.join(f.output, filename))}  ${filename}\n`);
  }
});

test('missing runtime fails without output', async t => {
  const f = fixture(t);
  fs.unlinkSync(path.join(f.app, 'Contents/Resources/runtime/node'));
  await assert.rejects(packagePlugin(f), /runtime file is missing/);
  assert.equal(fs.existsSync(f.output), false);
});

test('missing or empty Node.js license prevents packaging', async t => {
  const f = fixture(t);
  const license = path.join(f.app, 'Contents/Resources/runtime/LICENSE');
  fs.unlinkSync(license);
  await assert.rejects(packagePlugin(f), /runtime\/LICENSE/);
  fs.writeFileSync(license, '');
  await assert.rejects(packagePlugin(f), /runtime\/LICENSE/);
  assert.equal(fs.existsSync(f.output), false);
});

test('non-executable runtime fails', async t => {
  const f = fixture(t);
  fs.chmodSync(path.join(f.app, 'Contents/Resources/runtime/node'), 0o644);
  await assert.rejects(packagePlugin(f), /not executable/);
});

test('symlinks fail without modifying the signed app', async t => {
  const f = fixture(t);
  const link = path.join(f.app, 'Contents/Resources/link');
  fs.symlinkSync('runtime/node', link);
  await assert.rejects(packagePlugin(f), /Symlinks cannot be packaged/);
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.equal(fs.existsSync(f.output), false);
});

test('app version mismatch fails', async t => {
  const f = fixture(t);
  const filename = path.join(f.app, 'Contents/Info.plist');
  fs.writeFileSync(filename, JSON.stringify({ ...readJson(filename), CFBundleShortVersionString: '99.0.0' }));
  await assert.rejects(packagePlugin(f), /Signed app version/);
});

test('manifest version mismatch fails', t => {
  const f = fixture(t);
  assert.throws(() => metadata(f.root, '99.0.0'), /does not match/);
});

test('moving marketplace URL fails', async t => {
  const f = fixture(t);
  const filename = path.join(f.root, '.claude-plugin/marketplace.json');
  const catalog = readJson(filename);
  catalog.plugins[0].source.url = 'https://example.com/latest.zip';
  fs.writeFileSync(filename, JSON.stringify(catalog));
  await assert.rejects(packagePlugin(f), /Marketplace source/);
});

test('zip failure leaves no release files and removes staging', async t => {
  const f = fixture(t);
  const originalRun = f.run;
  f.run = (command, ...args) => {
    if (command === '/usr/bin/zip') throw new Error('fixture zip failure');
    return originalRun(command, ...args);
  };
  await assert.rejects(packagePlugin(f), /fixture zip failure/);
  assert.deepEqual(fs.readdirSync(f.output), []);
});

test('archive size, entry count, file size, total size, and ratio limits', () => {
  const entry = size => ({ stat: { isFile: () => true, size } });
  assert.throws(() => checkPluginLimits(256 * 1024 ** 2 + 1, []), /download limit/);
  assert.throws(() => checkPluginLimits(1, Array(100_001).fill(entry(0))), /extraction limits/);
  assert.throws(() => checkPluginLimits(1, [entry(1024 ** 3 + 1)]), /extraction limits/);
  assert.throws(() => checkPluginLimits(1, [entry(512 * 1024 ** 2 + 1)]), /larger than/);
  assert.throws(() => checkPluginLimits(1, [entry(51)]), /compression-ratio/);
  checkPluginLimits(100, [entry(100)]);
});

for (const [system, machine, success] of [['Darwin', 'arm64', true], ['Darwin', 'x86_64', false], ['Linux', 'arm64', false]]) {
  test(`launcher ${success ? 'executes bundled MCP' : 'rejects platform'}: ${system}/${machine}`, t => {
    const f = fixture(t);
    const fakeBin = path.join(f.base, 'fake-bin');
    fs.mkdirSync(fakeBin);
    fs.writeFileSync(path.join(fakeBin, 'uname'), `#!/bin/sh\ncase "$1" in -s) echo ${system};; -m) echo ${machine};; esac\n`, { mode: 0o755 });
    const server = path.join(f.base, 'bundle with spaces/server');
    const executable = path.join(server, 'Retake.app/Contents/MacOS/retake-desktop');
    fs.mkdirSync(path.dirname(executable), { recursive: true });
    fs.writeFileSync(executable, '#!/bin/sh\nprintf "fixture:%s\\n" "$1"\n', { mode: 0o755 });
    fs.copyFileSync(path.join(f.root, 'packaging/mcpb/start.sh'), path.join(server, 'start.sh'));
    const result = spawnSync('/bin/sh', [path.join(server, 'start.sh')], {
      encoding: 'utf8', env: { ...process.env, PATH: fakeBin + path.delimiter + process.env.PATH },
    });
    assert.equal(result.status, success ? 0 : 1, result.stderr);
    assert.equal(result.stdout, success ? 'fixture:mcp\n' : '');
    if (!success) assert.match(result.stderr, /Apple Silicon/);
  });
}
