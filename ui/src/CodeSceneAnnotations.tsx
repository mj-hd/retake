import { sceneSelectionPlacement } from './CodeSceneTypes.ts';
import type { SceneEntry, SceneSelection } from './CodeSceneTypes.ts';
import CommentPin, { usePinPreview } from './CommentPin.tsx';

interface Props {
  editable: boolean;
  entries: SceneEntry[];
  active: number | null;
  draft: SceneSelection | null;
  rubber: SceneSelection | null;
  zoom: number;
  pan: { x: number; y: number };
  viewSize: { width: number; height: number };
  onActivate: (index: number | null) => void;
}

export default function CodeSceneAnnotations({
  editable,
  entries,
  active,
  draft,
  rubber,
  zoom,
  pan,
  viewSize,
  onActivate,
}: Props) {
  const preview = usePinPreview(active, !!draft || !!rubber);
  return (
    <>
      {entries.map((entry) => {
        const placement = sceneSelectionPlacement(entry.selection, zoom, pan, viewSize);
        return (
          <div key={entry.index}>
            {entry.selection.kind === 'rect' && (
              <div
                className="scene-saved-box"
                style={{
                  left: entry.selection.x,
                  top: entry.selection.y,
                  width: entry.selection.width,
                  height: entry.selection.height,
                }}
              />
            )}
            <CommentPin
              index={entry.index}
              comment={entry.comment}
              active={active}
              preview={preview}
              editable={editable}
              onActivate={onActivate}
              sceneEdges={`${placement.edgeRight ? 'scene-pin-edge-right' : ''} ${placement.edgeBottom ? 'scene-pin-edge-bottom' : ''}`}
              style={{ left: placement.x, top: placement.y, transform: `scale(${1 / zoom})` }}
            />
          </div>
        );
      })}

      {draft &&
        (() => {
          const placement = sceneSelectionPlacement(draft, zoom, pan, viewSize);
          return (
            <>
              {draft.kind === 'rect' && (
                <div
                  className="scene-draft-box"
                  style={{ left: draft.x, top: draft.y, width: draft.width, height: draft.height }}
                />
              )}
              <div
                className="scene-draft-group"
                style={{ left: placement.x, top: placement.y, transform: `scale(${1 / zoom})` }}
              >
                <span className="scene-draft-pin">+</span>
              </div>
            </>
          );
        })()}

      {rubber && (rubber.width ?? 0) > 0 && (
        <div
          className="scene-draft-box"
          style={{ left: rubber.x, top: rubber.y, width: rubber.width, height: rubber.height }}
        />
      )}
    </>
  );
}
