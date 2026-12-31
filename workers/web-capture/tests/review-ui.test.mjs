// Run after building ui/dist. Serve fixtures entirely inside Playwright.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = new URL('../../../ui/dist/', import.meta.url);
const origin = 'http://127.0.0.1';
let browser;
before(async () => { browser = await chromium.launch({ chromiumSandbox: true }); });
after(async () => { await browser?.close(); });

function snapshot(id, height, group = 0) {
  return { id, label: id, asset_url: `/images/${id}`, width: 800, height, zoom_group: group };
}

// The server reserves an empty next revision from submission until a capture or finish.
const awaiting = (...history) => [...history, []].map((snapshots, i) => ({
  number: i + 1, created_at: '2026-01-01T00:00:00Z', snapshots,
}));

async function openReview(t, history, { failFirstPoll = false, state = {}, clock = false, locale = 'en', owned = false } = {}) {
  const page = await browser.newPage({ locale, viewport: { width: 1280, height: 820 } });
  if (clock) await page.clock.install();
  t.after(() => page.close());
  page.setDefaultTimeout(8_000);
  const revisions = history.map((snapshots, i) => ({
    number: i + 1, created_at: '2026-01-01T00:00:00Z', snapshots,
  }));
  const review = { review_id: 'test', status: 'pending', snapshots: history.at(-1), revisions };
  await page.route(`${origin}/**`, route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/reviews/test') {
      if (failFirstPoll) {
        failFirstPoll = false;
        return route.fulfill({ status: 503, body: 'Temporary outage' });
      }
      return route.fulfill({ json: { ...review, ...state } });
    }
    const code = history.flat().find(item => item.scene_url === pathname);
    if (code) {
      const { width, height } = code;
      return route.fulfill({ json: {
        canvas: { width, height }, frames: [{ file_name: code.label, primary: true, x: 0, y: 0, width, height }],
        symbols: [], calls: [], imports: [], sources: {}, ...code.scene,
      } });
    }
    const image = history.flat().find(item => item.asset_url === pathname);
    if (image) {
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${image.width}" height="${image.height}"/>`,
      });
    }
    if (pathname === '/review/test' || pathname.startsWith('/assets/')) {
      const file = pathname === '/review/test' ? 'index.html' : pathname.slice(1);
      return route.fulfill({ path: fileURLToPath(new URL(file, dist)) });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto(`${origin}/review/test${owned ? '#token=sample&owned=1' : ''}`);
  return page;
}

test('a successful poll clears the temporary connection error', async t => {
  const page = await openReview(t, [[snapshot('page', 400)]], { failFirstPoll: true });
  await page.getByRole('alert').waitFor();
  await page.locator('.canvas-stage img').waitFor();
  assert.equal(await page.getByRole('alert').count(), 0);
});

test('crossing the narrow breakpoint never dims the canvas unless the user opens the overlay', async t => {
  const page = await openReview(t, [[snapshot('one', 400)]]);
  const sidebar = page.locator('.sidebar');
  await sidebar.waitFor();
  const backdrop = page.locator('.sidebar-backdrop');
  await backdrop.evaluate(el => {
    window.opacitySamples = [];
    const sample = () => {
      if (innerWidth <= 820) window.opacitySamples.push(Number(getComputedStyle(el).opacity));
      window.sampleHandle = requestAnimationFrame(sample);
    };
    sample();
  });
  await page.setViewportSize({width:820, height:720});
  await sidebar.waitFor({state:'hidden'});
  await page.waitForFunction(() => window.opacitySamples.length >= 3);
  const samples = await page.evaluate(() => {
    cancelAnimationFrame(window.sampleHandle);
    return window.opacitySamples;
  });
  assert.equal(Math.max(...samples), 0, `opacity during automatic collapse: ${samples}`);
  await page.locator('.sidebar-toggle').click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.sidebar-backdrop')).opacity === '1');
  await backdrop.click({position:{x:10,y:100}});
  await sidebar.waitFor({state:'hidden'});
  await page.setViewportSize({width:1000, height:720});
  await sidebar.waitFor();
});

test('最新版 and long centered progress each stay on one line during resize', async t => {
  const state = {status:'submitted', revisions:awaiting([snapshot('one',400)]), messages:[{
    id:'progress',kind:'progress',text:'コメントの内容を確認しています'.repeat(4),created_at:'2026-01-02T00:00:00Z',
  }]};
  const page = await openReview(t, [[snapshot('one',400)]], {state, locale:'ja'});
  const badge = page.getByText('最新版', {exact:true});
  await badge.waitFor();
  for (const width of [1280, 821, 820, 640, 601, 320, 821]) {
    await page.setViewportSize({width, height:680});
    const fits = await badge.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length === 1 &&
        el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right;
    });
    assert.ok(fits, `badge wraps or overflows at width ${width}`);
    // Measure both in one frame; the sidebar animates the grid width after a resize.
    const status = await page.locator('.capture-status').evaluate(el => {
      const box = el.getBoundingClientRect();
      const grid = el.closest('.canvas-grid').getBoundingClientRect();
      return { height: box.height, left: box.left - grid.left, right: grid.right - box.right };
    });
    assert.ok(status.height < 40 && status.left >= 0 && status.right >= 0,
      `status overflows at width ${width}: ${JSON.stringify(status)}`);
  }
});

test('hover previews, click pins, outside dismisses and × deletes on both canvas types', async t => {
  const page = await openReview(t, [[snapshot('image', 400), { ...snapshot('code', 400, 1), scene_url: '/scenes/code' }]]);
  for (const [index, prefix] of ['pin', 'scene-pin'].entries()) {
    await page.locator('.screen-nav-item').nth(index).click();
    const area = page.locator(index ? '.scene-viewport:not(.scene-loading)' : '.canvas-stage img');
    await area.click();
    const editor = page.locator('.comment-editor textarea');
    await editor.fill('test pin');
    await editor.press('Enter');
    const pin = page.locator(`.${prefix}`);
    const popup = page.locator(`.${prefix}-popover`);
    await page.mouse.move(10, 10);
    await pin.hover();
    await popup.waitFor();
    assert.equal(await pin.getAttribute('aria-pressed'), 'false');
    await page.mouse.move(10, 10);
    await popup.waitFor({ state: 'hidden' });
    await pin.click();
    await page.mouse.move(10, 10);
    assert.equal(await pin.getAttribute('aria-pressed'), 'true');
    await area.click({ position: { x: 60, y: 50 } });
    assert.equal(await editor.count(), 0);
    await popup.waitFor({ state: 'hidden' });
    await pin.hover();
    await popup.getByRole('button', { name: 'Remove comment 1' }).click();
    assert.equal(await pin.count(), 0);
    assert.equal(await page.locator('.comment-item').count(), 0);
  }
});

test('failed submission preserves notes, recovery is opt-in and success holds a provisional loading revision', async t => {
  const state = { activity: { waiting: true, delivered: false } };
  const page = await openReview(t, [[snapshot('one', 400)]], { state });
  await page.evaluate(() => {
    let text;
    Object.defineProperty(navigator, 'clipboard', {
      value: {writeText: async value => { text = value; }, readText: async () => text},
    });
  });
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await page.locator('.canvas-stage img').click();
  const editor = page.locator('.comment-editor textarea');
  await editor.fill('my comment');
  await editor.press('Enter');
  const options = page.locator('.recovery-options');
  assert.equal(await options.count(), 0);
  await page.route('**/submit', route => route.fulfill({status:400, body:'invalid selection'}), {times:1});
  await submit.click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.locator('.comment-item').count(), 1);
  assert.equal(await page.getByText('Copy comments').isVisible(), false);
  await options.locator('summary').click();
  await page.getByText('Copy comments').click();
  await page.getByText(/Copied/).waitFor();
  assert.match(await page.evaluate(()=>navigator.clipboard.readText()), /my comment/);
  await page.getByText('Copy resume message').click();
  await page.getByText('Copy resume message · Copied').waitFor();
  assert.match(await page.evaluate(()=>navigator.clipboard.readText()), /wait_review.*test/);
  await page.route('**/submit', route => {
    state.annotations = route.request().postDataJSON().annotations;
    state.status = 'submitted';
    state.activity.waiting = false;
    state.revisions = awaiting([snapshot('one', 400)]);
    state.feedback = [{number:1, annotations:state.annotations}];
    return route.fulfill({json: state});
  });
  // The loading display must survive the gap between acceptance and the next poll.
  await page.evaluate(() => {
    window.gaps = 0;
    const sample = () => {
      if (document.querySelector('.capture-surface-effects')) window.loadingSeen = true;
      else if (window.loadingSeen) window.gaps++;
      window.sampleHandle = requestAnimationFrame(sample);
    };
    sample();
  });
  await submit.click();
  const center = page.locator('.capture-status');
  await center.getByText('Waiting for AI…', {exact:true}).waitFor();
  await page.waitForResponse('**/api/reviews/test');
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => { cancelAnimationFrame(window.sampleHandle); return window.gaps; }), 0);
  assert.equal(await options.count(), 0);
  assert.equal(await page.locator('.capture-surface-effects,.topbar-loading').count(), 2);
  assert.equal(await page.locator('.revision-header').getByText('Waiting for AI…').count(), 0);
  assert.match(await page.locator('.comment-row small').innerText(), /^one · /);
  // Leave the frame to read the feedback, then return to the same loading display.
  await page.getByRole('tab', {name:/Change history/}).click();
  assert.equal(await page.locator('.history-row').count(), 2);
  await page.locator('.history-row').last().click();
  assert.equal(await page.locator('.capture-status,.capture-surface-effects').count(), 0);
  await page.locator('.pin').click();
  assert.equal(await page.locator('.pin-popover p').innerText(), 'my comment');
  assert.equal(await page.locator('.pin-delete,.comment-delete').count(), 0);
  await page.getByRole('tab', {name:/Change history/}).click();
  await page.locator('.history-row').first().click();
  state.activity.delivered = true;
  await center.getByText('AI is thinking…', {exact:true}).waitFor();
  state.status = 'finished';
  state.revisions = state.revisions.slice(0, 1);
  state.activity.finish_message = 'All done';
  await page.getByRole('heading', {name:'Review complete'}).waitFor();
  await page.getByText('All done').waitFor();
  assert.equal(await page.getByRole('timer').count(), 0, 'regular tabs never auto-close');
  assert.equal(await page.locator('.workspace,.topbar-zoom,.sidebar-toggle,.topbar-loading').count(), 0);
  await page.getByText('1 comment', {exact:true}).waitFor();
  await page.getByRole('button', {name:'View comments'}).click();
  assert.equal(await page.locator('.pin').count(), 1);
  assert.equal(await page.locator('.comment-delete,.pin-delete,.button-primary').count(), 0);
  await page.locator('.summary-link').click();
  await page.getByRole('heading', {name:'Review complete'}).waitFor();
  assert.equal(await options.count(), 0);
});

test('completion shares the brand frame and respects reduced motion', async t => {
  const state = {status:'finished',activity:{finish_message:'Done'}};
  const page = await openReview(t, [[snapshot('one',400)]], {state});
  await page.locator('.completion-mark').waitFor();
  const symbol = selector => page.locator(selector).evaluate(el => {
    const frame = el.querySelector('.brand-mark-frame');
    const lens = el.querySelector('.brand-mark-lens');
    return {
      paths: Array.from(frame.children, path => path.getAttribute('d')),
      width: getComputedStyle(frame).strokeWidth,
      lens: lens.getAttribute('r'),
    };
  });
  const logo = await symbol('.brand-mark');
  assert.equal(logo.width, '17px');
  assert.equal(logo.lens, '26');
  assert.deepEqual(await symbol('.completion-mark'), logo);
  const animations = () => page.locator('.completion-mark,.completion-check,.completion-message').evaluateAll(
    nodes => nodes.map(el => getComputedStyle(el).animationName));
  assert.deepEqual(await animations(), ['completion-reveal','completion-check','completion-arrive']);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.deepEqual(await animations(), ['none','none','none']);
});

test('the centered status follows progress, yields to questions and reflects handoff or disconnect', async t => {
  const progress = {id:'step', kind:'progress', text:'Checking comments', created_at:'2026-01-02T00:00:00Z'};
  const state = {status:'submitted', activity:{waiting:false,delivered:true}, messages:[progress],
    revisions:awaiting([snapshot('one',400)])};
  const page = await openReview(t, [[snapshot('one',400)]], {state,clock:true});
  const center = page.locator('.capture-status');
  await center.getByText(progress.text).waitFor();
  const loading = page.locator('.topbar-loading');
  assert.equal(await loading.count(), 1);
  const question = {id:'q',kind:'question',text:'Which one?', created_at:'2026-01-02T00:01:00Z'};
  state.messages.push(question);
  await page.clock.fastForward(3000);
  await page.locator('.question-panel').waitFor();
  assert.equal(await loading.count(), 0);
  assert.equal(await center.count(), 0);
  question.reply = 'First';
  await page.clock.fastForward(3000);
  await center.getByText('AI is thinking…').waitFor();
  assert.equal(await loading.count(), 1);
  await page.route('**/api/reviews/test', route => route.fulfill({status:503, body:'Offline'}), {times:1});
  await page.clock.fastForward(3000);
  await page.getByRole('alert').waitFor();
  assert.equal(await loading.count(), 0);
  await page.clock.fastForward(3000);
  await loading.waitFor();
  state.messages.push({...question,id:'q2',reply:null,handed_off_at:'2026-01-02T00:03:00Z'});
  await page.clock.fastForward(3000);
  await center.getByText('Sent to AI').waitFor();
  assert.equal(await loading.count(), 0);
});

test('owned windows count down only after finish, then close exactly once', async t => {
  const state = {status:'submitted'};
  const page = await openReview(t, [[snapshot('one', 400)]], {state, clock:true, owned:true});
  await page.evaluate(() => { window.close = () => {}; });
  const requests = [];
  await page.route('**/close?token=sample', route => {
    requests.push(route.request().method());
    return route.fulfill({status:204});
  });
  await page.locator('.revision-badge').waitFor();
  await page.clock.fastForward(30_000);
  assert.deepEqual(requests, []);
  // Let the next poll arrive on its own: a poll already in flight may start the
  // countdown, and the clock keeps running, so allow slow machines some seconds.
  state.status = 'finished';
  await page.getByText(/^Closes in (10|9|8) seconds$/).waitFor();
  await page.clock.fastForward(6000);
  await page.getByText(/^Closes in ([1-4]) seconds?$/).waitFor();
  assert.deepEqual(requests, []);
  const closing = page.waitForResponse('**/close?token=sample');
  await page.clock.fastForward(4000);
  await closing;
  await page.clock.fastForward(15_000);
  assert.deepEqual(requests, ['POST']);
});

test('revisiting feedback permanently stops the countdown', async t => {
  const page = await openReview(t, [[snapshot('one', 400)]], {state:{status:'finished'}, clock:true, owned:true});
  await page.getByRole('timer').waitFor();
  await page.getByRole('button', {name:'View comments'}).click();
  await page.locator('.summary-link').click();
  await page.clock.fastForward(15_000);
  await page.getByRole('heading', {name:'Review complete'}).waitFor();
  assert.equal(await page.getByRole('timer').count(), 0);
});

test('polling keeps the revision opened from history until a new capture lands', async t => {
  const [one, two] = [[snapshot('one', 400)], [snapshot('two', 400)]];
  const state = {status:'submitted', revisions:awaiting(one)};
  const page = await openReview(t, [one, two], {state, clock:true});
  const frame = page.locator('.capture-status');
  const poll = async () => {
    const polled = page.waitForResponse('**/api/reviews/test');
    await page.clock.fastForward(2600);
    await (await polled).finished();
    await page.waitForTimeout(50);
  };
  await frame.waitFor();
  await page.getByRole('tab', {name:/Change history/}).click();
  await page.locator('.history-row').last().click();
  for (const status of ['submitted', 'updating', 'updating']) {
    state.status = status;
    await poll();
    assert.equal(await frame.count(), 0, `pulled back to the loading frame while ${status}`);
  }
  state.status = 'pending';
  state.revisions = [awaiting(one)[0], {number:2, created_at:'2026-01-02T00:00:00Z', snapshots:two, message:'Done'}];
  await poll();
  await page.locator('.revision-message').getByText('Done').waitFor();
});

test('the change summary arrives with its revision, stays with it and fits narrow headers', async t => {
  const [one, two] = [[snapshot('one', 400)], [snapshot('two', 400)]];
  const state = {status:'updating', revisions:awaiting(one)};
  const page = await openReview(t, [one, two], {state, clock:true});
  await page.locator('.capture-status').waitFor();
  const message = page.locator('.revision-message');
  assert.equal(await message.count(), 0);
  const text = '見出しを短くして余白を広げました'.repeat(7);
  state.status = 'pending';
  state.revisions = [{...awaiting(one)[0]}, {number:2, created_at:'2026-01-02T00:00:00Z', snapshots:two, message:text}];
  await page.clock.fastForward(3000);
  await message.getByText(text).waitFor();
  for (const width of [1280, 821, 601, 320, 1280]) {
    await page.setViewportSize({width, height:680});
    const fits = await message.evaluate(el => {
      const header = el.parentElement.getBoundingClientRect();
      const badge = el.nextElementSibling.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return box.top >= header.top && box.bottom <= header.bottom && box.right <= badge.left && badge.right <= header.right;
    });
    assert.ok(fits, `summary overflows the header at width ${width}`);
  }
  await page.getByRole('tab', {name:/Change history/}).click();
  // History identifies revisions by the same summary, cut to one line.
  assert.equal(await page.locator('.history-row strong').count(), 1);
  const row = await page.locator('.history-row').first().evaluate(el => {
    const title = el.querySelector('strong');
    const meta = el.querySelector('.history-row-meta').getBoundingClientRect();
    const box = title.getBoundingClientRect();
    return { text: title.title, cut: title.scrollWidth > title.clientWidth, height: box.height,
      fits: box.right <= meta.left && meta.right <= el.getBoundingClientRect().right };
  });
  assert.equal(row.text, text);
  assert.ok(row.cut && row.fits && row.height < 24, JSON.stringify(row));
  await page.locator('.history-row').last().click();
  assert.equal(await message.count(), 0);
  await page.locator('.history-row').first().click();
  await message.waitFor();
});

test('completion counts all rounds and supports long messages and narrow windows', async t => {
  const before = snapshot('old', 500);
  const after = snapshot('new', 500);
  const state = {status:'finished', title:'A long review title '.repeat(10),
    activity:{finish_message:'message'.repeat(280)},
    feedback:[{number:1,annotations:[{},{}]}, {number:2,annotations:[{}]}]};
  const page = await openReview(t, [[before], [after]], {state,owned:true});
  await page.getByText('3 comments', {exact:true}).waitFor();
  await page.getByText('2 revisions', {exact:true}).waitFor();
  for (const [width,height] of [[640,420],[320,568]]) {
    await page.setViewportSize({width,height});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth), width);
    assert.equal(await page.locator('.completion').evaluate(el=>el.scrollWidth === el.clientWidth), true);
    assert.equal(await page.getByRole('button',{name:'Close window'}).isVisible(), true);
    const timer = await page.getByRole('timer').boundingBox();
    assert.ok(timer.y + timer.height <= height, `countdown must fit at ${width}x${height}`);
  }
  const closed = page.waitForRequest('**/api/reviews/test/close?token=sample');
  await page.getByRole('button',{name:'Close window'}).click();
  assert.equal((await closed).method(), 'POST');
});

test('missing listener shows delayed help and reconnect hides it without losing the draft', async t => {
  const state = {activity:{waiting:false, delivered:false}};
  const page = await openReview(t, [[snapshot('one', 400)]], {state, clock:true});
  await page.locator('.canvas-stage img').click();
  const editor = page.locator('.comment-editor textarea');
  await editor.fill('draft');
  await page.clock.fastForward(50_000);
  assert.equal(await page.locator('.recovery-options').count(), 0);
  await page.clock.fastForward(11_000);
  await page.locator('.recovery-options').waitFor();
  state.activity.waiting = true;
  await page.clock.fastForward(3000);
  await page.locator('.recovery-options').waitFor({ state: 'detached' });
  assert.equal(await editor.inputValue(), 'draft');
});

test('a stalled POST times out with a manual copy option and can be retried', async t => {
  const page = await openReview(t, [[snapshot('one', 400)]], {clock: true});
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.route('**/submit', () => {});
  await page.locator('.canvas-stage img').click();
  const editor = page.locator('.comment-editor textarea');
  await editor.fill('unsent');
  await editor.press('Enter');
  const submit = page.getByRole('button', {name:'Submit', exact:true});
  const sending = page.waitForRequest('**/submit');
  await submit.click();
  await sending;
  await page.clock.fastForward(21000);
  await page.getByRole('alert').waitFor();
  assert.equal(await submit.isEnabled(), true);
  assert.equal(await page.locator('.pin').count(), 1);
  await page.locator('.recovery-options summary').click();
  await page.getByText('Copy comments').click();
  assert.match(await page.locator('.recovery-options textarea').inputValue(), /unsent/);
});

test('a stalled wait offers recovery and a failed capture returns to the waiting frame', async t => {
  const source = snapshot('original', 400);
  const saved = [{ snapshot_id: source.id, selection: { kind: 'point', x: 50, y: 90 }, comment: 'keep' }];
  const state = {status:'submitted', annotations:saved, activity:{waiting:false, delivered:true}, revisions:awaiting([source])};
  const page = await openReview(t, [[source]], {state, clock:true});
  const center = page.locator('.capture-status');
  await center.getByText('AI is thinking…').waitFor();
  await page.clock.fastForward(125000);
  assert.equal(await page.locator('.recovery-options').count(), 0);
  assert.equal(await page.locator('.topbar-loading').count(), 1);
  await page.clock.fastForward(60000);
  await page.locator('.recovery-options').waitFor();
  assert.equal(await page.locator('.topbar-loading').count(), 0);
  await center.getByText('Sent to AI').waitFor();
  state.status = 'updating';
  await page.clock.fastForward(3000);
  await center.getByText('Updating').waitFor();
  assert.equal(await page.locator('.recovery-options').count(), 0);
  state.status = 'submitted';
  await page.clock.fastForward(3000);
  await center.getByText('AI is thinking…').waitFor();
  await page.locator('.pin').waitFor();
});

test('a pending code scene is not editable under a different revision', async t => {
  const code = id => ({ ...snapshot(id, 400), scene_url: `/scenes/${id}` });
  const page = await openReview(t, [[code('old.ts')], [code('latest.ts')]]);
  const latest = page.locator('.scene-world').getByText('latest.ts');
  await latest.waitFor();
  // Hold the old revision until switching back cancels its request.
  await page.route('**/scenes/old.ts', () => {});
  await page.getByRole('tab', { name: /Change history/ }).click();
  const pending = page.waitForRequest('**/scenes/old.ts');
  await page.locator('.history-row').last().click();
  await page.locator('.scene-loading').waitFor();
  assert.equal(await page.locator('.scene-world').count(), 0);
  const old = await pending;
  const cancelled = page.waitForEvent('requestfailed', request => request === old);
  await page.locator('.history-row').first().click();
  await latest.waitFor();
  await cancelled;
  assert.equal(await page.locator('.revision-badge').innerText(), 'Latest');
});

test('clicking visible code maps to the same logical row at different zoom levels', async t => {
  const source = ['function check() {', '  const zebra = 3;', '  const panda = 4;', '}'];
  const symbol = {
    name: 'check', kind: 'function', group: 'check.ts', line: 1, end_line: 4,
    x: 200, y: 120, width: 400, height: 94, code_x: 252, code_top: 153, lines_shown: 4,
  };
  const scene = { symbols: [symbol], sources: { 'check.ts': source }, line_height: 13.5, char_width: 6.4 };
  const code = { ...snapshot('check.ts', 400), scene_url: '/scenes/check.ts', scene };
  const page = await openReview(t, [[code]]);
  const text = page.locator('.scene-code');
  await text.waitFor();
  for (const [index, name] of ['zebra', 'panda'].entries()) {
    if (index) await page.getByRole('button', { name: 'Zoom in' }).click();
    await text.scrollIntoViewIfNeeded();
    const point = await text.evaluate((el, word) => {
      const start = el.textContent.indexOf(word);
      const range = document.createRange();
      range.setStart(el.firstChild, start);
      range.setEnd(el.firstChild, start + word.length);
      const bounds = range.getBoundingClientRect();
      return [bounds.left + bounds.width / 2, bounds.top + bounds.height / 2];
    }, name);
    await page.mouse.click(...point);
    const editor = page.locator('.comment-editor textarea');
    await editor.fill(name);
    // Use the same coordinate space as the renderer, before any zoom or pan.
    const y = await page.locator('.scene-draft-editor-anchor').evaluate(anchor => {
      const world = document.querySelector('.scene-world');
      const zoom = world.getBoundingClientRect().width / parseFloat(world.style.width);
      return (anchor.getBoundingClientRect().top - world.getBoundingClientRect().top) / zoom;
    });
    assert.equal(Math.floor((y - symbol.code_top) / scene.line_height) + symbol.line, index + 2);
    await editor.press('Escape');
  }
});

test('drafts stay with their snapshots across screen and history changes and block partial submission', async t => {
  const page = await openReview(t, [[snapshot('first', 400), snapshot('second', 400, 1)]]);
  const screens = page.locator('.screen-nav-item');
  const editor = page.locator('.comment-editor textarea');
  const submit = page.getByRole('button', { name: 'Submit' });
  for (const [index, text] of ['first draft', 'second draft'].entries()) {
    await screens.nth(index).click();
    await page.locator('.canvas-stage img').click();
    await editor.fill(text);
  }
  await screens.first().click();
  assert.equal(await editor.inputValue(), 'first draft');
  await editor.press('Enter');
  assert.equal(await submit.isEnabled(), false);
  await screens.last().click();
  await page.getByRole('tab', { name: /Change history/ }).click();
  await page.locator('.history-row').click();
  assert.equal(await editor.inputValue(), 'second draft');
  await editor.press('Enter');
  assert.equal(await submit.isEnabled(), true);
  assert.equal(await page.locator('.pin').count(), 1);
});

test('slider can be dragged below the bottom edge of the shorter revision', async t => {
  const page = await openReview(t, [[snapshot('before', 1000)], [snapshot('after', 5000)]]);
  await page.getByRole('tab', { name: /Change history/ }).click();
  await page.locator('.history-row').last().click();
  await page.getByRole('tab', { name: 'Slider' }).click();
  await page.locator('.diff-slider-after').evaluate(image => image.decode());
  const scroll = page.locator('.diff-slider-scroll');
  await scroll.evaluate(el => el.scrollTo(0, 3500));
  const { x, y } = await scroll.boundingBox();
  await page.mouse.move(x + 400, y + 100);
  await page.mouse.down();
  await page.mouse.move(x + 600, y + 100);
  await page.mouse.up();
  assert.equal(await page.locator('.diff-slider-divider').evaluate(el => el.style.left), '75%');
});
