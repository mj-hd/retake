import { useCallback, useRef } from 'react';
import type { ChangeEvent, KeyboardEvent, PointerEvent, RefObject } from 'react';
import { commentKeyAction } from './commentEditorModel.ts';
import { messages } from './i18n.ts';
import { useReviewStore } from './reviewStore.ts';

interface Props {
  snapshotId: string;
  textareaRef: RefObject<HTMLTextAreaElement>;
  onSubmit: () => void;
}

export default function CommentEditor({ snapshotId, textareaRef, onSubmit }: Props) {
  const locale = useReviewStore((state) => state.locale);
  const comment = useReviewStore((state) => state.drafts[snapshotId]?.comment ?? '');
  const setComment = useReviewStore((state) => state.setComment);
  const setDraft = useReviewStore((state) => state.setDraft);
  const t = messages[locale];
  const composingRef = useRef(false);
  const compositionEndedAtRef = useRef(-Infinity);
  const closeEditor = useCallback(() => setDraft(snapshotId, null), [setDraft, snapshotId]);
  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      const action = commentKeyAction(
        event.nativeEvent,
        composingRef.current,
        performance.now() - compositionEndedAtRef.current < 200,
      );
      if (action !== 'native') event.preventDefault();
      if (action === 'submit') onSubmit();
      if (action === 'dismiss') closeEditor();
    },
    [closeEditor, onSubmit],
  );
  const stopPointerPropagation = useCallback((event: PointerEvent) => event.stopPropagation(), []);
  const updateComment = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => setComment(snapshotId, event.target.value),
    [setComment, snapshotId],
  );
  const startComposition = useCallback(() => {
    composingRef.current = true;
    compositionEndedAtRef.current = -Infinity;
  }, []);
  const endComposition = useCallback(() => {
    composingRef.current = false;
    compositionEndedAtRef.current = performance.now();
  }, []);
  const onKeyUp = useCallback((event: KeyboardEvent<HTMLTextAreaElement>) => {
    // A second, deliberate Enter should submit even within the guard period.
    if (event.key === 'Enter') compositionEndedAtRef.current = -Infinity;
  }, []);
  return (
    <div className="comment-editor" onPointerDown={stopPointerPropagation}>
      <div className="editor-title">
        <span>{t.add}</span>
        <button className="icon-button" onClick={closeEditor} aria-label={t.close}>
          ×
        </button>
      </div>
      <textarea
        ref={textareaRef}
        value={comment}
        onChange={updateComment}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onCompositionStart={startComposition}
        onCompositionEnd={endComposition}
        placeholder={t.placeholder}
        rows={2}
      />
      <div className="editor-actions">
        <small>{t.keyboard}</small>
        <button className="button button-primary" onClick={onSubmit} disabled={!comment.trim()}>
          {t.add}
        </button>
      </div>
    </div>
  );
}
