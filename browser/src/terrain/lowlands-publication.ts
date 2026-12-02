import { allCoastFields, readCoastSettings, type CoastSettings } from '../shape-study/coast-settings';
import { lowlands } from './lowlands';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const prefix = 'a-long-table:terrain:lowlands:';
// A new shipped default supersedes the active local preset without removing saved pins.
const latestKey = `${prefix}latest:${lowlands.latest}`;
const publishedId = /^published-[a-f0-9-]{36}$/;

function validateSettings(input: unknown, defaults: Readonly<CoastSettings>): CoastSettings {
  if (!input || typeof input !== 'object') throw new Error('Invalid published Lowlands settings.');
  const entries = Object.entries(input);
  const values = new Map<string, unknown>(entries);
  const params = new URLSearchParams();
  for (const { key, param } of allCoastFields) {
    const value = values.get(key);
    if (typeof value !== 'number') throw new Error(`Invalid published Lowlands setting: ${key}.`);
    params.set(param, String(value));
  }
  const settings = readCoastSettings(params, defaults);
  for (const { key } of allCoastFields) {
    if (settings[key] !== values.get(key)) throw new Error(`Invalid published Lowlands setting: ${key}.`);
  }
  return settings;
}

export function resolvePublishedLowlands(store: Store, pin?: string) {
  const id = pin ?? store.getItem(latestKey) ?? lowlands.latest;
  if (!publishedId.test(id)) {
    const revision = lowlands.resolve(id);
    return { ...revision, source: revision.id, windingChannel: true };
  }
  const raw = store.getItem(prefix + id);
  if (!raw) throw new Error('This saved Lowlands revision is not available in this browser preview.');
  const saved: unknown = JSON.parse(raw);
  if (!saved || typeof saved !== 'object' || !('source' in saved) || typeof saved.source !== 'string'
      || !('settings' in saved) || !('windingChannel' in saved)
      || typeof saved.windingChannel !== 'boolean') throw new Error('Invalid saved Lowlands revision.');
  const revision = lowlands.resolve(saved.source);
  return {
    ...revision, id, source: revision.id, windingChannel: saved.windingChannel,
    defaults: Object.freeze(validateSettings(saved.settings, revision.defaults)),
  };
}

export function publishLowlands(store: Store, source: string, settings: Readonly<CoastSettings>, windingChannel: boolean) {
  const revision = lowlands.resolve(source);
  const validated = validateSettings(settings, revision.defaults);
  const id = `published-${crypto.randomUUID()}`;
  store.setItem(prefix + id, JSON.stringify({ source, settings: validated, windingChannel }));
  store.setItem(latestKey, id);
  return id;
}
