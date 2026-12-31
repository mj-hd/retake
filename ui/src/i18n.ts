import type { Locale } from './types.ts';

export interface Messages {
  appTitle: string;
  review: string;
  feedback: string;
  submit: string;
  draft: string;
  finishDraft: string;
  closeReview: string;
  add: string;
  placeholder: string;
  hint: string;
  empty: string;
  remove: string;
  close: string;
  status: Record<'loading' | 'updating' | 'ready' | 'submitting' | 'submitted', string>;
  keyboard: string;
  selection: string;
  pin: string;
  history: string;
  normal: string;
  compare: string;
  slider: string;
  difference: string;
  closeWindow: string;
  delivered: string;
  awaitingAI: string;
  thinking: string;
  finished: string;
  completionTitle: string;
  closesIn: (seconds: number) => string;
  viewFeedback: string;
  completedComments: (count: number) => string;
  completedScreens: (count: number) => string;
  completedRevisions: (count: number) => string;
  recovery: string;
  quietReview: string;
  copyComments: string;
  copyResume: string;
  copied: string;
  manualCopy: string;
  resume: (id: string) => string;
  updating: string;
  latest: string;
  before: string;
  after: string;
  question: string;
  reply: string;
  replyPlaceholder: string;
  screens: string;
  diffControls: string;
  chat: string;
  missingReviewId: string;
  zoomOut: string;
  zoomIn: string;
  actualSize: string;
  fit: string;
  hideSidebar: string;
  showSidebar: string;
  changeLanguage: string;
  switchToLightTheme: string;
  switchToDarkTheme: string;
  codeDiff: string;
  codeDiffError: string;
  codeDiffLoading: string;
  noCodeChanges: string;
  codeSceneError: string;
  codeSceneLoading: string;
  moreRemoved: (count: number) => string;
  moreAdded: (count: number) => string;
  pinLabel: (number: number, comment: string) => string;
  removeLabel: (number: number) => string;
}

export const localeNames: Record<Locale, string> = { en: 'English', ja: '日本語' };

export const messages: Record<Locale, Messages> = {
  ja: {
    appTitle: 'retakeレビュー',
    review: 'レビュー',
    feedback: 'コメント',
    submit: '送信',
    draft: '下書き',
    finishDraft: '下書きをコメントに追加するか、破棄してから送信してください',
    closeReview: '閉じる',
    add: 'コメントを追加',
    placeholder: 'ここにコメントを入力…',
    hint: 'レビュー画面をクリックかドラッグで\nコメントを追加できます',
    empty: 'まだコメントはありません',
    remove: 'コメントを削除',
    pin: '位置',
    close: '閉じる',
    status: { loading: '読み込み中', updating: '更新中', ready: '編集中', submitting: '送信中', submitted: '送信済み' },
    keyboard: 'Enter で追加 · Shift + Enter で改行',
    selection: '選択中',
    history: '変更履歴',
    normal: '通常',
    compare: '左右比較',
    slider: 'スライダー',
    difference: '差分',
    closeWindow: 'ウィンドウを閉じる',
    delivered: 'AIに送信済み',
    awaitingAI: 'AIの応答を待っています…',
    thinking: 'AIが考えています…',
    finished: 'レビュー完了',
    completionTitle: 'レビューが完了しました',
    closesIn: (seconds) => `${seconds}秒後に自動で閉じます`,
    viewFeedback: 'コメントを見返す',
    completedComments: (count) => `コメント ${count}件`,
    completedScreens: (count) => `${count}画面`,
    completedRevisions: (count) => `${count}バージョン`,
    recovery: '復旧方法',
    quietReview: 'AIからの応答がないときは',
    copyComments: 'コメントをコピー',
    copyResume: '再開用メッセージをコピー',
    copied: 'コピーしました',
    manualCopy: '下のテキストを選択してコピーしてください',
    resume: (id) =>
      `Retake のレビューを再開してください。review_id: ${id} で wait_review を呼び、送信済みならコメントを確認してください。`,
    updating: '反映中',
    latest: '最新版',
    before: '選択中',
    after: '最新版',
    question: '確認したいことがあります',
    reply: '返信する',
    replyPlaceholder: 'ここに返信を入力…',
    screens: '画面一覧',
    diffControls: '差分確認',
    chat: '元のチャット欄で回答する',
    missingReviewId: 'レビューIDがありません',
    zoomOut: '縮小',
    zoomIn: '拡大',
    actualSize: '等倍に戻す',
    fit: '全体表示',
    hideSidebar: 'コメントと変更履歴を隠す',
    showSidebar: 'コメントと変更履歴を表示',
    changeLanguage: '言語を変更',
    switchToLightTheme: 'ライトテーマに切り替え',
    switchToDarkTheme: 'ダークテーマに切り替え',
    codeDiff: 'コード差分',
    codeDiffError: '差分を読み込めませんでした',
    codeDiffLoading: '差分を読み込み中…',
    noCodeChanges: 'コードに変更はありません',
    codeSceneError: 'コード表示を読み込めませんでした',
    codeSceneLoading: 'コード表示を読み込み中…',
    moreRemoved: (count) => `ほか${count}行を削除`,
    moreAdded: (count) => `ほか${count}行を追加`,
    pinLabel: (number, comment) => `コメント ${number}: ${comment}`,
    removeLabel: (number) => `コメント ${number}を削除`,
  },
  en: {
    appTitle: 'retake review',
    review: 'Review',
    feedback: 'Comments',
    submit: 'Submit',
    draft: 'Draft',
    finishDraft: 'Add or discard draft comments before submitting',
    closeReview: 'Close',
    add: 'Add comment',
    placeholder: 'Write a comment…',
    hint: 'Click or drag on the review\nto add a comment',
    empty: 'No comments yet',
    remove: 'Remove comment',
    pin: 'Pin',
    close: 'Close',
    status: {
      loading: 'Loading',
      updating: 'Updating',
      ready: 'Editing',
      submitting: 'Submitting',
      submitted: 'Submitted',
    },
    keyboard: 'Enter to add · Shift + Enter for a new line',
    selection: 'Selected',
    history: 'Change history',
    normal: 'Normal',
    compare: 'Side by side',
    slider: 'Slider',
    difference: 'Diff',
    closeWindow: 'Close window',
    delivered: 'Sent to AI',
    awaitingAI: 'Waiting for AI…',
    thinking: 'AI is thinking…',
    finished: 'Review complete',
    completionTitle: 'Review complete',
    closesIn: (seconds) => `Closes in ${seconds} second${seconds === 1 ? '' : 's'}`,
    viewFeedback: 'View comments',
    completedComments: (count) => `${count} comment${count === 1 ? '' : 's'}`,
    completedScreens: (count) => `${count} screen${count === 1 ? '' : 's'}`,
    completedRevisions: (count) => `${count} revision${count === 1 ? '' : 's'}`,
    recovery: 'Recovery options',
    quietReview: 'No response from the AI?',
    copyComments: 'Copy comments',
    copyResume: 'Copy resume message',
    copied: 'Copied',
    manualCopy: 'Select and copy the text below',
    resume: (id) =>
      `Resume the Retake review by calling wait_review with review_id: ${id}. Check any submitted feedback.`,
    updating: 'Updating…',
    latest: 'Latest',
    before: 'Selected',
    after: 'Latest',
    question: 'A question for you',
    reply: 'Send reply',
    replyPlaceholder: 'Write a reply…',
    screens: 'Screens',
    diffControls: 'Compare revisions',
    chat: 'Answer in the original chat',
    missingReviewId: 'Missing review ID',
    zoomOut: 'Zoom out',
    zoomIn: 'Zoom in',
    actualSize: 'Reset to actual size',
    fit: 'Fit',
    hideSidebar: 'Hide comments and history',
    showSidebar: 'Show comments and history',
    changeLanguage: 'Change language',
    switchToLightTheme: 'Switch to light theme',
    switchToDarkTheme: 'Switch to dark theme',
    codeDiff: 'Code diff',
    codeDiffError: 'Could not load diff',
    codeDiffLoading: 'Loading diff…',
    noCodeChanges: 'No code changes',
    codeSceneError: 'Could not load code view',
    codeSceneLoading: 'Loading code view…',
    moreRemoved: (count) => `… ${count} more removed lines`,
    moreAdded: (count) => `… ${count} more added lines`,
    pinLabel: (number, comment) => `Comment ${number}: ${comment}`,
    removeLabel: (number) => `Remove comment ${number}`,
  },
};

export function initialLocale(): Locale {
  try {
    const stored = localStorage.getItem('retake.locale');
    if (stored === 'ja' || stored === 'en') return stored;
  } catch {
    // Storage can be unavailable on custom origins such as tauri://.
  }
  return navigator.language?.toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

export function formatDateTime(value: string, locale: Locale): string {
  return new Date(value).toLocaleString(locale === 'ja' ? 'ja-JP' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCount(count: number, locale: Locale): string {
  return locale === 'ja' ? `${count}件` : String(count);
}
