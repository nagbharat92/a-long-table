"""Slice the new bare forest sheet on the grass template's original pixel grid."""

import argparse
from pathlib import Path

from PIL import Image


OUTPUT = Path(__file__).resolve().parents[1] / "src" / "world-art-lab" / "forest-terrain"
SIZE = (480, 368)
# Where the nine grass-template frames originate on the full sheet, in row order.
TEMPLATE_ORIGINS = (
    (21, 4), (524, 4), (1027, 4),
    (22, 334), (523, 334), (1028, 334),
    (26, 660), (523, 659), (1029, 659),
)
ROW_GUTTERS = (0, 354, 680, 1024)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sheet", nargs="?", type=Path,
                        default=Path.home() / "Downloads" / "A Long Table" / "Art Lab" / "Tiles" / "Forest.png")
    parser.add_argument("--check", action="store_true", help="Compare existing crops against the sheet.")
    args = parser.parse_args()
    try:
        with Image.open(args.sheet) as sheet:
            if (sheet.format, sheet.mode, sheet.size) != ("PNG", "RGBA", (1536, 1024)):
                raise ValueError("Expected the template-sized 1536 x 1024 RGBA PNG.")
            if not args.check:
                OUTPUT.mkdir(parents=True, exist_ok=True)
            for index, (x, y) in enumerate(TEMPLATE_ORIGINS):
                row = index // 3
                top = max(y, ROW_GUTTERS[row])
                bottom = min(y + SIZE[1], ROW_GUTTERS[row + 1])
                crop = sheet.crop((x, top, x + SIZE[0], bottom))
                tile = Image.new("RGBA", SIZE)
                tile.paste(crop, (0, top - y))
                output = OUTPUT / f"forest-{index + 1:02}.png"
                if args.check:
                    with Image.open(output) as actual:
                        if (actual.format, actual.mode, actual.size, actual.tobytes()) != (
                            "PNG", tile.mode, tile.size, tile.tobytes()
                        ):
                            raise ValueError(f"{output.name} differs from its unmodified source crop.")
                else:
                    tile.save(output, optimize=True)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Forest terrain: {error}\n")
    print(f"{'Verified' if args.check else 'Extracted'} nine forest terrain tiles.")


if __name__ == "__main__":
    main()
