import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampZoom,
  imageViewAnchor,
  percentageInBounds,
  pointInImage,
  popoverOffset,
  rectFromPoints,
  selectionFromPoints,
  stepZoom,
} from './geometry.ts';

test('zooming out never enlarges a long document fitted below the manual minimum', () => {
  assert.equal(stepZoom(0.08, 0.8), 0.08);
  assert.equal(stepZoom(0.08, 1.25), 0.1);
  assert.equal(stepZoom(0.3, 0.8), 0.25);
});

test('fit keeps the reading position on each axis until it becomes scrollable again', () => {
  const frame = { x: 20, y: 100, width: 800, height: 600 };
  const image = { x: -80, y: -350, width: 1000, height: 3000 };
  const saved = imageViewAnchor(frame, image, { width: 200, height: 2400 });
  assert.deepEqual(saved, { x: 0.5, y: 0.25 });
  assert.deepEqual(imageViewAnchor(frame, frame, { width: 0, height: 0 }, saved), saved);
  const tall = { ...image, x: 20, width: 800, y: -1100 };
  assert.deepEqual(imageViewAnchor(frame, tall, { width: 0, height: 2400 }, { x: 0.3, y: 0.25 }), { x: 0.3, y: 0.5 });
});

test('normalizes points into rectangles and selections', () => {
  assert.deepEqual(rectFromPoints({ x: 8, y: 9 }, { x: 2, y: 3 }), { x: 2, y: 3, width: 6, height: 6 });
  assert.deepEqual(selectionFromPoints({ x: 1, y: 2 }, { x: 3, y: 4 }), { kind: 'point', x: 1, y: 2 });
  assert.deepEqual(selectionFromPoints({ x: 8, y: 9 }, { x: 2, y: 3 }), {
    kind: 'rect',
    x: 2,
    y: 3,
    width: 6,
    height: 6,
  });
});

test('axis-aligned drags never submit empty rectangles', () => {
  const start = { x: 40, y: 50 };
  for (const end of [
    { x: 160, y: 50 },
    { x: 40, y: 10 },
  ]) {
    assert.deepEqual(selectionFromPoints(start, end), { kind: 'point', ...start });
  }
  assert.equal(selectionFromPoints(start, { x: 160, y: 51 }).kind, 'rect');
});

test('popovers flip at viewport edges and stay inside narrow panes', () => {
  const popup = { width: 290, height: 160 };
  const viewport = { width: 900, height: 624 };
  assert.deepEqual(popoverOffset({ x: 805, y: 602 }, popup, viewport), { left: -322, top: -160 });
  const offset = popoverOffset({ x: 156, y: 140 }, popup, { width: 312, height: 245 });
  assert.ok(156 + offset.left >= 8 && 156 + offset.left + popup.width <= 304);
  assert.ok(140 + offset.top >= 8 && 140 + offset.top + popup.height <= 237);
});

test('maps and clamps client coordinates', () => {
  assert.deepEqual(
    pointInImage({ x: 70, y: 80 }, { x: 20, y: 30, width: 100, height: 100 }, { width: 200, height: 300 }),
    { x: 100, y: 150 },
  );
  assert.equal(percentageInBounds(175, { x: 50, width: 100 }), 100);
  assert.equal(clampZoom(8), 4);
});
