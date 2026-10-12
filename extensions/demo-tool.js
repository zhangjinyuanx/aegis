export const DEMO_URL = 'http://127.0.0.1:8788/';

// The target is deliberately fixed; no model-provided URL or shell command is accepted.
export async function inspectDemoService(signal, { fetchImpl = fetch, timeoutMs = 5000, maxBytes = 8192 } = {}) {
  return inspectHttpService(DEMO_URL, signal, { fetchImpl, timeoutMs, maxBytes });
}

// URL is supplied by the controller, never by model tool arguments.
export async function inspectHttpService(url, signal, { fetchImpl = fetch, timeoutMs = 5000, maxBytes = 8192 } = {}) {
  const started = Date.now();
  const combined = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
  try {
    const response = await fetchImpl(url, { signal: combined, redirect: 'manual' });
    const reader = response.body?.getReader();
    const chunks = [];
    let size = 0;
    let truncated = false;
    if (reader) {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          const remaining = maxBytes - size;
          chunks.push(value.subarray(0, remaining));
          size += Math.min(value.length, remaining);
          if (value.length > remaining || size === maxBytes) {
            truncated = true;
            await reader.cancel();
            break;
          }
        }
      } finally {
        reader.releaseLock();
      }
    }
    return {
      ok: response.ok, url, status: response.status,
      headers: Object.fromEntries(response.headers),
      contentType: response.headers.get('content-type'),
      body: Buffer.concat(chunks).toString('utf8'), truncated,
      elapsedMs: Date.now() - started,
      ...(!response.ok ? { error: `HTTP ${response.status}` } : {}),
    };
  } catch (error) {
    return { ok: false, url, error: combined.aborted ? 'Request cancelled or timed out' : error.message, elapsedMs: Date.now() - started };
  }
}
