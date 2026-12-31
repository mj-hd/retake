import assert from 'node:assert/strict';
import test from 'node:test';
import { commentKeyAction } from './commentEditorModel.ts';

const enter = {
  key: 'Enter',
  shiftKey: false,
  isComposing: false,
  keyCode: 13,
};

test('submits with Enter and keeps Shift plus Enter for a new line', () => {
  assert.equal(commentKeyAction(enter, false, false), 'submit');
  assert.equal(commentKeyAction({ ...enter, shiftKey: true }, false, false), 'native');
  assert.equal(commentKeyAction({ ...enter, shiftKey: true }, false, true), 'native');
});

test('leaves active conversion to the IME', () => {
  assert.equal(commentKeyAction({ ...enter, isComposing: true }, false, false), 'native');
  assert.equal(commentKeyAction({ ...enter, keyCode: 229 }, true, false), 'native');
  assert.equal(commentKeyAction(enter, true, false), 'native');
});

test('Escape cancels IME conversion without discarding the draft', () => {
  const escape = { ...enter, key: 'Escape', keyCode: 27 };
  assert.equal(commentKeyAction(escape, true, false), 'native');
  assert.equal(commentKeyAction({ ...escape, isComposing: true }, false, false), 'native');
  assert.equal(commentKeyAction({ ...escape, keyCode: 229 }, false, false), 'native');
  assert.equal(commentKeyAction(escape, false, false), 'dismiss');
});

test('consumes the confirming Enter after compositionend without a newline or submission', () => {
  assert.equal(commentKeyAction(enter, false, true), 'consume');
  assert.equal(commentKeyAction({ ...enter, keyCode: 229 }, false, false), 'consume');
  assert.equal(commentKeyAction({ ...enter, key: 'a' }, false, true), 'native');
});
