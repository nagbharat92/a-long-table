export type TerrainRevision<Settings, Terrain> = Readonly<{
  defaults: Readonly<Settings>;
  generate: (seed: number) => Terrain;
}>;

export function defineTerrainComponent<Settings, Terrain>(
  name: string,
  latest: string,
  revisions: Readonly<Record<string, TerrainRevision<Settings, Terrain>>>,
) {
  function resolve(pin?: string) {
    const revision = pin ?? latest;
    if (!Object.hasOwn(revisions, revision)) {
      throw new Error(`Unknown ${name} terrain revision: ${revision}.`);
    }
    return { id: revision, ...revisions[revision] };
  }
  resolve();
  return { latest, resolve };
}
