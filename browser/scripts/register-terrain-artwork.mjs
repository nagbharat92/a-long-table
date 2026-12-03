import { execFileSync } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const script = 'register-terrain-artwork';
const usage = `Usage (from browser/):
  node scripts/${script}.mjs <source.png> (--reference <reference.json> | --extrusion <number>)
    [--estimates <landmarks.json>] [--refine] [--output <report.json>]

  --reference  Read alt-terrain-reference/v1 JSON or a full registration report.
  --extrusion  Generate the canonical square reference at this depth in world units (e.g. 0.25).
  --estimates  Read alt-terrain-landmarks/v1 JSON or a full report with valid landmarks.
               Without estimates, use the built-in deterministic detector.
  --refine     Refine the external estimates; requires --estimates.
  --output     Create a new JSON report file instead of writing to stdout.
               Existing files are never overwritten.
  -h, --help   Show this help.

Requires Node 22.12+, the browser dependencies, and python3 with Pillow.
Accepts a single-frame PNG up to 32 MiB, 8,192 px per axis and 16,777,216 pixels.
Registration currently requires a square reference with visible sides.
Use --reference for a JSON sidecar; embedded PNG reference metadata is not read.

An estimates file has schema, coordinateSystem ("source-image-pixels-x-right-y-down"),
image ({width,height} matching the PNG) and landmarks (an object mapping
top-back, top-right, top-front, top-left, base-right, base-front, and base-left
to {x,y} points).

The alt-terrain-registration/v1 report includes validation and review warnings.
A valid mapping may still require review. Invalid or unsupported registrations
exit nonzero, but any report produced by the engine is still written.
The source PNG is never altered.`;

const maxBytes = 32 * 1024 * 1024;
const maxPixels = 16 * 1024 * 1024;
const maxAxis = 8192;

async function decodePng(path) {
  const file = await stat(path);
  if (!file.isFile() || file.size < 33 || file.size > maxBytes) {
    throw new Error('Source must be a PNG file of at most 32 MiB.');
  }
  // Pillow handles image I/O only. The shared engine receives unmodified RGBA bytes.
  const decode = `
import struct
import sys
try:
    from PIL import Image
except ImportError:
    sys.exit("python3 needs Pillow to decode PNG files.")
try:
    with open(sys.argv[1], "rb") as source:
        with Image.open(source, formats=("PNG",)) as png:
            width, height = png.size
            if not (0 < width <= ${maxAxis} and 0 < height <= ${maxAxis} and width * height <= ${maxPixels}):
                raise ValueError("PNG exceeds the axis or pixel area limit.")
            if png.n_frames != 1:
                raise ValueError("Expected a single-frame PNG.")
            png.verify()
        source.seek(0)
        with Image.open(source, formats=("PNG",)) as png:
            rgba = png.convert("RGBA").tobytes()
except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
    sys.exit(str(error))
sys.stdout.buffer.write(struct.pack(">II", width, height))
sys.stdout.buffer.write(rgba)
`;
  let bytes;
  try {
    bytes = execFileSync('python3', ['-c', decode, path], {
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 8 + 4 * maxPixels,
    });
  } catch (error) {
    const detail = error.code === 'ENOENT' ? 'python3 is not available.' : error.stderr?.toString().trim() || error.message;
    throw new Error(`Could not decode PNG ${JSON.stringify(path)}: ${detail}`);
  }
  if (bytes.length < 8) throw new Error('PNG decoder returned no image.');
  const width = bytes.readUInt32BE(0);
  const height = bytes.readUInt32BE(4);
  if (bytes.length !== 8 + 4 * width * height) throw new Error('PNG decoder returned incomplete RGBA data.');
  return { width, height, rgba: new Uint8ClampedArray(bytes.buffer, bytes.byteOffset + 8, bytes.length - 8) };
}

async function readJson(path, label) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read ${label} JSON ${JSON.stringify(path)}: ${error.message}`);
  }
}

async function loadEngine() {
  const { build } = await import('vite');
  // Bundle extensionless TypeScript imports in memory, without the app config or a server.
  const root = fileURLToPath(new URL('../', import.meta.url));
  const result = await build({
    root, configFile: false, publicDir: false, logLevel: 'silent',
    build: {
      lib: { entry: resolve(root, 'src/geometry-lab/artwork-registration.ts'), formats: ['es'] },
      write: false,
      minify: false,
      reportCompressedSize: false,
    },
  });
  const [chunk, ...rest] = (Array.isArray(result) ? result[0] : result).output;
  if (rest.length || chunk?.type !== 'chunk') throw new Error('Expected one self-contained registration module.');
  return import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      reference: { type: 'string' },
      extrusion: { type: 'string' },
      estimates: { type: 'string' },
      refine: { type: 'boolean' },
      output: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (positionals.length !== 1) throw new Error('Pass exactly one source PNG. See --help.');
  if ((values.reference === undefined) === (values.extrusion === undefined)) {
    throw new Error('Pass exactly one of --reference or --extrusion. See --help.');
  }
  if (values.refine && values.estimates === undefined) throw new Error('--refine requires --estimates.');
  const depth = Number(values.extrusion);
  if (values.extrusion !== undefined && (!values.extrusion.trim() || !Number.isFinite(depth))) {
    throw new Error('--extrusion must be a finite number.');
  }

  const { parseReferenceGeometry, makeReferenceGeometry, processArtwork } = await loadEngine();
  const reference = values.reference === undefined
    ? makeReferenceGeometry('square', depth)
    : parseReferenceGeometry(await readJson(values.reference, 'reference'));
  const estimates = values.estimates === undefined ? undefined : await readJson(values.estimates, 'landmark estimates');
  const image = await decodePng(positionals[0]);
  const { metadata } = processArtwork(image, reference, { estimates, refine: values.refine ?? false });
  const report = `${JSON.stringify(metadata, null, 2)}\n`;
  if (values.output === undefined) {
    process.stdout.write(report);
  } else {
    try {
      await writeFile(values.output, report, { flag: 'wx' });
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error(`Refusing to overwrite ${JSON.stringify(values.output)}.`);
      throw error;
    }
  }
  if (metadata.validation.valid !== true) {
    throw new Error('Registration did not produce a usable mapping; see the JSON report.');
  }
}

try {
  await main();
} catch (error) {
  console.error(`${script}: ${error.message}`);
  process.exitCode = 1;
}
