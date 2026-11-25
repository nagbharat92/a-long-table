import { DEFAULT_SETTLEMENT_SETTINGS, type SettlementSettings } from './island-settlements';

export const SETTLEMENT_FIELDS = [
  ['mainRadius', 'settlementMain', 'Main village radius', 18, 64, 'world units'],
  ['hamletRadius', 'settlementHamlet', 'Smaller settlement radius', 12, 48, 'world units'],
  ['gap', 'settlementGap', 'Space between settlements', 8, 64, 'world units'],
  ['countrysidePercent', 'settlementCountryside', 'Countryside reserve (%)', 0, 90, 'percent'],
] as const;

export function settlementSettingsFromParameters(parameters: URLSearchParams): {
  enabled: boolean; showOpportunities: boolean; settings: SettlementSettings;
} {
  const flag = parameters.get('settlements');
  if (parameters.getAll('settlements').length > 1 || flag !== null && flag !== '0' && flag !== '1') {
    throw new Error('Settlement placement must be 0 or 1.');
  }
  const candidates = parameters.get('settlementCandidates');
  if (parameters.getAll('settlementCandidates').length > 1 || candidates !== null && candidates !== '0' && candidates !== '1') {
    throw new Error('Settlement opportunities must be 0 or 1.');
  }
  const settings = { ...DEFAULT_SETTLEMENT_SETTINGS };
  for (const [key, parameter, label, min, max, unit] of SETTLEMENT_FIELDS) {
    const value = parameters.get(parameter);
    if (parameters.getAll(parameter).length > 1 || value !== null
      && (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)) {
      throw new RangeError(`${label} must be a whole number from ${min} to ${max} ${unit}.`);
    }
    if (value !== null) settings[key] = Number(value);
  }
  settings.minFarmlandArea = Math.ceil(Math.PI * settings.hamletRadius ** 2 * 2);
  return { enabled: flag === '1', showOpportunities: candidates === '1', settings };
}

export function settlementParameters(settings: SettlementSettings, enabled: boolean, showOpportunities = false): URLSearchParams {
  const parameters = new URLSearchParams();
  if (enabled) parameters.set('settlements', '1');
  if (showOpportunities) parameters.set('settlementCandidates', '1');
  for (const [key, parameter] of SETTLEMENT_FIELDS) {
    if (enabled || settings[key] !== DEFAULT_SETTLEMENT_SETTINGS[key]) parameters.set(parameter, String(settings[key]));
  }
  return parameters;
}
