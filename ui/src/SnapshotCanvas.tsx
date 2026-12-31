import { useCallback, useLayoutEffect, useRef } from 'react';
import type { MutableRefObject, PointerEvent, RefObject } from 'react';
import CommentEditor from './CommentEditor.tsx';
import CommentPin, { usePinPreview } from './CommentPin.tsx';
import { percentageRect, popoverOffset, rectFromPoints, selectionPlacement } from './geometry.ts';
import { useReviewStore } from './reviewStore.ts';
import type { Annotation, Drag, Selection, Snapshot } from './types.ts';

interface Props {
  editable: boolean;
  snapshot: Snapshot;
  imageWidth: number;
  entries: { annotation: Annotation; index: number }[];
  selected: Selection | null;
  currentDrag: Drag | null;
  imageRefs: MutableRefObject<Record<string, HTMLImageElement | null>>;
  pinRefs: MutableRefObject<Record<number, HTMLButtonElement | null>>;
  textareaRef: RefObject<HTMLTextAreaElement>;
  assetSrc: (snapshot: Snapshot) => string;
  onPointerDown: (snapshotId: string, event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: () => void;
  onActivate: (index: number) => void;
  onAddAnnotation: () => void;
  onImageLoad: () => void;
}

export default function SnapshotCanvas({
  editable,
  snapshot,
  imageWidth,
  entries,
  selected,
  currentDrag,
  imageRefs,
  pinRefs,
  textareaRef,
  assetSrc,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onActivate,
  onAddAnnotation,
  onImageLoad,
}: Props) {
  const active = useReviewStore((state) => state.active);
  const preview = usePinPreview(active, !!selected || !!currentDrag);
  const size = { width: snapshot.width, height: snapshot.height };
  const stageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const viewport = stage?.parentElement;
    const popup = stage?.querySelector<HTMLElement>('.comment-editor, .pin-popover');
    const anchor = popup?.parentElement;
    if (!viewport || !popup || !anchor) return;
    const position = () => {
      const frame = viewport.getBoundingClientRect();
      const bounds = anchor.getBoundingClientRect();
      const pin = { x: bounds.left - frame.left, y: bounds.top - frame.top };
      const visible = { width: viewport.clientWidth, height: viewport.clientHeight };
      if (pin.x < 0 || pin.y < 0 || pin.x > visible.width || pin.y > visible.height) return;
      popup.style.maxWidth = `${visible.width - 16}px`;
      popup.style.maxHeight = `${visible.height - 16}px`;
      const offset = popoverOffset(pin, popup.getBoundingClientRect(), visible);
      popup.style.left = `${offset.left}px`;
      popup.style.top = `${offset.top}px`;
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(viewport);
    observer.observe(popup);
    viewport.addEventListener('scroll', position);
    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', position);
    };
  }, [selected, preview.visible, imageWidth, snapshot.id]);
  const startSelection = useCallback(
    (event: PointerEvent<HTMLDivElement>) => onPointerDown(snapshot.id, event),
    [onPointerDown, snapshot.id],
  );

  return (
    <div
      ref={stageRef}
      className="canvas-stage"
      style={{ width: imageWidth }}
      onPointerDown={startSelection}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <img
        ref={(element) => {
          imageRefs.current[snapshot.id] = element;
        }}
        draggable={false}
        src={assetSrc(snapshot)}
        width={snapshot.width}
        height={snapshot.height}
        alt={snapshot.label}
        onLoad={onImageLoad}
      />
      <div className="stage-overlay">
        {entries.map(({ annotation, index }) => {
          const selection = annotation.selection;
          const placement = selectionPlacement(selection);
          return (
            <div key={index}>
              {selection.kind === 'rect' && (
                <div
                  className="selection-box saved-box"
                  style={percentageRect(
                    {
                      x: selection.x,
                      y: selection.y,
                      width: selection.width ?? 0,
                      height: selection.height ?? 0,
                    },
                    size,
                  )}
                />
              )}
              <CommentPin
                index={index}
                comment={annotation.comment}
                active={active}
                preview={preview}
                editable={editable}
                onActivate={onActivate}
                pinRef={(element) => {
                  pinRefs.current[index] = element;
                }}
                style={{
                  left: `${(placement.x / snapshot.width) * 100}%`,
                  top: `${(placement.y / snapshot.height) * 100}%`,
                }}
              />
            </div>
          );
        })}
        {currentDrag && (
          <div
            className="selection-box drawing-box"
            style={percentageRect(
              rectFromPoints({ x: currentDrag.startX, y: currentDrag.startY }, { x: currentDrag.x, y: currentDrag.y }),
              size,
            )}
          />
        )}
        {selected &&
          (() => {
            const placement = selectionPlacement(selected);
            return (
              <>
                {selected.kind === 'rect' && (
                  <div
                    className="selection-box drawing-box"
                    style={percentageRect(
                      {
                        x: selected.x,
                        y: selected.y,
                        width: selected.width ?? 0,
                        height: selected.height ?? 0,
                      },
                      size,
                    )}
                  />
                )}
                <div
                  className="draft-anchor"
                  style={{
                    left: `${(placement.x / snapshot.width) * 100}%`,
                    top: `${(placement.y / snapshot.height) * 100}%`,
                  }}
                >
                  <span className="draft-pin" aria-hidden="true" />
                  <CommentEditor snapshotId={snapshot.id} textareaRef={textareaRef} onSubmit={onAddAnnotation} />
                </div>
              </>
            );
          })()}
      </div>
    </div>
  );
}
