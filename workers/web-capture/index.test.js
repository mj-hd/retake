import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { captureUrl, guardWebNavigation, mermaidScript, renderMarkdown, validateWebUrl } from './index.js';

test('renders Mermaid fences as source-mapped diagram containers', () => {
  const html = renderMarkdown('# Flow\n\n```mermaid\nflowchart LR\n  A --> B\n```\n', 'flow.md');
  assert.match(html, /class="mermaid" data-source-line="3"/);
  assert.match(html, /flowchart LR/);
  assert.doesNotMatch(html, /language-mermaid/);
});

test('the loaded Mermaid browser bundle embeds patched DOMPurify, not just the lockfile dependency', () => {
  const bundle = fs.readFileSync(mermaidScript, 'utf8');
  const embeddedVersions = [...bundle.matchAll(/DOMPurify\s+(\d+\.\d+\.\d+)/g)].map(match => match[1]);
  assert.deepEqual([...new Set(embeddedVersions)], ['3.5.1']);
});

test('web allows HTTP(S), including localhost and private addresses', () => {
  for (const url of [
    'https://example.com/page', 'HTTP://example.com/', 'http://localhost:3000/',
    'http://127.0.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/', 'http://[::1]/',
  ]) {
    assert.ok(validateWebUrl(url).startsWith('http'));
    assert.equal(captureUrl({ kind: 'web', url }), new URL(url).href);
  }
});

test('web rejects non-HTTP(S) and missing URLs', () => {
  for (const url of [
    'file:///Users/example/page.html', 'data:text/html,<h1>hello</h1>',
    'javascript:alert(1)', 'about:blank', 'ftp://example.com/file',
    '/Users/example/page.html', '//example.com/page', 'https://', '', null, undefined,
  ]) {
    assert.throws(() => captureUrl({ kind: 'web', url }), /HTTP\(S\).*use html/);
  }
});

test('HTML uses its local path, encoding spaces, Unicode, percent, hash, and question marks', () => {
  const filename = path.resolve('日本語/preview 100% #1?.html');
  const url = captureUrl({ kind: 'html', path: filename, url: 'https://ignored.example/' });
  assert.equal(url, pathToFileURL(filename).href);
  assert.equal(fileURLToPath(url), filename);
  assert.equal(captureUrl({ kind: 'html', path: 'page.html' }), pathToFileURL(path.resolve('page.html')).href);
  assert.equal(captureUrl({ kind: 'markdown', path: 'README.md' }), null);
  assert.throws(() => captureUrl({ kind: 'html', url: 'https://example.com/' }), /local file path/);
  assert.throws(() => captureUrl({ kind: 'unknown', url: 'file:///page.html' }), /Unsupported capture kind/);
});

test('web navigation guard checks main-frame redirects without restricting hosts or assets', async () => {
  const mainFrame = {};
  let handler;
  const page = {
    mainFrame: () => mainFrame,
    route: async (pattern, callback) => { assert.equal(pattern, '**/*'); handler = callback; },
  };
  await guardWebNavigation(page);
  async function request(url, navigation = true, frame = mainFrame) {
    let action;
    await handler({
      request: () => ({ url: () => url, isNavigationRequest: () => navigation, frame: () => frame }),
      continue: async () => { action = 'continue'; },
      abort: async reason => { action = reason; },
    });
    return action;
  }
  assert.equal(await request('https://example.com/redirect'), 'continue');
  assert.equal(await request('http://192.168.1.1/'), 'continue');
  assert.equal(await request('file:///Users/example/page.html'), 'blockedbyclient');
  assert.equal(await request('data:text/html,hello'), 'blockedbyclient');
  assert.equal(await request('data:image/png;base64,AAAA', false), 'continue');
  assert.equal(await request('about:blank', true, {}), 'continue');
});

test('worker rejects a file URL in web before launching a browser or writing output', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'retake-web-url-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const requestPath = path.join(directory, 'request.json');
  const output = path.join(directory, 'output');
  fs.writeFileSync(requestPath, JSON.stringify({
    version: 1, kind: 'web', url: 'file:///Users/example/page.html', output_dir: output,
  }));
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url)), requestPath], {
    encoding: 'utf8', timeout: 10_000,
    env: { ...process.env, RETAKE_CHROMIUM_BIN: '/nonexistent-browser' },
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /HTTP\(S\).*use html/);
  assert.equal(fs.existsSync(output), false);
});

test('web capture and the fallback review window launch without disabling the Chromium sandbox', {
  skip: process.env.RETAKE_TEST_BROWSER !== '1' ? 'Set RETAKE_TEST_BROWSER=1 to use an already installed Chromium' : false,
}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'retake-browser-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<title>Sandbox test</title><h1>Rendered</h1>');
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/review/abc`;
  const requestPath = path.join(directory, 'request.json');
  fs.writeFileSync(requestPath, JSON.stringify({
    version: 1, kind: 'web', url, viewport: { width: 800, height: 600 }, output_dir: directory,
  }));

  async function run(script, args, input) {
    const worker = promisify(execFile)(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], {
      timeout: 45_000,
      env: { ...process.env, RETAKE_BROWSER_HEADLESS: '1', DEBUG: 'pw:browser' },
    });
    worker.child.stdin.end(input);
    const { stdout, stderr } = await worker;
    // Check Playwright's actual launch command, including its default arguments.
    const launch = stderr.split('\n').find(line => line.includes('<launching>'));
    assert.ok(launch, stderr);
    assert.doesNotMatch(launch, /--no-sandbox/);
    return stdout;
  }

  await run('./index.js', [requestPath]);
  const response = JSON.parse(fs.readFileSync(path.join(directory, 'response.json'), 'utf8'));
  assert.equal(response.title, 'Sandbox test');
  assert.equal(response.final_url, url);
  assert.ok(fs.statSync(response.png_path).size > 0);
  const output = await run('./review-window.js', [], `${JSON.stringify({ url })}\nclose\n`);
  assert.equal(output.trim(), 'ready');
});

test('browser renders local HTML with relative CSS, JS, images, and a full-page review PNG', {
  skip: process.env.RETAKE_TEST_BROWSER !== '1' ? 'Set RETAKE_TEST_BROWSER=1 to use an already installed Chromium' : false,
}, t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'retake-html-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filename = path.join(directory, '日本語 100% #1?.html');
  fs.writeFileSync(path.join(directory, 'style #?.css'), '#result { color: rgb(12, 34, 56); } body { min-height: 1600px; }');
  fs.writeFileSync(path.join(directory, 'image #?.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="blue"/></svg>');
  fs.writeFileSync(path.join(directory, 'app #?.js'), `
    window.addEventListener('load', () => {
      const result = document.getElementById('result');
      if (getComputedStyle(result).color === 'rgb(12, 34, 56)' && document.querySelector('img').naturalWidth === 32) {
        result.textContent = 'Relative CSS, JavaScript, and image loaded';
        document.title = 'Local HTML rendered in Chromium';
      }
    });
  `);
  fs.writeFileSync(filename, `<!doctype html><meta charset="utf-8"><title>not rendered yet</title>
    <link rel="stylesheet" href="${encodeURIComponent('style #?.css')}">
    <h1 id="result">waiting for browser</h1><img src="${encodeURIComponent('image #?.svg')}">
    <script src="${encodeURIComponent('app #?.js')}"></script>`);
  const output = path.join(directory, 'output');
  const requestPath = path.join(directory, 'request.json');
  fs.writeFileSync(requestPath, JSON.stringify({
    version: 1, kind: 'html', path: filename, url: null,
    viewport: { width: 800, height: 600 }, output_dir: output,
  }));
  execFileSync(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url)), requestPath], {
    timeout: 45_000, stdio: 'pipe',
  });
  const response = JSON.parse(fs.readFileSync(path.join(output, 'response.json'), 'utf8'));
  assert.equal(response.final_url, pathToFileURL(filename).href);
  assert.equal(response.title, 'Local HTML rendered in Chromium');
  assert.ok(response.height >= 1600, 'HTML below the viewport must remain reviewable');
  assert.ok(response.nodes.some(node => node.text.includes('Relative CSS, JavaScript, and image loaded')));
  const depth = tag => response.nodes.find(node => node.tag === tag).depth;
  assert.ok(depth('html') < depth('body') && depth('body') < depth('h1'));
  const png = fs.readFileSync(response.png_path);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), response.width * 2);
  assert.equal(png.readUInt32BE(20), response.height * 2);
});

test('Markdown loads relative images inside its directory but not escaping symlinks', {
  skip: process.env.RETAKE_TEST_BROWSER !== '1' ? 'Set RETAKE_TEST_BROWSER=1 to use an already installed Chromium' : false,
}, t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'retake-markdown-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'docs');
  fs.mkdirSync(path.join(root, 'images'), { recursive: true });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="273" height="103"><rect width="273" height="103"/></svg>';
  fs.writeFileSync(path.join(root, 'images', '図 #1.svg'), svg);
  fs.writeFileSync(path.join(directory, 'other.svg'), svg);
  fs.symlinkSync(path.join(directory, 'other.svg'), path.join(root, 'link.svg'));
  const filename = path.join(root, 'readme.md');
  fs.writeFileSync(filename, '![local](./images/図%20%231.svg)\n\n![outside](link.svg)\n\n![missing](missing.png)');
  const requestPath = path.join(directory, 'request.json');
  fs.writeFileSync(requestPath, JSON.stringify({
    version: 1, kind: 'markdown', path: filename,
    viewport: { width: 900, height: 600 }, output_dir: directory,
  }));
  execFileSync(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url)), requestPath], {
    timeout: 45_000, stdio: 'pipe',
  });
  const { nodes } = JSON.parse(fs.readFileSync(path.join(directory, 'response.json'), 'utf8'));
  assert.deepEqual(nodes.filter(node => node.tag === 'img' && node.rect.width === 273 && node.rect.height === 103)
    .map(node => node.attributes.alt), ['local']);
});

test('browser renders Mermaid flowchart and sequence diagrams in Markdown', {
  skip: process.env.RETAKE_TEST_BROWSER !== '1' ? 'Set RETAKE_TEST_BROWSER=1 to use an already installed Chromium' : false,
}, t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'retake-mermaid-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filename = path.join(directory, 'diagrams.md');
  fs.writeFileSync(filename, '# Diagrams\n\n```mermaid\nflowchart LR\n  A[Start] --> B[Ready]\n```\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Received\n```\n');
  const output = path.join(directory, 'output');
  const requestPath = path.join(directory, 'request.json');
  fs.writeFileSync(requestPath, JSON.stringify({
    version: 1, kind: 'markdown', path: filename, url: null,
    viewport: { width: 1280, height: 800 }, output_dir: output,
  }));
  execFileSync(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url)), requestPath], {
    timeout: 45_000, stdio: 'pipe',
  });
  const response = JSON.parse(fs.readFileSync(path.join(output, 'response.json'), 'utf8'));
  const diagrams = response.nodes.filter(node => node.tag === 'svg' && node.attributes.id?.startsWith('mermaid-'));
  assert.equal(diagrams.length, 2);
  assert.ok(diagrams.every(node => node.rect.width > 0 && node.rect.height > 0));
  assert.ok(response.nodes.some(node => node.text.includes('Start') && node.text.includes('Ready')));
  assert.ok(response.nodes.some(node => node.text.includes('Hello') && node.text.includes('Received')));
  const containers = response.nodes.filter(node => node.attributes['data-processed'] === 'true');
  assert.deepEqual(containers.map(node => node.attributes['data-source-line']), ['3', '8']);
  const png = fs.readFileSync(response.png_path);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});
