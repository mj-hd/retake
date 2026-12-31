import type { Selection } from './types.ts';

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function clampZoom(zoom: number, minimum = 0.25, maximum = 4): number {
  return clamp(zoom, minimum, maximum);
}

export function stepZoom(current: number, factor: number): number {
  // Fitting a tall document can put us below the usual manual minimum.
  return clampZoom(current * factor, Math.min(current, 0.25));
}

export function rectFromPoints(start: Point, end: Point): Rect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

export function selectionFromPoints(start: Point, end: Point, threshold = 4): Selection {
  const rect = rectFromPoints(start, end);
  if (!rect.width || !rect.height || (rect.width < threshold && rect.height < threshold)) {
    return { kind: 'point', ...start };
  }
  return { kind: 'rect', ...rect };
}

export function pointInImage(client: Point, bounds: Rect, image: Size): Point {
  return {
    x: clamp(((client.x - bounds.x) * image.width) / bounds.width, 0, image.width),
    y: clamp(((client.y - bounds.y) * image.height) / bounds.height, 0, image.height),
  };
}

export function imageViewAnchor(frame: Rect, image: Rect, scrollRange: Size, previous?: Point): Point {
  // A fitted axis has no scroll position. Keep the previous reading position
  // instead of replacing it with the center of the entire document.
  const center = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
  const anchor = pointInImage(center, image, { width: 1, height: 1 });
  return {
    x: previous && scrollRange.width <= 0 ? previous.x : anchor.x,
    y: previous && scrollRange.height <= 0 ? previous.y : anchor.y,
  };
}

export function percentageInBounds(clientX: number, bounds: Pick<Rect, 'x' | 'width'>): number {
  return clamp(((clientX - bounds.x) / bounds.width) * 100, 0, 100);
}

export function selectionPlacement(selection: Selection) {
  const width = selection.kind === 'rect' ? (selection.width ?? 0) : 0;
  const height = selection.kind === 'rect' ? (selection.height ?? 0) : 0;
  const x = selection.x + width;
  const y = selection.y + height;
  return { x, y };
}

// Return offsets from the pin, using the visible scrollport rather than the
// full image. On narrow panes neither side may fit, so clamp the result.
export function popoverOffset(pin: Point, popup: Size, viewport: Size) {
  const gap = 32;
  const inset = 8;
  const rightFits = pin.x + gap + popup.width <= viewport.width - inset;
  const left = rightFits || pin.x < viewport.width / 2 ? pin.x + gap : pin.x - gap - popup.width;
  const top = pin.y + popup.height + inset <= viewport.height ? pin.y : pin.y - popup.height;
  return {
    left: clamp(left, inset, viewport.width - popup.width - inset) - pin.x,
    top: clamp(top, inset, viewport.height - popup.height - inset) - pin.y,
  };
}

export function percentageRect(rect: Rect, size: Size) {
  return {
    left: `${(rect.x / size.width) * 100}%`,
    top: `${(rect.y / size.height) * 100}%`,
    width: `${(rect.width / size.width) * 100}%`,
    height: `${(rect.height / size.height) * 100}%`,
  };
}

export function movedBeyond(start: Point, end: Point, threshold = 4): boolean {
  return Math.abs(end.x - start.x) + Math.abs(end.y - start.y) > threshold;
}
