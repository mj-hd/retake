import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cargoVersion, checkReleaseVersion } from './check-release-version.mjs';
import { ROOT, readJson } from './package-claude-plugin.mjs';
import path from 'node:path';

test('Cargo version reader selects only the requested table', () => {
  const text = '[workspace]\nresolver = "2"\n[workspace.package] # comment\nversion = "0.1.2" # comment\n[workspace.dependencies]\nversion = "99.0.0"\n';
  assert.equal(cargoVersion(text, 'workspace.package'), '0.1.2');
  assert.equal(cargoVersion('[package]\r\nversion = "0.1.2-rc.1"\r\n', 'package'), '0.1.2-rc.1');
});

test('Cargo version reader rejects missing, duplicate, and nonliteral versions', () => {
  assert.throws(() => cargoVersion('[dependencies]\nversion = "1"\n', 'package'), /Missing/);
  assert.throws(() => cargoVersion('[package]\nversion = "1"\nversion = "2"\n', 'package'), /one literal/);
  assert.throws(() => cargoVersion('[package]\nversion = { workspace = true }\n', 'package'), /one literal/);
});

test('release versions and catalog URL match the repository', () => {
  const version = readJson(path.join(ROOT, 'ui/package.json')).version;
  assert.equal(checkReleaseVersion(ROOT, `v${version}`), version);
  assert.equal(checkReleaseVersion(ROOT, version), version);
  assert.throws(() => checkReleaseVersion(ROOT, '99.0.0'), /does not match/);
  assert.throws(() => checkReleaseVersion(ROOT), /required/);
});
