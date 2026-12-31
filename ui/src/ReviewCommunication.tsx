import { useState } from 'react';
import QuestionPanel from './QuestionPanel.tsx';
import { handoffQuestion, replyToQuestion } from './reviewApi.ts';
import { findOpenQuestion } from './reviewMessages.ts';
import { ReviewStatus } from './ReviewStatus.tsx';
import { useReviewStore } from './reviewStore.ts';

interface Props {
  loading: boolean;
  awaitingAI: boolean;
  token: string | null;
}

export default function ReviewCommunication({ loading, awaitingAI, token }: Props) {
  const review = useReviewStore((state) => state.review);
  const status = useReviewStore((state) => state.status);
  const [editingId, setEditingId] = useState<string>();
  const setReview = useReviewStore((state) => state.setReview);
  const openQuestion =
    status === 'cancelled' || status === 'finished' ? undefined : findOpenQuestion(review?.messages, editingId);

  const answer = async (reply: string | null) => {
    if (!review || !openQuestion) return;
    const id = openQuestion.id;
    if (reply === null) await handoffQuestion(review.review_id, id, token);
    else await replyToQuestion(review.review_id, id, token, reply);
    const response = reply === null ? { handed_off_at: new Date().toISOString() } : { reply };
    setReview(
      (current) =>
        current && {
          ...current,
          messages: current.messages?.map((message) => (message.id === id ? { ...message, ...response } : message)),
        },
    );
  };

  if (!loading && !openQuestion) return null;
  return (
    <div className="canvas-center-overlay">
      {loading && !openQuestion && <ReviewStatus awaitingAI={awaitingAI} />}
      {openQuestion && (
        <QuestionPanel key={openQuestion.id} question={openQuestion} onEdit={setEditingId} onAnswer={answer} />
      )}
    </div>
  );
}
