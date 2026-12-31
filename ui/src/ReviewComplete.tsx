import { useEffect, useRef, useState } from 'react';
import { BrandSymbol } from './BrandMark.tsx';
import { messages } from './i18n.ts';
import { groupSnapshots } from './reviewModel.ts';
import { useReviewStore } from './reviewStore.ts';
import type { ReviewData } from './types.ts';
import './reviewComplete.css';

interface Props {
  review: ReviewData;
  onViewFeedback: () => void;
  onClose: () => void;
  autoClose: boolean;
}

const closeDelay = 10;

function CloseCountdown({ onClose }: Pick<Props, 'onClose'>) {
  const t = messages[useReviewStore((state) => state.locale)];
  const [seconds, setSeconds] = useState(closeDelay);
  useEffect(() => {
    const deadline = Date.now() + closeDelay * 1000;
    const tick = window.setInterval(() => setSeconds(Math.max(1, Math.ceil((deadline - Date.now()) / 1000))), 1000);
    const timer = window.setTimeout(onClose, closeDelay * 1000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(tick);
    };
  }, [onClose]);

  return (
    <p className="completion-countdown" role="timer">
      {t.closesIn(seconds)}
    </p>
  );
}

function CompletionMark() {
  return (
    <svg className="completion-mark" viewBox="-28 0 184 128" fill="none" aria-hidden="true">
      <BrandSymbol />
      <g strokeLinecap="round" strokeLinejoin="round">
        <path className="completion-check" d="m52 64 8 8 16-17" stroke="white" strokeWidth="6" pathLength="1" />
        <g className="completion-rays" stroke="var(--color-accent)" strokeWidth="4">
          <path d="M-12 40l-6-4M-12 67l-9 2M140 60l9-2M140 88l6 4" />
          <circle cx="137" cy="26" r="1.5" />
          <circle cx="-9" cy="96" r="1.5" />
        </g>
      </g>
    </svg>
  );
}

export default function ReviewComplete({ review, onViewFeedback, onClose, autoClose }: Props) {
  const t = messages[useReviewStore((state) => state.locale)];
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const total = review.feedback?.length
    ? review.feedback.reduce((count, round) => count + round.annotations.length, 0)
    : (review.annotations?.length ?? 0);
  const screens = groupSnapshots(review.snapshots).length;
  const revisions = review.revisions?.length ?? 1;
  const message = review.activity?.finish_message;
  return (
    <main className="completion" aria-labelledby="completion-heading">
      <section>
        <CompletionMark />
        <h1 id="completion-heading" ref={heading} tabIndex={-1}>
          {t.completionTitle}
        </h1>
        <div className="completion-stats">
          <span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="4" width="18" height="14" rx="3" />
              <path d="M9 21h6" />
            </svg>
            {t.completedScreens(screens)}
          </span>
          <span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 11a8 8 0 0 1-8 8H4v-8a8 8 0 0 1 16 0Z" />
              <path d="M9 10h6m-6 3h4" />
            </svg>
            {t.completedComments(total)}
          </span>
          {revisions > 1 && (
            <span>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m2 8 10-5 10 5-10 5Zm1 5 9 4.5 9-4.5M3 17l9 4.5 9-4.5" />
              </svg>
              {t.completedRevisions(revisions)}
            </span>
          )}
        </div>
        {message && <p className="completion-message">{message}</p>}
        <div className="completion-actions">
          <button className="button button-quiet" onClick={onViewFeedback}>
            {t.viewFeedback}
          </button>
          <button className="button button-primary" onClick={onClose}>
            {t.closeWindow}
          </button>
        </div>
        {autoClose && <CloseCountdown onClose={onClose} />}
      </section>
    </main>
  );
}
