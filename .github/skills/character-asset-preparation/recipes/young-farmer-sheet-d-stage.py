#!/usr/bin/env python3
"""Reproduce the Sheet D staging fixture from the repo root (Pillow 12.3.0).

scratch=path/to/your/scratch-directory
recipes=.github/skills/character-asset-preparation/recipes
python3 "$recipes/young-farmer-sheet-d-stage.py" "$scratch/young-farmer-sheet-d-stage.png"
python3 browser/scripts/prepare-character-poses.py "$scratch/young-farmer-sheet-d-stage.png" \
  --recipe "$recipes/young-farmer-sheet-d.json" \
  --verify-manifest browser/src/character-registration/assets/young-farmer.json
"""

import argparse
import hashlib
import io
from pathlib import Path

from PIL import Image


ORIGINAL = Path("docs/artwork/character-production/young-farmer-woodland-chopping-and-gathering-sheet-d.png")
ORIGINAL_SHA256 = "77423068849fa341e4eaed45f588fe07be909d416ee986f5043efd7615c87693"

# Half-open X bands and split Y in the original right column. Both pixels
# beside every horizontal and vertical seam segment have alpha 0.
BANDS = ((996, 1120, 550), (1120, 1222, 509), (1222, 1250, 527), (1250, 1536, 532))
SHIFT_Y = 64


def require(condition, message):
    if not condition:
        raise ValueError(message)


def stage(output):
    payload = ORIGINAL.read_bytes()
    require(hashlib.sha256(payload).hexdigest() == ORIGINAL_SHA256, "wrong Sheet D original")
    with Image.open(io.BytesIO(payload)) as source:
        require(source.format == "PNG" and source.mode == "RGBA" and source.size == (1536, 1024),
                "expected the 1536 × 1024 RGBA original")
        alpha = source.getchannel("A")
        patches = [((0, 0, 996, 1024), 0)]
        for left, right, split in BANDS:
            require(alpha.crop((left, split - 1, right, split + 1)).getbbox() is None,
                    f"horizontal seam at y={split} is not transparent")
            patches.extend((((left, 0, right, split), 0), ((left, split, right, 1024), SHIFT_Y)))
        for (_, _, a), (x, _, b) in zip(BANDS, BANDS[1:]):
            require(alpha.crop((x - 1, min(a, b) - 1, x + 1, max(a, b) + 1)).getbbox() is None,
                    f"vertical seam at x={x} is not transparent")

        fixture = Image.new("RGBA", (1536, 1100))
        covered = Image.new("L", fixture.size)
        for box, dy in patches:
            left, top, right, bottom = box
            destination = (left, top + dy, right, bottom + dy)
            require(covered.crop(destination).getbbox() is None, "overlapping stage destinations")
            covered.paste(255, destination)
            fixture.paste(source.crop(box), destination)

        buf = io.BytesIO()
        fixture.save(buf, format="PNG", compress_level=0)
        staged_bytes = buf.getvalue()
        with Image.open(io.BytesIO(staged_bytes)) as decoded:
            restored = Image.new("RGBA", source.size)
            for box, dy in patches:
                left, top, right, bottom = box
                restored.paste(decoded.crop((left, top + dy, right, bottom + dy)), box)
            require(restored.tobytes() == source.tobytes(), "decoded source RGBA round-trip differs")
            require(decoded.tobytes() == fixture.tobytes(), "decoded fixture RGBA differs")
    with output.open("xb") as file:
        file.write(staged_bytes)
    print(f"{hashlib.sha256(staged_bytes).hexdigest()}  {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Translate Sheet D strip pixels across a pinned transparent seam.")
    parser.add_argument("output", type=Path, help="new PNG in scratch space (never overwritten)")
    stage(parser.parse_args().output)
