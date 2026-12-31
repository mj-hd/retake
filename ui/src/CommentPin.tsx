import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, Ref } from 'react';
import { messages } from './i18n.ts';
import { useReviewStore } from './reviewStore.ts';

// Hover previews are local to a canvas. Only clicks change the persistent
// selection, which is shared with the sidebar.
export function usePinPreview(active: number | null, drafting: boolean) {
  const [hover, setHover] = useState<number | null>(null);
  const timeout = useRef<number>();
  const setActive = useReviewStore((state) => state.setActive);
  const visible = active ?? (drafting ? null : hover);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  useEffect(() => {
    if (visible === null) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        setHover(null);
        setActive(null);
      }
    };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [visible, setActive]);
  return {
    visible,
    enter(index: number | null) {
      window.clearTimeout(timeout.current);
      setHover(index);
    },
    leave() {
      // Allow crossing the gap between a pin and its floating panel.
      window.clearTimeout(timeout.current);
      timeout.current = window.setTimeout(() => setHover(null), 220);
    },
  };
}

interface Props {
  index: number;
  comment: string;
  active: number | null;
  preview: ReturnType<typeof usePinPreview>;
  editable: boolean;
  style: CSSProperties;
  sceneEdges?: string;
  onActivate: (index: number) => void;
  pinRef?: Ref<HTMLButtonElement>;
}

export default function CommentPin({
  index,
  comment,
  active,
  preview,
  editable,
  style,
  sceneEdges,
  onActivate,
  pinRef,
}: Props) {
  const t = messages[useReviewStore((state) => state.locale)];
  const remove = useReviewStore((state) => state.removeAnnotation);
  const prefix = sceneEdges === undefined ? 'pin' : 'scene-pin';
  const open = preview.visible === index;
  return (
    <div
      className={`${prefix}-group ${open ? `${prefix}-group-active` : ''} ${sceneEdges ?? ''}`}
      style={style}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch' && event.buttons === 0 && active === null) preview.enter(index);
      }}
      onPointerLeave={preview.leave}
    >
      <button
        ref={pinRef}
        className={`${prefix} ${open ? `${prefix}-active` : ''}`}
        onClick={() => {
          preview.enter(null);
          onActivate(index);
        }}
        aria-label={t.pinLabel(index + 1, comment)}
        aria-expanded={open}
        aria-pressed={active === index}
      >
        {index + 1}
      </button>
      {open && (
        <div className={`${prefix}-popover`}>
          <span className="popover-top">
            <span className="popover-index">#{index + 1}</span>
            {editable && (
              <button
                className="icon-button pin-delete"
                title={t.remove}
                aria-label={t.removeLabel(index + 1)}
                onClick={() => {
                  preview.enter(null);
                  remove(index);
                }}
              >
                ×
              </button>
            )}
          </span>
          <p>{comment}</p>
        </div>
      )}
    </div>
  );
}
