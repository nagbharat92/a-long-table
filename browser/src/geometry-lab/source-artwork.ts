const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_PIXELS = 16 * 1024 * 1024;

const referenceKeyword = new TextEncoder().encode('ALT-Terrain-Reference\0');

export async function decodeArtwork(file: Blob, readReference = true): Promise<{ image: ImageData; reference?: unknown; referenceError?: string }> {
  if (file.size < 33 || file.size > MAX_BYTES) throw new RangeError('Choose a PNG under 32 MB.');
  const bytes = await file.arrayBuffer();
  const header = new DataView(bytes);
  if (!PNG_SIGNATURE.every((byte, i) => header.getUint8(i) === byte) ||
      header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452) {
    throw new Error('Choose a valid PNG image.');
  }
  const width = header.getUint32(16), height = header.getUint32(20);
  if (!width || !height || width > 8192 || height > 8192 || width * height > MAX_PIXELS) {
    throw new RangeError('Use a PNG no larger than 8,192 pixels on either side or 16 megapixels.');
  }
  let reference: unknown;
  let referenceError: string | undefined;
  for (let offset = 8; offset + 12 <= bytes.byteLength;) {
    const length = header.getUint32(offset);
    if (length > bytes.byteLength - offset - 12) throw new Error('The PNG contains a truncated chunk.');
    const type = header.getUint32(offset + 4);
    if (type === 0x49454e44) break; // IEND
    if (readReference && type === 0x74455874 && length >= referenceKeyword.length) { // tEXt
      const start = offset + 8;
      if (referenceKeyword.every((byte, i) => header.getUint8(start + i) === byte)) {
        if (reference !== undefined || length > 64 * 1024) referenceError = 'The PNG has invalid reference metadata.';
        else {
          try {
            reference = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, start + referenceKeyword.length, length - referenceKeyword.length)));
          } catch {
            referenceError = 'The PNG has invalid reference metadata.';
          }
        }
      }
    }
    offset += length + 12;
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width !== width || bitmap.height !== height) throw new Error('The PNG dimensions do not match its header.');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D is unavailable.');
    context.drawImage(bitmap, 0, 0);
    return { image: context.getImageData(0, 0, width, height), reference, referenceError };
  } finally { bitmap.close(); }
}
