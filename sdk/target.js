// The operator chooses the target before creating a model session.
export function normalizeTarget(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Target must use HTTP or HTTPS');
  if (url.username || url.password || url.hash) throw new Error('Target must not contain credentials or a fragment');
  return url.href;
}
