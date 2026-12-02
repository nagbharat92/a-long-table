export const scopes = [
  { files: ['src/pilot/study.ts', 'src/pilot/study.css', 'src/pilot/retained-study.ts', 'src/pilot/study-navigation.ts', 'src/pilot/viewport-camera.ts', 'src/pilot/viewport-camera.css'], routes: ['/base', '/uplands', '/uplands-material', '/island', '/navigation', '/ui'] },
  { files: ['src/pilot/view-hud.ts', 'src/pilot/view-hud.css', 'src/pilot/study-side-panel.css', 'src/pilot/pixel-frame.css', 'src/pilot/pixel-frame.svg'], routes: ['/base', '/uplands', '/ui', '/uplands-material', '/island', '/navigation'] },
  { files: ['src/shape-study/**'], routes: ['/base', '/uplands', '/ui'] },
  { files: ['src/water-plane/**', 'src/texture-study/**'], routes: ['/base'] },
  { files: ['src/uplands-study/**'], routes: ['/uplands-material', '/island', '/navigation'] },
  { files: ['src/bush-patch/**'], routes: ['/bush-patch'] },
  { files: ['src/pilot/character.ts', 'src/pilot/character.css', 'src/pilot/character-family.ts', 'src/pilot/character-family.css', 'src/character-family/**'], routes: ['/character'] },
  { files: ['src/pilot/trees.ts', 'src/pilot/trees.css', 'src/tree-source/**', 'src/pilot/foliage-family.ts', 'src/pilot/foliage-family.css', 'src/foliage-family/**', 'public/foliage-family/**'], routes: ['/foliage', '/trees', '/foraging'] },
  { files: ['src/pilot/world-family.ts', 'src/pilot/world-family.css', 'src/world-family/**', 'public/world-family/**'], routes: ['/island', '/navigation', '/base', '/uplands', '/uplands-material', '/ui'] },
  { files: ['src/pilot/home.ts'], routes: ['/', '/ui'] },
  { files: ['src/pilot/play.ts'], routes: ['/play'] },
];
