import type { Annotation, ReviewData } from './types.ts';

function withToken(path: string, token: string | null): string {
  return `${path}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
}

async function expectOk(response: Response): Promise<Response> {
  if (!response.ok) throw new Error(await response.text());
  return response;
}

// Include reading the body in the deadline. Older macOS webviews have
// AbortController but not AbortSignal.any().
async function requestJson<T>(url: string, init: RequestInit, timeout: number): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (init.signal?.aborted) abort();
  init.signal?.addEventListener('abort', abort);
  const timer = window.setTimeout(abort, timeout);
  try {
    const response = await expectOk(await fetch(url, { ...init, signal: controller.signal }));
    return await response.json();
  } finally {
    window.clearTimeout(timer);
    init.signal?.removeEventListener('abort', abort);
  }
}

export async function fetchReview(reviewId: string, token: string | null, signal: AbortSignal): Promise<ReviewData> {
  return requestJson(withToken(`/api/reviews/${encodeURIComponent(reviewId)}`, token), { signal }, 12000);
}

export async function validateReviewToken(reviewId: string, token: string): Promise<void> {
  await expectOk(
    await fetch(`/api/reviews/${encodeURIComponent(reviewId)}/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    }),
  );
}

export async function submitReview(
  reviewId: string,
  token: string | null,
  annotations: Annotation[],
): Promise<Annotation[]> {
  const result = await requestJson<{ status: string; annotations?: Annotation[] }>(
    withToken(`/api/reviews/${encodeURIComponent(reviewId)}/submit`, token),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ annotations, generation: { variants_enabled: false, count: 1, guides: [] } }),
    },
    20000,
  );
  if (result.status !== 'submitted' || !Array.isArray(result.annotations)) throw new Error('Review not submitted');
  return result.annotations;
}

export async function cancelReview(reviewId: string): Promise<void> {
  await expectOk(await fetch(`/api/reviews/${encodeURIComponent(reviewId)}/cancel`, { method: 'POST' }));
}

export async function closeReviewWindow(reviewId: string, token: string | null): Promise<void> {
  await expectOk(
    await fetch(withToken(`/api/reviews/${encodeURIComponent(reviewId)}/close`, token), { method: 'POST' }),
  );
}

export async function replyToQuestion(
  reviewId: string,
  messageId: string,
  token: string | null,
  text: string,
): Promise<void> {
  await expectOk(
    await fetch(
      withToken(`/api/reviews/${encodeURIComponent(reviewId)}/messages/${encodeURIComponent(messageId)}/reply`, token),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      },
    ),
  );
}

export async function handoffQuestion(reviewId: string, messageId: string, token: string | null): Promise<void> {
  await expectOk(
    await fetch(
      withToken(`/api/reviews/${encodeURIComponent(reviewId)}/messages/${encodeURIComponent(messageId)}/chat`, token),
      { method: 'POST' },
    ),
  );
}
