export function parseReview(text) {
  const json = text.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
  const value = JSON.parse(json);
  if (!['ACCEPT','REJECT','REVISE'].includes(value.verdict) || typeof value.reason !== 'string' || !value.reason.trim() || !Array.isArray(value.evidenceIds) || value.evidenceIds.some(id=>typeof id!=='string')) throw new Error('Invalid structured verifier result');
  return value;
}
