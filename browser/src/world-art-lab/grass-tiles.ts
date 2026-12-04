import { grassTop } from '../components/world-tile-surface';
import grass01 from './grass/grass-01.png?url';
import grass02 from './grass/grass-02.png?url';
import grass03 from './grass/grass-03.png?url';
import grass04 from './grass/grass-04.png?url';
import grass05 from './grass/grass-05.png?url';
import grass06 from './grass/grass-06.png?url';
import grass07 from './grass/grass-07.png?url';
import grass08 from './grass/grass-08.png?url';
import grass09 from './grass/grass-09.png?url';

export const grassTiles = [grass01, grass02, grass03, grass04, grass05, grass06, grass07, grass08, grass09].map((src, index) => {
  const number = String(index + 1).padStart(2, '0');
  return { src, id: `grass-${number}`, label: `Grass ${number}`, width: 480, height: 368, surface: grassTop };
});
