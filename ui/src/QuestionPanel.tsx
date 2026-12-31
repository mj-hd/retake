import { useState } from 'react';
import { messages } from './i18n.ts';
import { useReviewStore } from './reviewStore.ts';
import type { ReviewMessage } from './types.ts';

interface Props {
  question: ReviewMessage;
  onEdit: (id: string) => void;
  onAnswer: (reply: string | null) => Promise<void>;
}

export default function QuestionPanel({ question, onEdit, onAnswer }: Props) {
  const locale = useReviewStore((state) => state.locale);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [error, setError] = useState('');
  const t = messages[locale];
  const answer = async (reply: string | null) => {
    setReplying(true);
    setError('');
    try {
      await onAnswer(reply);
    } catch (err) {
      setError(String(err));
    } finally {
      setReplying(false);
    }
  };
  return (
    <div
      className="review-communication question-panel"
      role="group"
      aria-label={t.question}
      onFocus={() => onEdit(question.id)}
    >
      <strong>{t.question}</strong>
      <p>{question.text}</p>
      <textarea
        value={replyText}
        disabled={replying}
        onChange={(event) => setReplyText(event.target.value)}
        placeholder={t.replyPlaceholder}
        rows={2}
      />
      {error && <p role="alert">{error}</p>}
      <div className="question-actions">
        <button onClick={() => answer(replyText.trim())} disabled={replying || !replyText.trim()}>
          {t.reply}
        </button>
        <button className="question-chat-button" onClick={() => answer(null)} disabled={replying}>
          {t.chat}
        </button>
      </div>
    </div>
  );
}
