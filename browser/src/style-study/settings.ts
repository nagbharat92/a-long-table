export const STYLE_STUDY_SEED = 902479;
export const STYLE_REFERENCE_URL = 'https://x.com/asobodesign/status/2121932055265378709';

export function styleStudyParameters(parameters: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(parameters);
  for (const [key, value] of [
    ['seed', String(STYLE_STUDY_SEED)],
    ['mainRoad', '1'],
    ['clouds', '1'],
    ['cloudReflections', '1'],
    ['foliage', '1'],
  ]) {
    if (parameters.getAll(key).length > 1) throw new Error(`Duplicate ${key}.`);
    if (!next.has(key)) next.set(key, value);
  }
  return next;
}
