import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { imageViewAnchor, stepZoom } from './geometry.ts';
import { useReviewStore } from './reviewStore.ts';

function viewSurface(pane: HTMLElement): HTMLElement {
  return (
    pane.querySelector<HTMLElement>(
      '.canvas-scroll, .diff-slider-scroll, .image-diff-highlight, .diff-side, .code-diff',
    ) ?? pane
  );
}

function viewImage(pane: HTMLElement): HTMLImageElement | null {
  return pane.querySelector<HTMLImageElement>('.canvas-stage img, .diff-slider img, .diff-overlay img, .diff-side img');
}

interface Options {
  selectedRevision: number;
  activeGroup: number;
  isCapturing: boolean;
  groupsKey: string;
}

export function useCanvasView({ selectedRevision, activeGroup, isCapturing, groupsKey }: Options) {
  const diffMode = useReviewStore((state) => state.diffMode);
  const zoom = useReviewStore((state) => state.zoom);
  const setZoom = useReviewStore((state) => state.setZoom);
  const canvasRef = useRef<HTMLElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const restoringView = useRef(false);
  const viewAnchors = useRef<Record<string, { x: number; y: number; image: boolean }>>({});
  const viewTransitionEpoch = useRef(0);

  const rememberCanvasView = useCallback(() => {
    const pane = gridRef.current?.querySelector<HTMLElement>('.canvas-pane');
    if (!pane) return;
    const key = pane.dataset.groupKey;
    if (!key) return;
    const surface = viewSurface(pane);
    const image = viewImage(pane);
    const rect = image?.getBoundingClientRect();
    if (rect?.width && rect.height) {
      const range = {
        width: surface.scrollWidth - surface.clientWidth,
        height: surface.scrollHeight - surface.clientHeight,
      };
      const previous = viewAnchors.current[key];
      viewAnchors.current[key] = {
        ...imageViewAnchor(surface.getBoundingClientRect(), rect, range, previous?.image ? previous : undefined),
        image: true,
      };
    } else if (surface.classList.contains('code-diff')) {
      viewAnchors.current[key] = {
        x: surface.scrollLeft / Math.max(1, surface.scrollWidth - surface.clientWidth),
        y: surface.scrollTop / Math.max(1, surface.scrollHeight - surface.clientHeight),
        image: false,
      };
    }
  }, []);

  const beginViewTransition = useCallback(() => {
    rememberCanvasView();
    restoringView.current = true;
    viewTransitionEpoch.current++;
  }, [rememberCanvasView]);

  const fitSnapshot = useCallback(() => {
    const surface = gridRef.current?.querySelector<HTMLElement>('.canvas-scroll');
    const image = surface?.querySelector('img');
    if (!surface || !image) return;
    const padding = parseFloat(getComputedStyle(surface).paddingLeft) * 2;
    const scale = Math.min(
      (surface.clientWidth - padding) / image.width,
      (surface.clientHeight - padding) / image.height,
    );
    if (scale > 0 && scale < 1) {
      beginViewTransition();
      setZoom(scale);
    }
  }, [beginViewTransition, setZoom]);

  const restoreCanvasView = useCallback((): boolean => {
    const pane = gridRef.current?.querySelector<HTMLElement>('.canvas-pane');
    if (!pane) return false;
    const key = pane.dataset.groupKey;
    const anchor = key ? viewAnchors.current[key] : undefined;
    if (!anchor) return true;
    const surface = viewSurface(pane);
    const image = viewImage(pane);
    if (anchor.image && image && image.getBoundingClientRect().height) {
      const frame = surface.getBoundingClientRect();
      const rect = image.getBoundingClientRect();
      surface.scrollLeft += rect.left + rect.width * anchor.x - frame.left - frame.width / 2;
      surface.scrollTop += rect.top + rect.height * anchor.y - frame.top - frame.height / 2;
      return true;
    }
    if (!anchor.image && surface.classList.contains('code-diff')) {
      surface.scrollLeft = anchor.x * Math.max(0, surface.scrollWidth - surface.clientWidth);
      surface.scrollTop = anchor.y * Math.max(0, surface.scrollHeight - surface.clientHeight);
      return true;
    }
    return !anchor.image && !!pane.querySelector('.scene-viewport');
  }, []);

  const finishViewTransition = useCallback(() => {
    if (!restoreCanvasView()) return;
    const epoch = viewTransitionEpoch.current;
    requestAnimationFrame(() => {
      if (epoch === viewTransitionEpoch.current) restoringView.current = false;
    });
  }, [restoreCanvasView]);

  useLayoutEffect(() => {
    if (!isCapturing) finishViewTransition();
  }, [selectedRevision, activeGroup, diffMode, isCapturing, zoom, groupsKey, finishViewTransition]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      beginViewTransition();
      setZoom((current) => stepZoom(current, event.deltaY > 0 ? 0.9 : 1.1));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [groupsKey, beginViewTransition, setZoom]);

  return {
    canvasRef,
    gridRef,
    restoringView,
    rememberCanvasView,
    beginViewTransition,
    finishViewTransition,
    fitSnapshot,
  };
}
