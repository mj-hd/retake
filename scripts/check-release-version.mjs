import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, metadata, readJson } from './package-claude-plugin.mjs';

// Read only the literal version field in the known Cargo table. This is not a
// general TOML parser: fail on other forms instead of guessing or adding a dependency.
export function cargoVersion(text, section) {
  let active = false;
  let version;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) active = line.replace(/\s*#.*$/, '').trim() === `[${section}]`;
    if (!active || !/^\s*version\s*=/.test(line)) continue;
    const match = line.match(/^\s*version\s*=\s*"([0-9A-Za-z.+-]+)"\s*(?:#.*)?$/);
    if (!match || version !== undefined) throw new Error(`Expected one literal version in [${section}]`);
    version = match[1];
  }
  if (!version) throw new Error(`Missing literal version in [${section}]`);
  return version;
}

export function checkReleaseVersion(root, tag) {
  const expected = tag?.replace(/^v/, '');
  if (!expected) throw new Error('A release version is required');
  const uiLock = readJson(path.join(root, 'ui/package-lock.json'));
  const versions = {
    'workspace Cargo.toml': cargoVersion(fs.readFileSync(path.join(root, 'Cargo.toml'), 'utf8'), 'workspace.package'),
    'desktop Cargo.toml': cargoVersion(fs.readFileSync(path.join(root, 'ui/src-tauri/Cargo.toml'), 'utf8'), 'package'),
    'UI package.json': readJson(path.join(root, 'ui/package.json')).version,
    'UI package-lock.json': uiLock.version,
    'UI package-lock.json root package': uiLock.packages?.['']?.version,
  };
  const mismatches = Object.entries(versions).filter(([, version]) => version !== expected);
  if (mismatches.length) throw new Error(`Tag version ${expected} does not match: ${JSON.stringify(Object.fromEntries(mismatches))}`);
  metadata(root, expected); // Also check app/plugin/MCPB versions and the catalog URL.
  return expected;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    console.log(`Release versions match: ${checkReleaseVersion(ROOT, process.argv[2])}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
