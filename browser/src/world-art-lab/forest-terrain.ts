import { grassTop } from '../components/world-tile-surface';
import forest01 from './forest-terrain/forest-01.png?url';
import forest02 from './forest-terrain/forest-02.png?url';
import forest03 from './forest-terrain/forest-03.png?url';
import forest04 from './forest-terrain/forest-04.png?url';
import forest05 from './forest-terrain/forest-05.png?url';
import forest06 from './forest-terrain/forest-06.png?url';
import forest07 from './forest-terrain/forest-07.png?url';
import forest08 from './forest-terrain/forest-08.png?url';
import forest09 from './forest-terrain/forest-09.png?url';

export const forestTerrainTiles = [forest01, forest02, forest03, forest04, forest05, forest06, forest07, forest08, forest09]
  .map((src, index) => {
    const number = String(index + 1).padStart(2, '0');
    return { src, id: `forest-${number}`, label: `Forest ${number}`, width: 480, height: 368, surface: grassTop };
  });
