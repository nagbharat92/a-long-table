#!/usr/bin/env python3
"""Extract reviewed, lossless pose crops from a transparent PNG sheet."""

import argparse
import hashlib
import io
import json
import math
import re
import sys
from pathlib import Path

from PIL import Image, ImageChops


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_json(path):
    with path.open(encoding="utf-8") as file:
        return json.load(file)


def json_bytes(value):
    return (json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")


def slug(value, label):
    require(isinstance(value, str) and re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value),
            f"{label} must be a lowercase, hyphenated ID")
    return value


def number(value):
    return type(value) is int or (type(value) is float and math.isfinite(value))


def note(value, label):
    require(isinstance(value, str) and value.strip(), f"{label} needs reviewed text")


def rect(value, size, label):
    require(isinstance(value, list) and len(value) == 4 and all(type(n) is int for n in value),
            f"{label} must be four integer edges [left, top, right, bottom]")
    left, top, right, bottom = value
    require(0 <= left < right <= size[0] and 0 <= top < bottom <= size[1],
            f"{label} {value} is outside {size} or empty")
    return tuple(value)


def check_point(point, label, size=None):
    x, y = point["x"], point["y"]
    require(number(x) and number(y), f"{label} needs finite x and y values")
    if size is not None:
        require(0 <= x <= size[0] and 0 <= y <= size[1], f"{label} is outside the crop")


def check_registration(pose, size):
    registration = pose["registration"]
    for key in ("root", "leftFoot", "rightFoot", "head"):
        check_point(registration[key], key, size)
    for key in ("leftFoot", "rightFoot"):
        foot = registration[key]
        require("active" not in foot or type(foot["active"]) is bool, f"{key}.active must be boolean")
    head = registration["head"]
    width, height = head["width"], head["height"]
    require(number(width) and number(height) and 0 < width <= size[0] - head["x"]
            and 0 < height <= size[1] - head["y"], "head bounds are empty or outside the crop")
    scale = pose["scaleCorrection"]
    require(number(scale) and scale > 0, "scaleCorrection must be positive and finite")
    check_point(pose["offset"], "offset")
    require("candidate" not in pose or type(pose["candidate"]) is bool, "candidate must be boolean")


def open_png(payload):
    with Image.open(io.BytesIO(payload)) as image:
        require(image.format == "PNG" and image.n_frames == 1 and payload[24] <= 8,
                "expected a single-frame PNG with at most 8 bits per channel")
        return image.convert("RGBA")


def report_alpha(histogram, minimum):
    return {
        "nonzeroPixels": sum(histogram[1:]),
        "atOrAboveValidationMinimum": sum(histogram[minimum:]),
        "maxAlpha": max((index for index, count in enumerate(histogram) if count), default=0),
    }


def prepare(sheet_path, recipe, report):
    require(type(recipe["version"]) is int and recipe["version"] == 1, "unsupported recipe version")
    character = slug(recipe["characterId"], "characterId")
    sheet = recipe["sheet"]
    payload = sheet_path.read_bytes()
    digest = hashlib.sha256(payload).hexdigest()
    report["sheetSha256"] = digest
    if "sha256" in sheet:
        require(sheet["sha256"] == digest, f"source SHA-256 differs from recipe: {digest}")
    rgba = open_png(payload)
    alpha = rgba.getchannel("A")
    size = rgba.size
    report["sheetSize"] = list(size)
    require(sheet["size"] == list(size), f"expected sheet size {sheet['size']}; decoded {size}")
    minimum = sheet.get("validationAlphaMin", 1)
    require(type(minimum) is int and 1 <= minimum <= 8, "validationAlphaMin must be an integer 1–8")
    if minimum > 1:
        note(sheet.get("faintAlphaReview"), "faintAlphaReview")
    report["validationAlphaMin"] = minimum
    covered = Image.new("L", size)
    batch = []
    seen = set()
    poses = recipe["poses"]
    require(isinstance(poses, list) and poses, "recipe needs at least one pose")
    for entry in poses:
        pose_id = slug(entry["id"], "pose ID")
        try:
            require(pose_id not in seen, "duplicate pose ID")
            seen.add(pose_id)
            note(entry["name"], "name")
            note(entry["intent"], "intent")
            box = rect(entry["crop"], size, "crop")
            require(covered.crop(box).getbbox() is None, f"crop {box} overlaps another crop")
            covered.paste(255, box)
            crop = rgba.crop(box)
            crop_alpha = crop.getchannel("A")
            histogram = crop_alpha.histogram()
            require(histogram[0] > 0 and sum(histogram[128:]) > 0,
                    "crop needs transparent background and visible artwork (alpha ≥ 128)")
            visible_bounds = crop_alpha.point([0] * minimum + [255] * (256 - minimum)).getbbox()
            left, top, right, bottom = visible_bounds
            width, height = crop.size
            edge_alpha = crop_alpha.copy()
            if width > 2 and height > 2:
                edge_alpha.paste(0, (1, 1, width - 1, height - 1))
            details = {
                "id": pose_id,
                "crop": list(box),
                "intent": entry["intent"],
                "alphaBounds": list(visible_bounds),
                "edgeAlpha": report_alpha(edge_alpha.histogram(), minimum),
                "decodedRgbaSha256": hashlib.sha256(crop.tobytes()).hexdigest(),
            }
            report["poses"].append(details)
            require(0 < left and 0 < top and right < width and bottom < height,
                    f"alpha ≥ {minimum} touches a crop edge; local alpha bounds {visible_bounds}")
            checks = details["preserve"] = []
            for patch in entry.get("preserve", []):
                note(patch["label"], "preserved detail label")
                x0, y0, x1, y1 = rect(patch["box"], size, patch["label"])
                require(box[0] <= x0 < x1 <= box[2] and box[1] <= y0 < y1 <= box[3],
                        f"{patch['label']} is not fully within the crop")
                count = sum(alpha.crop((x0, y0, x1, y1)).histogram()[128:])
                expected = patch["solidPixels"]
                require(type(expected) is int and expected > 0,
                        f"{patch['label']} needs a positive integer solidPixels")
                checks.append({"label": patch["label"], "box": patch["box"],
                               "solidPixels": count, "expectedSolidPixels": expected})
                require(count == expected,
                        f"{patch['label']} has {count} solid pixels; expected {expected}")
            fields = ("registration", "scaleCorrection", "offset", "candidate")
            pose = {"id": pose_id, "name": entry["name"], "source": f"{character}-{pose_id}.png",
                    "width": width, "height": height,
                    **{key: entry[key] for key in fields if key in entry}}
            check_registration(pose, crop.size)
            batch.append((pose, crop))
        except (ValueError, KeyError, TypeError) as error:
            raise ValueError(f"{pose_id}: {error}") from error
    outside = ImageChops.multiply(alpha, ImageChops.invert(covered))
    report["outsideAlpha"] = report_alpha(outside.histogram(), minimum)
    require(report["outsideAlpha"]["atOrAboveValidationMinimum"] == 0,
            f"{report['outsideAlpha']['atOrAboveValidationMinimum']} sheet pixels with alpha ≥ {minimum}"
            f" lie outside all crops; bounds {outside.point([0] * minimum + [255] * (256 - minimum)).getbbox()}")
    return character, batch


def check_pixels(payload, crop):
    decoded = open_png(payload)
    require(decoded.size == crop.size, f"expected dimensions {crop.size}; decoded {decoded.size}")
    require(decoded.tobytes() == crop.tobytes(), "decoded RGBA differs from the exact source crop")


def write_batch(out, character, batch, report):
    paths = [out / pose["source"] for pose, _ in batch] + [out / f"{character}.prepared.json"]
    for path in paths:
        if path.exists() or path.is_symlink():
            raise FileExistsError(f"refusing to overwrite {path}")
    out.mkdir(exist_ok=True)
    created = []
    try:
        for (pose, crop), path in zip(batch, paths):
            png = io.BytesIO()
            crop.save(png, format="PNG", compress_level=9)
            payload = png.getvalue()
            with path.open("xb") as file:
                created.append(path)
                file.write(payload)
            check_pixels(path.read_bytes(), crop)
        with paths[-1].open("xb") as file:
            created.append(paths[-1])
            file.write(json_bytes({"id": character, "poses": [pose for pose, _ in batch]}))
    except (OSError, ValueError):
        for path in reversed(created):
            path.unlink()
        raise
    report["written"] = [str(path) for path in created]


def verify_batch(manifest_path, character, batch, report):
    manifest = read_json(manifest_path)
    require(manifest["id"] == character, "manifest character ID differs from recipe")
    poses = manifest["poses"]
    require(len({pose["id"] for pose in poses}) == len(poses), "manifest has duplicate pose IDs")
    require(len({pose["source"] for pose in poses}) == len(poses), "manifest has duplicate source filenames")
    by_id = {pose["id"]: pose for pose in poses}
    checks = report["verification"] = []
    for pose, crop in batch:
        path = manifest_path.parent / pose["source"]
        differences = []
        if by_id.get(pose["id"]) != pose:
            differences.append("manifest entry differs from the recipe's starting registration/metadata or is missing")
        try:
            check_pixels(path.read_bytes(), crop)
        except (OSError, ValueError) as error:
            differences.append(str(error))
        checks.append({"id": pose["id"], "source": pose["source"], "discrepancies": differences})
    require(not any(check["discrepancies"] for check in checks), "verification found discrepancies")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sheet", type=Path)
    parser.add_argument("--recipe", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--output-dir", type=Path, help="write new PNGs and a prepared manifest fragment")
    mode.add_argument("--verify-manifest", type=Path, help="verify an existing manifest and its PNGs without writing")
    args = parser.parse_args()
    report = {"ok": False, "poses": []}
    try:
        character, batch = prepare(args.sheet, read_json(args.recipe), report)
        if args.verify_manifest is not None:
            verify_batch(args.verify_manifest, character, batch, report)
        else:
            write_batch(args.output_dir, character, batch, report)
        report["ok"] = True
    except (OSError, KeyError, TypeError, ValueError, Image.DecompressionBombError) as error:
        report["error"] = str(error)
    sys.stdout.buffer.write(json_bytes(report))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
