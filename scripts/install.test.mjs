import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const installer = fs.readFileSync(new URL('../install.sh', import.meta.url), 'utf8');

test('installer enforces Node 22.12 before downloads or installation', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'retake-node-requirement-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  // Only execute the real installer's prerequisite checks, never its installer.
  const boundary = installer.indexOf('\nasset=');
  assert.ok(boundary > 0);
  const checks = installer.slice(0, boundary) + '\necho requirements-ok\n';
  const mock = (name, source) => fs.writeFileSync(path.join(directory, name), source, { mode: 0o755 });
  mock('uname', '#!/bin/sh\ncase "$1" in -s) echo Darwin ;; -m) echo arm64 ;; *) exit 1 ;; esac\n');
  for (const name of ['curl', 'npm']) mock(name, '#!/bin/sh\nexit 99\n');
  mock('node', `#!${process.execPath}
const vm = require('node:vm');
Object.defineProperty(process.versions, 'node', { value: process.env.RETAKE_TEST_NODE_VERSION });
if (process.argv[2] === '-e') vm.runInThisContext(process.argv[3]);
else if (process.argv[2] === '--version') console.log('v' + process.versions.node);
else process.exit(99);
`);
  for (const [version, allowed] of [
    ['18.20.0', false], ['20.19.0', false], ['21.7.0', false],
    ['22.0.0', false], ['22.11.9', false], ['22.12.0', true],
    ['22.12.1', true], ['22.20.0', true], ['23.0.0', true], ['24.0.0', true],
  ]) {
    const result = spawnSync('/bin/sh', ['-s'], {
      input: checks, encoding: 'utf8', timeout: 10_000,
      env: { ...process.env, PATH: directory, RETAKE_TEST_NODE_VERSION: version },
    });
    assert.equal(result.status, allowed ? 0 : 1, `${version}: ${result.stderr}`);
    if (allowed) assert.match(result.stdout, /requirements-ok/, version);
    else {
      assert.match(result.stderr, /Node\.js 22\.12 or later is required/, version);
      assert.ok(result.stderr.includes(`v${version}`));
      assert.doesNotMatch(result.stdout, /requirements-ok/);
    }
  }
});

test('worker manifest and lockfile declare the same Node requirement', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../workers/web-capture/package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(new URL('../workers/web-capture/package-lock.json', import.meta.url), 'utf8'));
  assert.equal(manifest.engines.node, '>=22.12.0');
  assert.deepEqual(lock.packages[''].engines, manifest.engines);
  assert.deepEqual(lock.packages[''].dependencies, manifest.dependencies);
});
