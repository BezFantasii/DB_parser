/** Bound each API attempt so a stalled endpoint cannot consume the render fallback. */
export async function sessionRequest(
  address: string,
  signal: AbortSignal,
  redirect: RequestRedirect = 'follow',
  timeoutMs = 5000,
): Promise<string> {
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    signal.throwIfAborted();
    const response = await fetch(address, {
      credentials: 'include',
      signal: request.signal,
      redirect,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const expected = new URL(address);
    if (new URL(response.url).origin !== expected.origin)
      throw new Error('Площадка изменила домен ответа');
    const text = await response.text();
    if (text.length > 8_000_000) throw new Error('Ответ площадки слишком большой');
    return text;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
