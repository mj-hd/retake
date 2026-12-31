export interface CommentKeyInput {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
}

export function commentKeyAction(
  event: CommentKeyInput,
  compositionActive: boolean,
  recentlyEndedComposition: boolean,
): 'native' | 'consume' | 'submit' | 'dismiss' {
  if (event.key === 'Escape') {
    return compositionActive || event.isComposing || event.keyCode === 229 ? 'native' : 'dismiss';
  }
  // Let the IME handle Enter while it still owns the composition.
  if (event.key !== 'Enter' || event.shiftKey || compositionActive || event.isComposing) return 'native';
  // WebKit can dispatch compositionend before the confirming keydown.
  // Ignoring that Enter would let the textarea insert a line break.
  if (recentlyEndedComposition || event.keyCode === 229) return 'consume';
  return 'submit';
}
