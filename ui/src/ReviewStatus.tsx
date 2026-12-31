import { useEffect, useState } from 'react';
import { messages } from './i18n.ts';
import { findCurrentProgress, findOpenQuestion, recoveryMarkdown } from './reviewMessages.ts';
import { useReviewStore } from './reviewStore.ts';
import type { ReviewData } from './types.ts';

// A stalled session should offer recovery, not an indefinite loading animation.
// Use the same inactivity clock for both, without changing the server state.
export function useReviewActivity(review: ReviewData | null, status: string, error: string) {
  const [quiet, setQuiet] = useState(false);
  const activity = review?.activity;
  const items = review?.messages;
  const last = items?.[items.length - 1];
  const revision = review?.revisions?.length;
  const revisionDate = review?.revisions?.[review.revisions.length - 1]?.created_at;
  const inChat = last?.handed_off_at && Date.parse(last.handed_off_at) >= new Date(revisionDate ?? 0).getTime();
  const awaitingReviewer = Boolean(findOpenQuestion(items) || inChat);
  const monitor =
    !activity?.waiting && !awaitingReviewer && ((status === 'ready' && !!activity) || status === 'submitted');
  useEffect(() => {
    setQuiet(false);
    if (!monitor) return;
    const timer = window.setTimeout(() => setQuiet(true), activity?.delivered ? 180_000 : 60_000);
    return () => window.clearTimeout(timer);
  }, [monitor, status, activity?.delivered, revision, last?.id]);
  return {
    quiet: monitor && quiet,
    awaitingAI: status === 'submitted' && !awaitingReviewer && !error && !quiet,
  };
}

// The single status label, shown at the center of the loading frame.
export function ReviewStatus({ awaitingAI }: { awaitingAI: boolean }) {
  const t = messages[useReviewStore((state) => state.locale)];
  const status = useReviewStore((state) => state.status);
  const review = useReviewStore((state) => state.review);
  const revisions = review?.revisions;
  const progress = findCurrentProgress(review?.messages, revisions?.[revisions.length - 1]?.created_at);
  const delivered = review?.activity?.delivered;
  let text = t.status.updating;
  if (status === 'submitting') text = t.status.submitting;
  else if (status === 'submitted' && awaitingAI) text = progress?.text || (delivered ? t.thinking : t.awaitingAI);
  else if (status === 'submitted') text = delivered ? t.delivered : t.status.submitted;
  return (
    <span className="capture-status" role="status" title={text}>
      {text}
    </span>
  );
}

// Silence is not proof the agent stopped. Offer help without ending the
// session or changing the status, and remove it when activity resumes.
export function RecoveryNotice({ error, quiet }: { error: string; quiet: boolean }) {
  const t = messages[useReviewStore((state) => state.locale)];
  const review = useReviewStore((state) => state.review);
  const annotations = useReviewStore((state) => state.annotations);
  const drafts = useReviewStore((state) => state.drafts);
  const [copied, setCopied] = useState('');
  const [fallback, setFallback] = useState('');
  useEffect(() => {
    setCopied('');
    setFallback('');
  }, [error, quiet]);
  if (!error && !quiet) return null;

  const copy = async (label: string, value: string) => {
    setFallback('');
    setCopied('');
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setFallback(value);
    }
  };
  const hasComments = annotations.length > 0 || Object.values(drafts).some((draft) => draft.comment.trim());
  return (
    <div className={error ? 'error-banner' : 'recovery-notice'}>
      {error && <span role="alert">{error}</span>}
      {review && (
        <details
          className="recovery-options"
          onToggle={(e) => {
            if (!e.currentTarget.open) {
              setCopied('');
              setFallback('');
            }
          }}
        >
          <summary>{error ? t.recovery : t.quietReview}</summary>
          <div>
            {hasComments && (
              <button
                className="button button-quiet"
                onClick={() => copy(t.copyComments, recoveryMarkdown(review, annotations, drafts, t.draft))}
              >
                {t.copyComments}
              </button>
            )}
            <button className="button button-quiet" onClick={() => copy(t.copyResume, t.resume(review.review_id))}>
              {t.copyResume}
            </button>
            {copied && (
              <span role="status">
                {copied} · {t.copied}
              </span>
            )}
            {fallback && (
              <label>
                {t.manualCopy}
                <textarea readOnly value={fallback} onFocus={(e) => e.target.select()} />
              </label>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
