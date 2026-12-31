import assert from 'node:assert/strict';
import test from 'node:test';
import { findCurrentProgress, findOpenQuestion, recoveryMarkdown } from './reviewMessages.ts';

test('recovery uses resolved references or source coordinates and includes drafts, not session URLs', () => {
  const review = { snapshots: [{ id: 'a', label: 'page', asset_url: '/file?token=secret' }] };
  const selection = { kind: 'rect', x: 10.2, y: 19.9, width: 42, height: 33 };
  const notes = [{ snapshot_id: 'a', selection, comment: 'hello\nworld', reference: 'line 3' }];
  const md = recoveryMarkdown(review, notes, { a: { selection, comment: 'unfinished' } }, 'Draft');
  assert.equal(md, '### 1. line 3\n\nhello\nworld\n\n### 2. page (10, 20 · 42×33)\n\n[Draft] unfinished');
  assert.equal(notes.length, 1);
});

const question = (overrides) => ({
  id: 'question',
  kind: 'question',
  text: 'Which one?',
  reply: null,
  handed_off_at: null,
  created_at: '2026-01-01T00:00:00Z',
  ...overrides,
});

test('returns the latest unanswered in-review question', () => {
  const latest = question({ id: 'latest' });
  assert.equal(findOpenQuestion([question({ id: 'first' }), latest]), latest);
});

test('does not replace the question being answered when a new question arrives', () => {
  const first = question({ id: 'first' });
  const next = question({ id: 'next' });
  assert.equal(findOpenQuestion([first, next], first.id), first);
  assert.equal(findOpenQuestion([{ ...first, reply: 'Red' }, next], first.id), next);
  assert.equal(findOpenQuestion([{ ...first, handed_off_at: 'now' }, next], first.id), next);
});

test('does not reopen replied or chat-handoff questions', () => {
  assert.equal(findOpenQuestion([question({ reply: 'Done' })]), undefined);
  assert.equal(findOpenQuestion([question({ handed_off_at: '2026-01-01T00:01:00Z' })]), undefined);
});

test('returns progress posted after the latest revision', () => {
  const progress = { ...question({ kind: 'progress', text: 'Updating' }), created_at: '2026-01-01T00:02:00Z' };
  assert.equal(findCurrentProgress([progress], '2026-01-01T00:01:00Z'), progress);
  assert.equal(findCurrentProgress([progress], '2026-01-01T00:03:00Z'), undefined);
  assert.equal(findCurrentProgress([progress, question({ reply: 'Yes' })], undefined), undefined);
});
