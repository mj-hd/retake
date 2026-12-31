import type { Annotation, ReviewData, ReviewMessage, Selection } from './types.ts';

// Export only review text and locations, never asset URLs or session tokens.
export function recoveryMarkdown(
  review: ReviewData,
  annotations: Annotation[],
  drafts: Record<string, { selection: Selection; comment: string }>,
  draftLabel: string,
) {
  const snapshots = review.revisions?.flatMap((revision) => revision.snapshots) ?? review.snapshots;
  const comments: Annotation[] = [...annotations];
  for (const [snapshot_id, draft] of Object.entries(drafts)) {
    if (draft.comment.trim()) comments.push({ ...draft, snapshot_id, comment: `[${draftLabel}] ${draft.comment}` });
  }
  return comments
    .map(({ snapshot_id, selection, comment, reference }, index) => {
      const label = snapshots.find((snapshot) => snapshot.id === snapshot_id)?.label ?? snapshot_id;
      const { x, y, width, height } = selection;
      const box = selection.kind === 'rect' ? ` · ${Math.round(width ?? 0)}×${Math.round(height ?? 0)}` : '';
      const location = reference ?? `${label} (${Math.round(x)}, ${Math.round(y)}${box})`;
      return `### ${index + 1}. ${location}\n\n${comment}`;
    })
    .join('\n\n');
}

export function findOpenQuestion(messages: ReviewMessage[] | undefined, editingId?: string): ReviewMessage | undefined {
  if (!messages) return undefined;
  let latest: ReviewMessage | undefined;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.kind !== 'question' || message.reply || message.handed_off_at) continue;
    if (!editingId || message.id === editingId) return message;
    latest ??= message;
  }
  return latest;
}

export function findCurrentProgress(
  messages: ReviewMessage[] | undefined,
  revisionCreatedAt: string | undefined,
): ReviewMessage | undefined {
  // A question supersedes earlier progress, even once it is answered.
  const progress = messages?.[messages.length - 1];
  if (progress?.kind !== 'progress') return undefined;
  return new Date(progress.created_at).getTime() >= new Date(revisionCreatedAt ?? 0).getTime() ? progress : undefined;
}
