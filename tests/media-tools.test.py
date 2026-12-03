#!/usr/bin/env python3
"""Exercise real FFmpeg output and the MediaRecorder-style missing-header path."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from media_probe import duration_info, probe


def decoded_audio_seconds(path):
    pcm = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ac", "2", "-ar", "48000", "-f", "f32le", "pipe:1",
    ])
    return len(pcm) / (4 * 2 * 48000)


class RecordedMediaTools(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not all(shutil.which(name) for name in ("ffmpeg", "ffprobe")):
            raise RuntimeError("FFmpeg and FFprobe are required for the media tool tests")
        cls.directory = tempfile.TemporaryDirectory(prefix="nitro-media-test-")
        cls.root = Path(cls.directory.name)
        cls.streaming = cls.root / "streaming-master.webm"
        # stdout is a pipe from the muxer's perspective, so no duration can be
        # backfilled in the header, matching the browser's MediaRecorder output.
        with cls.streaming.open("wb") as output:
            subprocess.run([
                "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15:duration=1.5",
                "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1.5",
                "-map", "0:v:0", "-map", "1:a:0", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8",
                "-b:v", "200k", "-c:a", "libopus", "-b:a", "96k", "-ac", "2", "-f", "webm", "pipe:1",
            ], check=True, stdout=output)

    @classmethod
    def tearDownClass(cls):
        cls.directory.cleanup()

    def test_streaming_video_and_audio_have_measured_packet_duration(self):
        info = probe(self.streaming)
        self.assertNotIn("duration", info["format"])
        self.assertEqual({stream["codec_type"] for stream in info["streams"]}, {"video", "audio"})
        timing = duration_info(self.streaming, info)
        self.assertEqual(timing["source"], "packet-timestamps")
        self.assertEqual(len(timing["streams"]), 2)
        self.assertGreater(timing["seconds"], 1.4)
        self.assertLess(timing["seconds"], 1.7)
        self.assertLess(abs(timing["seconds"] - decoded_audio_seconds(self.streaming)), .08)

    def test_vertical_export_accepts_streaming_webm_without_duration_header(self):
        target = self.root / "vertical.mp4"
        result = subprocess.run([
            sys.executable, str(ROOT / "tools/export-vertical.py"), str(self.streaming), str(target),
            "--start", ".2", "--end", "1.2", "--layout", "wide", "--title", "PHANTOM × GOLDEN", "--crf", "30",
        ], check=True, capture_output=True, text=True)
        report = json.loads(result.stdout)
        self.assertEqual(report["sourceTiming"]["source"], "packet-timestamps")
        self.assertEqual((report["width"], report["height"]), (1080, 1920))
        self.assertEqual((report["video"], report["audio"]), ("h264", "aac"))
        self.assertLess(abs(report["duration"] - 1), .1)
        self.assertLess(abs(decoded_audio_seconds(target) - 1), .1)

    def test_past_end_trim_is_still_rejected(self):
        target = self.root / "past-end.mp4"
        result = subprocess.run([
            sys.executable, str(ROOT / "tools/export-vertical.py"), str(self.streaming), str(target),
            "--start", "2", "--end", "3",
        ], capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("positive duration within the master", result.stderr)
        self.assertFalse(target.exists())

    @unittest.skipUnless(os.environ.get("NITRO_RECORDED_AUDIO"), "set NITRO_RECORDED_AUDIO for the actual browser audio file")
    def test_actual_browser_audio_duration_matches_decoded_samples(self):
        path = Path(os.environ["NITRO_RECORDED_AUDIO"])
        self.assertTrue(path.is_file())
        info = probe(path)
        self.assertNotIn("duration", info["format"])
        timing = duration_info(path, info)
        self.assertEqual(timing["source"], "packet-timestamps")
        decoded = decoded_audio_seconds(path)
        self.assertGreater(decoded, 0)
        self.assertLess(abs(timing["seconds"] - decoded), .08)


if __name__ == "__main__":
    unittest.main(verbosity=2)
