export const UPLANDS_STUDY_SEED = 902479;

export function uplandsStudyParameters(parameters: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(parameters);
  for (const [key, value] of [
    ['seed', String(UPLANDS_STUDY_SEED)],
    ['mainRoad', '1'],
    ['clouds', '1'],
    ['cloudReflections', '1'],
    ['cliffMaterial', '1'],
  ]) {
    if (parameters.getAll(key).length > 1) throw new Error(`Duplicate ${key}.`);
    if (!next.has(key)) next.set(key, value);
  }
  if (!['0', '1'].includes(next.get('cliffMaterial')!)) throw new Error('Cliff material must be 0 or 1.');
  return next;
}
