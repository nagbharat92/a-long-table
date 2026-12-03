#!/usr/bin/env python3
"""Pack only Pixel Frog's Tiny Swords Update 010 / CC0 upload for Character Lab.

Run with Python 3 and Pillow. No files are written unless --write is passed, and
--write only creates an absent character-lab-art directory. Use --check to regenerate
and compare in memory. An optional --archive takes the original itch.io ZIP
(not an extracted tree or a GitHub mirror); the same SHA-256 pin applies.
"""

import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass
from hashlib import sha256
from http.cookiejar import CookieJar
from io import BytesIO
import json
from pathlib import Path, PurePosixPath
import re
import struct
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, Request, build_opener
from zipfile import ZipFile
from zlib import decompress

from PIL import Image


ORIGIN = "https://pixelfrog-assets.itch.io"
PROJECT = f"{ORIGIN}/tiny-swords"
UPLOAD = "9428013"
OLD_LABEL = "TS_old version_CC0 Licensed"
ARCHIVE_SHA256 = "e4d79bd4514bad153cfa1cc8f4c8d8bf10ed39bf69bd98b83bdc46c03d14bb9c"
ROOT = "Tiny Swords (Update 010)/"
OUTPUT = Path(__file__).resolve().parents[1] / "public/character-lab-art"
CATEGORIES = ("Units", "Buildings", "Resources", "Scenery", "Terrain", "Effects", "UI")
ARCHER = "Factions/Knights/Troops/Archer/"
NESTED = ARCHER + "Archer + Bow.zip"
DYNAMITE = "Factions/Goblins/Troops/TNT/Dynamite/Dynamite.png"
ARROW = ARCHER + "Arrow/Arrow.png"
RESOURCE = "Resources/Resources/Resources.aseprite"
SHEEP = "Resources/Sheep/Happy_Sheep.aseprite"
ROCKS = "Terrain/Water/Rocks/Rocks.aseprite"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def official_archive():
    # Follow the public “No thanks, just take me to the downloads” flow.
    opener = build_opener(HTTPCookieProcessor(CookieJar()))
    opener.addheaders = [("User-Agent", "Mozilla/5.0"), ("Cache-Control", "no-cache")]

    def get(request):
        with opener.open(request, timeout=30) as response:
            return response.read()

    def select(endpoint, page, html, **fields):
        csrf = re.search(rb'<meta\b(?=[^>]*\bname="csrf_token")(?=[^>]*\bvalue="([^"]+)")', html)
        require(csrf, "itch.io did not provide a CSRF token; download the CC0 archive manually")
        request = Request(
            endpoint,
            urlencode({"csrf_token": csrf[1].decode(), **fields}).encode(),
            {"Origin": ORIGIN, "Referer": page, "X-Requested-With": "XMLHttpRequest",
             "Accept": "application/json"},
        )
        return json.loads(get(request))["url"]

    purchase = PROJECT + "/purchase"
    page = select(PROJECT + "/download_url", purchase, get(purchase), reward_id="")
    require(page.startswith(PROJECT + "/download/"), "Unexpected itch.io download page")
    html = get(page)
    row = re.search(rb'data-upload[_-]id="' + UPLOAD.encode() + rb'"(.{0,500}?)</strong>', html, re.S)
    require(row and OLD_LABEL.encode() in row[1] and b"data-upload" not in row[1],
            "The pinned upload is not listed as the separately licensed CC0 edition")
    return get(select(f"{PROJECT}/file/{UPLOAD}?source=game_download&as_props=1", page, html))


def read_archive(blob):
    require(sha256(blob).hexdigest() == ARCHIVE_SHA256, "Not the pinned official Update 010 ZIP")
    images, editable = {}, {}
    with ZipFile(BytesIO(blob)) as archive:
        require(archive.testzip() is None, "Archive contains corrupt members")
        counts = Counter()
        for item in archive.infolist():
            path = item.filename
            if item.is_dir():
                continue
            if path.startswith("__MACOSX/") or PurePosixPath(path).name == ".DS_Store":
                counts["OS metadata"] += 1
                continue
            require(path.startswith(ROOT), f"Unexpected archive member: {path}")
            path = path.removeprefix(ROOT)
            if path.endswith(".png"):
                require(path not in images, f"Duplicate PNG: {path}")
                images[path] = archive.read(item)
                counts["PNG"] += 1
            elif path.endswith(".aseprite"):
                require(path not in editable, f"Duplicate Aseprite source: {path}")
                editable[path] = archive.read(item)
                counts["Aseprite"] += 1
            elif path == NESTED:
                counts["nested ZIP"] += 1
            else:
                raise ValueError(f"Unclassified archive member: {path}")
        with ZipFile(BytesIO(archive.read(ROOT + NESTED))) as nested:
            require(nested.testzip() is None, "Archer + Bow ZIP contains corrupt members")
            for item in nested.infolist():
                name = item.filename
                if item.is_dir():
                    continue
                if name.startswith("__MACOSX/") or PurePosixPath(name).name == ".DS_Store":
                    counts["nested OS metadata"] += 1
                else:
                    require(images.get(ARCHER + name) == nested.read(item),
                            f"Unrepresented Archer + Bow ZIP member: {name}")
                    counts["nested duplicate PNG"] += 1
    require(counts == {"PNG": 197, "Aseprite": 36, "nested ZIP": 1, "OS metadata": 158,
                       "nested duplicate PNG": 8, "nested OS metadata": 10},
            f"Archive inventory changed: {counts}")
    return images, editable, counts


@dataclass
class Animation:
    size: tuple
    layers: list
    cels: list
    durations: list
    tags: list

    def render(self, frame, layers=None):
        image = Image.new("RGBA", self.size)
        for layer, (cel, x, y) in sorted(self.cels[frame].items()):
            if layers is None or self.layers[layer] in layers:
                image.alpha_composite(cel, (x, y))
        return image


def read_aseprite(data):
    # Update 010 only uses visible normal RGBA layers, zlib cels and forward tags.
    # Reject other rendering or timing semantics rather than approximating them.
    size, magic, count, width, height, depth = struct.unpack_from("<I5H", data)
    require((size, magic, depth) == (len(data), 0xA5E0, 32), "Unsupported Aseprite header")
    animation = Animation((width, height), [], [], [], [])
    offset = 128
    for frame in range(count):
        length, magic, chunk_count, duration, count32 = struct.unpack_from("<IHHH2xI", data, offset)
        require(magic == 0xF1FA and duration > 0, "Invalid Aseprite frame")
        pos = offset + 16
        cels = {}
        for _ in range(count32 or chunk_count):
            chunk_size, chunk_type = struct.unpack_from("<IH", data, pos)
            start = pos + 6
            end = pos + chunk_size
            require(chunk_size >= 6 and end <= offset + length, "Invalid Aseprite chunk bounds")
            if chunk_type == 0x2004:
                flags, kind, child, blend, opacity, name_size = struct.unpack_from("<HHH4xHB3xH", data, start)
                require(frame == 0 and (flags, kind, child, blend, opacity) == (3, 0, 0, 0, 255),
                        "Unsupported Aseprite layer")
                animation.layers.append(data[start + 18:start + 18 + name_size].decode())
            elif chunk_type == 0x2005:
                layer, x, y, opacity, kind, order = struct.unpack_from("<HhhBHh", data, start)
                require(layer < len(animation.layers) and layer not in cels and
                        (opacity, kind, order) == (255, 2, 0), "Unsupported Aseprite cel")
                w, h = struct.unpack_from("<HH", data, start + 16)
                cels[layer] = Image.frombytes("RGBA", (w, h), decompress(data[start + 20:end])), x, y
            elif chunk_type == 0x2018:
                tags = struct.unpack_from("<H", data, start)[0]
                tag = start + 10
                for _ in range(tags):
                    first, last, direction, repeat, name_size = struct.unpack_from("<HHBH10xH", data, tag)
                    require(0 <= first <= last < count and (direction, repeat) == (0, 0),
                            "Unsupported Aseprite playback tag")
                    tag += 19
                    name = data[tag:tag + name_size].decode().strip()
                    animation.tags.append((name, first, last))
                    tag += name_size
                require(tag == end, "Invalid Aseprite tag bounds")
            else:
                require(chunk_type in (0x4, 0x2007, 0x2019, 0x2020), "Unclassified Aseprite chunk")
            pos = end
        require(pos == offset + length, "Unexpected Aseprite frame data")
        animation.cels.append(cels)
        animation.durations.append(duration)
        offset += length
    require(offset == len(data), "Unexpected Aseprite trailing data")
    if not animation.tags:
        animation.tags.append(("", 0, count - 1))
    require({i for _, first, last in animation.tags for i in range(first, last + 1)} == set(range(count)),
            "Aseprite tags do not cover the full timeline")
    return animation


def png_image(data):
    with Image.open(BytesIO(data), formats=["PNG"]) as image:
        require(getattr(image, "n_frames", 1) == 1, "Unexpected animated PNG")
        return image.convert("RGBA")


def png_bytes(image):
    buffer = BytesIO()
    image.save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


def pixels(image, tight=False):
    bbox = image.getbbox()
    if bbox is None:
        return None
    if tight:
        image = image.crop(bbox)
    # RGB stored under transparent pixels is not part of the visible asset.
    normalized = Image.alpha_composite(Image.new("RGBA", image.size), image)
    return image.size, sha256(normalized.tobytes()).digest()


def grid(image, size):
    w, h = size
    require(image.width % w == image.height % h == 0, "PNG does not match the authored grid")
    return {(x, y): image.crop((x, y, x + w, y + h))
            for y in range(0, image.height, h) for x in range(0, image.width, w)}


def slug(value):
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def words(value):
    value = value.replace("_", " ")
    value = re.sub(r"([a-z])([A-Z])", r"\1 \2", value)
    value = re.sub(r"([A-Za-z])([0-9])", r"\1 \2", value)
    return value.replace("Purlple", "Purple").replace("Diagona ", "Diagonal ")


def category(path):
    if path == DYNAMITE or path.startswith("Effects/"):
        return "Effects"
    if re.match(r"^Factions/(Goblins|Knights)/Buildings/", path):
        return "Buildings"
    if re.match(r"^Factions/(Goblins|Knights)/Troops/", path):
        return "Units"
    for prefix, label in (("Resources/", "Resources"), ("Deco/", "Scenery"), ("Terrain/", "Terrain"), ("UI/", "UI")):
        if path.startswith(prefix):
            return label
    raise ValueError(f"No category for {path}")


def asset_name(path):
    parent, stem = PurePosixPath(path).parent.name, PurePosixPath(path).stem
    if re.fullmatch(r"[0-9]+", stem):
        return {"Deco": "Decoration", "Pointers": "Pointer"}[parent] + " " + stem
    if path.startswith("UI/Icons/"):
        return "Icon " + words(stem)
    if path == SHEEP:
        return "Happy Sheep"
    if path == ROCKS:
        return "Water Rocks"
    if path == "Terrain/Water/Foam/Foam.aseprite":
        return "Water Foam"
    if path.startswith("Resources/Resources/") and stem[1:2] == "_":
        return {"G": "Gold", "M": "Meat", "W": "Wood"}[stem[0]] + " " + words(stem[2:])
    return words(stem)


def tag_label(path, tag):
    if path == RESOURCE:
        return asset_name(str(PurePosixPath(path).with_name(tag))) if tag[1:2] == "_" else words(tag)
    return " · ".join(filter(None, (asset_name(path), words(tag))))


def tag_name(tags, index):
    tag, first, last = tags[index]
    if sum(name == tag for name, _, _ in tags) > 1:
        parent = next((name for name, lo, hi in reversed(tags[:index])
                       if lo <= first <= last <= hi and (lo, hi) != (first, last)), None)
        if parent:
            return f"{parent} {tag}"
    return tag


def related_pngs(path):
    if path == SHEEP:
        return [f"Resources/Sheep/HappySheep_{name}.png" for name in ("Idle", "Bouncing", "All")]
    if path == RESOURCE:
        return [f"Resources/Resources/{letter}_{state}.png"
                for letter in "GMW" for state in ("Idle", "Spawn")]
    if path == ROCKS:
        return [f"Terrain/Water/Rocks/Rocks_{i:02}.png" for i in range(1, 5)]
    return [str(PurePosixPath(path).with_suffix(".png"))]


class Library:
    def __init__(self, source_pngs):
        self.source = source_pngs
        self.images = {}
        self.entries = []
        self.covered = Counter()
        self.extras = {}

    def emit(self, path, label, size, *, tag="", variant="", file=None, static=None, frames=None):
        stem = path.rsplit(".", 1)[0]
        id_ = slug(" ".join(filter(None, (stem, tag, variant))))
        if static is not None:
            file = id_ + ".png"
            self.save(file, static)
        entry = dict(id=id_, label=label, category=category(path),
                     detail=" · ".join(filter(None, (path, tag, variant))),
                     file=file, width=size[0], height=size[1])
        if frames is not None:
            entry["frames"] = [dict(x=x, y=y, duration=ms) for (x, y), ms in frames]
        self.entries.append(entry)

    def save(self, file, data):
        require(self.images.setdefault(file, data) == data, f"Conflicting PNG basename: {file}")

    def native(self, path):
        file = slug(path.removesuffix(".png")) + ".png"
        self.save(file, self.source[path])
        return file

    def static_png(self, path, reason="static PNG/sheet", variant=""):
        image = png_image(self.source[path])
        self.emit(path, asset_name(path), image.size, file=self.native(path), variant=variant)
        self.covered[(path, reason)] += 1

    def clip(self, path, label, tag, positions, durations, source_path, cells, size):
        if len(positions) == 1:
            pos = positions[0]
            if len(cells) == 1 and source_path:
                self.emit(path, label, size, tag=tag, file=self.native(source_path))
            else:
                self.emit(path, label, size, tag=tag, static=png_bytes(cells[pos]))
        else:
            self.emit(path, label, size, tag=tag, file=self.native(source_path),
                      frames=zip(positions, durations))

    def add_animation(self, path, animation):
        w, h = animation.size
        rendered = [animation.render(i) for i in range(len(animation.cels))]
        keys = [pixels(im) for im in rendered]
        candidates = {}
        for png in related_pngs(path):
            cells = grid(png_image(self.source[png]), animation.size)
            candidates[png] = (cells, {pos: pixels(im) for pos, im in cells.items()})

        generated = {}
        fallback_file = slug(path.removesuffix(".aseprite")) + "-authored.png"
        for i, (_, first, last) in enumerate(animation.tags):
            tag = tag_name(animation.tags, i)
            label = tag_label(path, tag)
            frame_keys = keys[first:last + 1]
            durations = animation.durations[first:last + 1]
            for png, (cells, png_keys) in candidates.items():
                if set(frame_keys) <= set(png_keys.values()):
                    positions = list(match_positions(frame_keys, png_keys))
                    self.clip(path, label, tag, positions, durations, png, cells, animation.size)
                    break
            else:
                if first == last:
                    self.emit(path, label, animation.size, tag=tag, static=png_bytes(rendered[first]))
                else:
                    for frame in range(first, last + 1):
                        generated.setdefault(frame, len(generated))
                    positions = [(generated[frame] % 8 * w, generated[frame] // 8 * h)
                                 for frame in range(first, last + 1)]
                    self.emit(path, label, animation.size, tag=tag, file=fallback_file,
                              frames=zip(positions, durations))
        if generated:
            atlas = Image.new("RGBA", (min(8, len(generated)) * w, (len(generated) + 7) // 8 * h))
            for frame, index in generated.items():
                atlas.paste(rendered[frame], (index % 8 * w, index // 8 * h))
            self.save(fallback_file, png_bytes(atlas))
        for png, (_, png_keys) in candidates.items():
            if set(png_keys.values()) - set(keys) - {None}:
                self.extras[png] = "native sheet differs from Aseprite"
            else:
                self.covered[(png, "verified Aseprite export")] += 1
        self.covered[(path, "authored source")] += 1

    def add_parts(self, path, animation, kind):
        # PNG-only compact exports. Compare alpha-normalized sprites against
        # the known authored timeline while keeping their own cell placement.
        if kind == "archer body":
            size, parts = (192, 192), [("Idle", 0, 6, 1, {"Shadow", "Body", "Head"}),
                                     ("Run", 6, 6, 7, {"Shadow", "Body", "Head"})]
        elif kind == "archer bow":
            size, parts = (192, 192), [("Idle", 0, 1, 1, {"Bow", "Arrow"}),
                                     ("Shoot Front", 8, 8, 29, {"Bow", "Arrow"})]
        elif kind == "arrow":
            size, parts = (64, 64), [("Arrow 1", 0, 1, 53, {"Arrow"}), ("Arrow 2", 1, 1, 54, {"Arrow"})]
        else:
            require(kind == "dynamite", f"Unrecognized component: {kind}")
            size, parts = (64, 64), [("", 0, 6, 20, None)]
        cells = grid(png_image(self.source[path]), size)
        offsets = list(cells)
        used = set()
        for tag, start, count, first, layers in parts:
            indices = range(first, first + count)
            positions = offsets[start:start + count]
            require(len(positions) == count, f"Missing export cells: {path} {tag}")
            for index, (pos, frame) in enumerate(zip(positions, indices)):
                # The first framed bow pose is a standalone authored PNG variant.
                if kind != "archer bow" or tag != "Shoot Front" or index != 0:
                    require(pixels(cells[pos], tight=True) == pixels(animation.render(frame, layers), tight=True),
                            f"Component differs from authored motion: {path} {tag} {index}")
                used.add(pos)
            label = tag_label(path, tag) if kind != "arrow" else tag
            self.clip(path, label, tag, positions, [animation.durations[i] for i in indices], path, cells, size)
        require(all(pos in used or pixels(im) is None for pos, im in cells.items()),
                f"Uncovered component pixels: {path}")
        self.covered[(path, "component with verified cells")] += 1


def match_positions(frame_keys, png_keys):
    by_key = defaultdict(list)
    for index, (pos, key) in enumerate(png_keys.items()):
        by_key[key].append((index, pos))
    last = -1
    for key in frame_keys:
        matches = by_key[key]
        last, pos = next(((i, xy) for i, xy in matches if i > last), matches[0])
        yield pos


def pack(blob):
    png, ase, archive_counts = read_archive(blob)
    lib = Library(png)
    for path in sorted(ase):
        animation = read_aseprite(ase[path])
        lib.add_animation(path, animation)
        if path.startswith(ARCHER):
            color = PurePosixPath(path).parent.name
            lib.add_parts(f"{ARCHER}Archer + Bow/Archer_{color}_(NoArms).png", animation, "archer body")
            lib.add_parts(f"{ARCHER}Archer + Bow/Archer_Bow_{color}.png", animation, "archer bow")
            if color == "Blue":
                lib.add_parts(ARROW, animation, "arrow")
        if path.endswith("/TNT_Blue.aseprite"):
            lib.add_parts(DYNAMITE, animation, "dynamite")
    for path, reason in sorted(lib.extras.items()):
        lib.static_png(path, reason, "Original PNG sheet")
    classified = Counter(path for path, _ in lib.covered)
    for path in sorted(png.keys() - classified.keys()):
        lib.static_png(path)
        classified[path] += 1
    require(classified == Counter({path: 1 for path in png.keys() | ase.keys()}),
            "Input classification is missing or duplicated")

    lib.entries.sort(key=lambda e: (CATEGORIES.index(e["category"]), e["detail"]))
    validate(lib)
    manifest = {"source": f"Tiny Swords (Update 010) — {OLD_LABEL}", "sourceUrl": PROJECT, "assets": lib.entries}
    print("Archive:", dict(archive_counts))
    print("Art inputs:", dict(sorted(Counter(reason for _, reason in lib.covered).items())))
    for path, reason in sorted(lib.extras.items()):
        print(f"  Retained {reason}: {path}")
    print("Entries:", dict(Counter(e["category"] for e in lib.entries)))
    anim = [e for e in lib.entries if "frames" in e]
    print(f"{len(lib.entries)} entries; {len(anim)} animated ({sum(len(e['frames']) for e in anim)} frame refs); "
          f"{len(lib.images)} PNGs, {sum(map(len, lib.images.values())):,} PNG bytes")
    return {**lib.images, "manifest.json": (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()}


def validate(lib):
    ids, used = set(), set()
    images = {file: png_image(data) for file, data in lib.images.items()}
    for e in lib.entries:
        id_, file, w, h = (e[k] for k in ("id", "file", "width", "height"))
        require(id_ not in ids and re.fullmatch(r"[a-z0-9-]+\.png", file or ""), f"Invalid entry: {e}")
        ids.add(id_)
        used.add(file)
        im = images[file]
        if "frames" in e:
            visible = False
            require(len(e["frames"]) >= 2, f"Expected an animation: {id_}")
            for f in e["frames"]:
                x, y, ms = (f[k] for k in ("x", "y", "duration"))
                require(0 <= x <= im.width - w and 0 <= y <= im.height - h and ms > 0,
                        f"Invalid frame crop or duration: {id_} {f}")
                visible |= im.crop((x, y, x + w, y + h)).getbbox() is not None
            require(visible, f"Animation never shows art: {id_}")
        else:
            require(im.size == (w, h) and im.getbbox(), f"Invalid static preview: {id_}")
    require(used == set(images), "Unused output PNG")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true", help="create the default library-art directory")
    mode.add_argument("--check", action="store_true", help="compare regenerated files to library-art")
    parser.add_argument("--archive", type=Path, help="already downloaded official CC0 ZIP")
    args = parser.parse_args()
    if args.write:
        require(not OUTPUT.exists() and not OUTPUT.is_symlink(), f"Will not overwrite {OUTPUT}")
    files = pack(args.archive.read_bytes() if args.archive else official_archive())
    if args.write:
        OUTPUT.mkdir(exist_ok=False)
        for name, blob in sorted(files.items()):
            with (OUTPUT / name).open("xb") as file:
                file.write(blob)
    elif args.check:
        require({f.name for f in OUTPUT.iterdir()} == set(files), "Output file inventory changed")
        for name, blob in files.items():
            disk = (OUTPUT / name).read_bytes()
            if name.endswith(".png"):
                expected, actual = png_image(blob), png_image(disk)
                require(actual.size == expected.size and actual.tobytes() == expected.tobytes(),
                        f"Output pixels changed: {name}")
            else:
                require(disk == blob, f"Manifest changed: {name}")
        print("On-disk manifest and PNG pixels match the regenerated pack.")


if __name__ == "__main__":
    main()
