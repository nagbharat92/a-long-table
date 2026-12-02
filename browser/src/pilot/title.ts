export function studyTitle(route: string, fallback?: string): string {
  if (route === 'character-lab') return 'Character Lab - Pixel Frog';
  if (route === 'gameplay-tiles') return 'Gameplay: Island Tiles';
  return (route === 'home' ? 'a long table' : route === 'ui' ? 'UI Explorer' : route === 'bush-patch' ? 'Bush patch study' : fallback)
    ?? route.replace(/[-_]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}
