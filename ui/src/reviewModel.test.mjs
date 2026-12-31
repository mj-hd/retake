import assert from 'node:assert/strict';
import test from 'node:test';
import {
  derivePanePresentation,
  deriveReviewPresentation,
  filterAnnotationsForSnapshots,
  groupSnapshots,
  isLatestRevisionComplete,
  selectionCenter,
  snapshotGroupIndex,
} from './reviewModel.ts';

const snapshot = (id, zoomGroup = null, zoomLevel = null) => ({
  id,
  label: id,
  width: 100,
  height: 100,
  asset_url: `/assets/${id}`,
  zoom_group: zoomGroup,
  zoom_level: zoomLevel,
});

test('groups snapshots by zoom group and sorts their levels', () => {
  const groups = groupSnapshots([snapshot('source', 0, 1), snapshot('overview', 0, 0), snapshot('standalone')]);
  assert.deepEqual(
    groups.map((group) => [group.key, group.levels.map((level) => level.id)]),
    [
      ['g0', ['overview', 'source']],
      ['standalone', ['standalone']],
    ],
  );
});

test('100% uses logical snapshot pixels regardless of page length or capture density', () => {
  for (const layout of ['canvas', 'document']) {
    const page = { ...snapshot('page'), layout, width: 1280, height: 10000 };
    const options = {
      group: groupSnapshots([page])[0],
      groupIndex: 0,
      sourceZoom: 1.6,
      annotations: [],
      drag: null,
    };
    assert.equal(derivePanePresentation({ ...options, zoom: 1 }).imageWidth, 1280);
    assert.equal(derivePanePresentation({ ...options, zoom: 1.25 }).imageWidth, 1600);
  }
});

test('derives the capturing presentation from review state', () => {
  const previous = snapshot('previous');
  const review = {
    review_id: 'review',
    status: 'updating',
    snapshots: [],
    revisions: [
      { number: 1, created_at: '2026-01-01T00:00:00Z', snapshots: [previous] },
      { number: 2, created_at: '2026-01-01T00:01:00Z', snapshots: [] },
    ],
  };
  const capturedAnnotations = [{ snapshot_id: 'previous', selection: { kind: 'point', x: 1, y: 2 }, comment: 'x' }];
  const presentation = deriveReviewPresentation({
    review,
    selectedRevision: 2,
    status: 'updating',
    diffMode: 'off',
    annotations: [],
    capturedAnnotations,
  });
  assert.equal(presentation.isCapturing, true);
  assert.deepEqual(presentation.renderedSnapshots, [previous]);
  assert.deepEqual(presentation.visibleAnnotations, capturedAnnotations);
});

test('a submitted empty provisional revision keeps the capturing presentation', () => {
  const previous = snapshot('previous');
  const review = {
    review_id: 'review',
    status: 'submitted',
    snapshots: [],
    revisions: [
      { number: 1, created_at: '2026-01-01T00:00:00Z', snapshots: [previous] },
      { number: 2, created_at: '2026-01-01T00:01:00Z', snapshots: [] },
    ],
  };
  const capturedAnnotations = [{ snapshot_id: 'previous', selection: { kind: 'point', x: 1, y: 2 }, comment: 'x' }];
  const presentation = deriveReviewPresentation({
    review,
    selectedRevision: 2,
    status: 'submitted',
    diffMode: 'off',
    annotations: [],
    capturedAnnotations,
  });
  assert.equal(presentation.isCapturing, true);
  assert.deepEqual(presentation.renderedSnapshots, [previous]);
  assert.deepEqual(presentation.visibleAnnotations, capturedAnnotations);
  // Looking at the submitted revision itself leaves the waiting frame.
  const submitted = deriveReviewPresentation({
    review,
    selectedRevision: 1,
    status: 'submitted',
    diffMode: 'off',
    annotations: [],
    capturedAnnotations,
  });
  assert.equal(submitted.isCapturing, false);
  assert.deepEqual(submitted.renderedSnapshots, [previous]);
});

test('finds selection centers and snapshot group indices', () => {
  const levels = [snapshot('overview', 2, 0), snapshot('source', 2, 1), snapshot('other')];
  assert.deepEqual(selectionCenter({ kind: 'rect', x: 10, y: 20, width: 8, height: 6 }), { x: 14, y: 23 });
  assert.equal(snapshotGroupIndex(levels, levels[1]), 0);
  assert.equal(snapshotGroupIndex(levels, levels[2]), 1);
});

test('submission, delivery and finish keep the canvas and annotations visible without capturing', () => {
  const annotations = [{ snapshot_id: 'first', selection: { kind: 'point', x: 5, y: 7 }, comment: 'x' }];
  for (const status of ['submitting', 'submitted', 'finished']) {
    const review = { status, snapshots: [snapshot('first')] };
    const view = deriveReviewPresentation({
      review,
      selectedRevision: 1,
      status,
      diffMode: 'off',
      annotations,
      capturedAnnotations: [],
    });
    assert.equal(view.isCapturing, false);
    assert.equal(view.editable, false);
    assert.deepEqual(view.renderedSnapshots, review.snapshots);
    assert.deepEqual(view.visibleAnnotations, annotations);
  }
});

test('only treats a populated revision after updating as complete', () => {
  const first = { number: 1, created_at: '2026-01-01T00:00:00Z', snapshots: [snapshot('first')] };
  const draft = { number: 2, created_at: '2026-01-01T00:01:00Z', snapshots: [] };
  const completed = { ...draft, snapshots: [snapshot('second')] };

  assert.equal(
    isLatestRevisionComplete({ review_id: 'review', status: 'updating', snapshots: [], revisions: [first, draft] }),
    false,
  );
  assert.equal(
    isLatestRevisionComplete({
      review_id: 'review',
      status: 'updating',
      snapshots: completed.snapshots,
      revisions: [first, completed],
    }),
    false,
  );
  assert.equal(
    isLatestRevisionComplete({
      review_id: 'review',
      status: 'pending',
      snapshots: completed.snapshots,
      revisions: [first, completed],
    }),
    true,
  );
});

test('removes annotations whose snapshots are from another revision', () => {
  const valid = { snapshot_id: 'current', selection: { kind: 'point', x: 1, y: 2 }, comment: 'valid' };
  const stale = { snapshot_id: 'previous', selection: { kind: 'point', x: 3, y: 4 }, comment: 'stale' };
  assert.deepEqual(filterAnnotationsForSnapshots([valid, stale], [snapshot('current')]), [valid]);
});
