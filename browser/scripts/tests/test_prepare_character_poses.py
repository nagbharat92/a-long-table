import copy
import io
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image


SCRIPT = runpy.run_path(str(Path(__file__).resolve().parents[1] / "prepare-character-poses.py"))
prepare = SCRIPT["prepare"]
check_pixels = SCRIPT["check_pixels"]
verify_batch = SCRIPT["verify_batch"]
write_batch = SCRIPT["write_batch"]


def png(image):
    encoded = io.BytesIO()
    image.save(encoded, format="PNG")
    return encoded.getvalue()


class PrepareCharacterPoses(unittest.TestCase):
    def setUp(self):
        self.sheet = Image.new("RGBA", (18, 8), (17, 24, 31, 0))
        self.sheet.putpixel((3, 5), (79, 45, 99, 255))
        self.sheet.putpixel((5, 2), (121, 21, 54, 255))
        self.recipe = {
            "version": 1,
            "characterId": "villager",
            "sheet": {"size": [18, 8]},
            "poses": [{
                "id": "alert",
                "name": "Alert",
                "crop": [1, 1, 8, 8],
                "intent": "Keep the detached alert mark.",
                "preserve": [{"label": "Alert mark", "box": [5, 2, 6, 3], "solidPixels": 1}],
                "registration": {
                    "root": {"x": 2, "y": 5},
                    "leftFoot": {"x": 2, "y": 5},
                    "rightFoot": {"x": 3, "y": 4, "active": False},
                    "head": {"x": 1, "y": 1, "width": 2, "height": 2},
                },
                "scaleCorrection": 1.2,
                "offset": {"x": 0, "y": 0},
            }],
        }
        self.report = {"poses": []}

    def prepare(self):
        with patch.object(Path, "read_bytes", return_value=png(self.sheet)):
            _, batch = prepare(Path("sheet.png"), self.recipe, self.report)
        return batch

    def test_exact_rgba_including_hidden_rgb_and_detached_mark(self):
        self.sheet.putpixel((4, 4), (30, 40, 50, 23))
        (pose, crop), = self.prepare()
        self.assertEqual(pose["source"], "villager-alert.png")
        self.assertEqual(crop.tobytes(), self.sheet.crop((1, 1, 8, 8)).tobytes())
        check_pixels(png(crop), crop)
        self.assertEqual(crop.getpixel((0, 0)), (17, 24, 31, 0))
        self.assertEqual(crop.getpixel((4, 1)), (121, 21, 54, 255))

    def test_edge_and_outside_alpha_fail_without_reviewed_exception(self):
        self.sheet.putpixel((1, 1), (255, 0, 0, 1))
        self.sheet.putpixel((17, 7), (0, 0, 255, 2))
        with self.assertRaisesRegex(ValueError, "touches a crop edge"):
            self.prepare()
        self.recipe["sheet"].update(validationAlphaMin=3, faintAlphaReview="Faint source gutter speckling")
        (_, crop), = self.prepare()
        self.assertEqual(crop.getpixel((0, 0)), (255, 0, 0, 1))
        self.assertEqual(self.report["outsideAlpha"]["maxAlpha"], 2)
        self.sheet.putpixel((17, 7), (0, 0, 255, 3))
        with self.assertRaisesRegex(ValueError, "lie outside all crops"):
            self.prepare()

    def test_crop_and_witness_validation(self):
        pose = self.recipe["poses"][0]
        pose["crop"][0] = 1.0
        with self.assertRaisesRegex(ValueError, "four integer edges"):
            self.prepare()
        pose["crop"][0] = 1
        pose["crop"][2] = 19
        with self.assertRaisesRegex(ValueError, "outside"):
            self.prepare()
        pose["crop"][2] = 8
        self.recipe["poses"].append(dict(copy.deepcopy(pose), id="another"))
        with self.assertRaisesRegex(ValueError, "overlaps another crop"):
            self.prepare()
        self.recipe["poses"].pop()
        self.sheet.putpixel((5, 2), (121, 21, 54, 0))
        with self.assertRaisesRegex(ValueError, "Alert mark has 0 solid pixels"):
            self.prepare()

    def test_verify_reports_metadata_and_hidden_rgb_discrepancies(self):
        batch = self.prepare()
        (pose, crop), = batch
        changed_crop = crop.copy()
        changed_crop.putpixel((0, 0), (0, 0, 0, 0))
        manifest = {"id": "villager", "poses": [dict(pose, scaleCorrection=2)]}
        with patch.dict(verify_batch.__globals__, {"read_json": lambda _: manifest}), \
                patch.object(Path, "read_bytes", return_value=png(changed_crop)):
            with self.assertRaisesRegex(ValueError, "verification found discrepancies"):
                verify_batch(Path("villager.json"), "villager", batch, self.report)
        self.assertEqual(len(self.report["verification"][0]["discrepancies"]), 2)

    def test_output_collision_changes_nothing(self):
        batch = self.prepare()
        with patch.object(Path, "exists", return_value=True), patch.object(Path, "mkdir") as mkdir:
            with self.assertRaisesRegex(FileExistsError, "refusing to overwrite"):
                write_batch(Path("approved"), "villager", batch, self.report)
        mkdir.assert_not_called()


if __name__ == "__main__":
    unittest.main()
