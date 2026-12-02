export const reefLevel = 9; // Shelf levels occupy 1–8.
export const minSeabedArea = 12;

// Each field texel represents one square world unit. Green marks the shoreline lip.
export function cleanSeabed(raw: Uint8Array, width: number, height: number, gap: number): Uint8Array {
  const field = new Uint8Array(width * height);
  for (let i = 0; i < field.length; i++) field[i] = raw[i * 4];
  const shelf = (level: number) => level > 0 && level < reefLevel;
  const reef = (level: number) => level === reefLevel;
  const seen = new Uint8Array(field.length);
  const component = new Int32Array(field.length);

  function removeSmall(matches: (level: number) => boolean, preserveLip: boolean) {
    let tail = 0;
    function visit(i: number) {
      if (seen[i] || !matches(field[i])) return;
      seen[i] = 1;
      component[tail++] = i;
    }

    // The interpolator does not join shapes at diagonal-only contacts.
    for (let root = 0; root < field.length; root++) {
      tail = 0;
      visit(root);
      let touchesLip = false;
      for (let head = 0; head < tail; head++) {
        const i = component[head], x = i % width;
        if (preserveLip && raw[i * 4 + 1] !== 0) touchesLip = true;
        if (x > 0) visit(i - 1);
        if (x + 1 < width) visit(i + 1);
        if (i >= width) visit(i - width);
        if (i + width < field.length) visit(i + width);
      }
      if (!touchesLip && tail < minSeabedArea) {
        for (let i = 0; i < tail; i++) field[component[i]] = 0;
      }
    }
  }

  removeSmall(shelf, true);
  // Both interpolated edges can extend half a texel diagonally past their sample centers.
  const radius = gap + Math.SQRT2;
  const reach = Math.floor(radius);
  const spans = Array.from({ length: reach + 1 }, (_, dy) => Math.floor(Math.sqrt(radius ** 2 - dy ** 2)));
  for (let i = 0; i < field.length; i++) {
    if (!reef(field[i])) continue;
    const x = i % width, y = Math.floor(i / width);
    checkGap: for (let row = Math.max(0, y - reach); row <= Math.min(height - 1, y + reach); row++) {
      const span = spans[Math.abs(row - y)], start = row * width;
      for (let col = Math.max(0, x - span); col <= Math.min(width - 1, x + span); col++) {
        if (!shelf(field[start + col])) continue;
        field[i] = 0;
        break checkGap;
      }
    }
  }
  removeSmall(reef, false);
  return field;
}
