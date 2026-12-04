#!/usr/bin/env python3
"""Exercise real FFmpeg output and the MediaRecorder-style missing-header path."""
import json
import os
from copy import deepcopy
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from media_probe import av_packet_alignment, duration_info, probe
from recording_map import MAP_SCHEMA, PHYSICS_TICK, map_shot, validate_recording_map

METADATA = {"gameVersion": "0.4.0", "aiPolicyVersion": "identity-3", "trackId": "neon-rush", "trackVersion": 2, "seed": 3}


def recording(frames, duration, filename="streaming-master.webm"):
    return {"schema": MAP_SCHEMA, "file": filename, **METADATA, "mediaDuration": duration,
            "frames": [{"mediaTime": media, "raceTime": race, "phase": phase} for media, race, phase in frames]}


class RecordingMapBoundaries(unittest.TestCase):
    def test_intro_start_and_finish_tail_use_the_correct_sides_of_plateaus(self):
        data = recording([(0, 0, "ready"), (8.9, 0, "intro"), (9.1, 0, "running"),
                          (10.1, 1, "running"), (10.5, 1, "finished")], 10.6)
        result = map_shot(data, 0, 1, media_duration=10.58)
        self.assertAlmostEqual(result["start"], 9.1)
        self.assertAlmostEqual(result["end"], 10.58)
        self.assertAlmostEqual(result["endHoldSeconds"], .48)
        self.assertAlmostEqual(result["startPlateauSkippedSeconds"], 9.1)

    def test_an_interior_pause_is_skipped_at_a_start_but_not_added_to_an_end(self):
        data = recording([(0, 10, "running"), (1, 11, "running"), (2, 11, "running"),
                          (3, 12, "running"), (4, 13, "running")], 4.1)
        self.assertEqual(map_shot(data, 11, 12)["start"], 2)
        self.assertEqual(map_shot(data, 10, 11)["end"], 1)

    def test_unrecorded_ranges_are_rejected_even_inside_the_wall_clock_tolerance(self):
        data = recording([(0, 10, "running"), (1, 11, "running"), (2, 12, "running")], 2)
        for start, end in [(9.5, 11), (10, 12.1)]:
            with self.subTest(start=start, end=end), self.assertRaisesRegex(ValueError, "not fully covered"):
                map_shot(data, start, end)
        # The .6 s duration difference passes the 1.25 s audit, but the frame at
        # mediaTime 2 does not exist in a 1.4 s encoded file and cannot be claimed.
        with self.assertRaisesRegex(ValueError, "not fully covered"):
            map_shot(data, 10, 12, media_duration=1.4)
        bounded = map_shot(data, 10 - PHYSICS_TICK / 2, 12 + PHYSICS_TICK / 2)
        self.assertEqual((bounded["raceStart"], bounded["raceEnd"]), (10, 12))

    def test_malformed_clocks_identity_and_file_duration_are_rejected(self):
        base = recording([(0, 10, "running"), (.5, 11, "running"), (1, 12, "finished")], 1.1)
        mutations = [
            lambda d: d["frames"][1].update(mediaTime=-1),
            lambda d: d["frames"][2].update(mediaTime=.4),
            lambda d: d["frames"][1].update(raceTime=9),
            lambda d: d["frames"][1].update(raceTime=float("nan")),
            lambda d: d["frames"][1].update(mediaTime=float("inf")),
            lambda d: d["frames"][0].update(mediaTime=.01),
            lambda d: d["frames"][1].update(mediaTime=0),
            lambda d: d.update(mediaDuration=float("inf")),
            lambda d: d.update(frames=[]),
        ]
        for mutate in mutations:
            bad = deepcopy(base)
            mutate(bad)
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                validate_recording_map(bad)
        with self.assertRaisesRegex(ValueError, "filename"):
            validate_recording_map(base, filename="different.webm")
        with self.assertRaisesRegex(ValueError, "seed"):
            validate_recording_map(base, metadata={**METADATA, "seed": 307})
        with self.assertRaisesRegex(ValueError, "1.25"):
            validate_recording_map(base, media_duration=3)


def decoded_audio_seconds(path):
    pcm = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ac", "2", "-ar", "48000", "-f", "f32le", "pipe:1",
    ])
    return len(pcm) / (4 * 2 * 48000)


class PacketBounds(unittest.TestCase):
    def test_missing_video_packet_duration_is_reported_without_inventing_a_hold(self):
        packets = [
            {"stream_index": 3, "pts_time": "0"},
            {"stream_index": 3, "pts_time": "1.2"},
            {"stream_index": 7, "pts_time": ".02", "duration_time": ".06"},
            {"stream_index": 7, "pts_time": "1.4", "duration_time": ".06"},
        ]
        info = {"format": {}, "streams": [{"index": 3, "codec_type": "video"}, {"index": 7, "codec_type": "audio"}]}
        result = subprocess.CompletedProcess([], 0, json.dumps({"packets": packets}), "")
        with patch("media_probe.subprocess.run", return_value=result):
            timing = duration_info("recorded.webm", info, force_packets=True)
        alignment = av_packet_alignment(timing, 3, 7)
        self.assertTrue(alignment["withinTolerance"])
        self.assertAlmostEqual(alignment["endDifferenceSeconds"], .26)
        self.assertTrue(alignment["videoLastFrameHoldUncertain"])
        self.assertEqual(alignment["video"]["end"], 1.2)
        self.assertEqual(alignment["video"]["packetsWithoutDuration"], 2)
        self.assertIsNone(alignment["video"]["lastPacketDuration"])
        self.assertTrue(alignment["audio"]["lastPacketDurationKnown"])
        self.assertIn("last-frame hold is unknown", " ".join(alignment["limitations"]))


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

    def test_verifier_rejects_short_video_hidden_by_matching_aggregate_audio_duration(self):
        directory = self.root / "truncated-video"
        directory.mkdir()
        source = directory / "short-video.webm"
        # Keep real audio running after the actual video packets stop. Comparing
        # aggregate duration to audio alone incorrectly declares this file synced.
        with source.open("wb") as output:
            subprocess.run([
                "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=blue:size=1920x1080:rate=2:duration=1",
                "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=3.1",
                "-map", "0:v:0", "-map", "1:a:0", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8",
                "-b:v", "200k", "-c:a", "libopus", "-b:a", "96k", "-ac", "2", "-f", "webm", "pipe:1",
            ], check=True, stdout=output)
        info = probe(source)
        timing = duration_info(source, info, force_packets=True)
        self.assertLess(abs(timing["seconds"] - decoded_audio_seconds(source)), .08)
        alignment = av_packet_alignment(timing, 0, 1)
        self.assertFalse(alignment["withinTolerance"])
        self.assertGreater(alignment["endDifferenceSeconds"], 1.9)
        for kind in ("finish", "junction", "overtake"):
            for orientation in ("landscape", "portrait"):
                shutil.copyfile(source, directory / f"sample-{kind}-{orientation}.webm")
        (directory / "sample-timeline.json").write_text(json.dumps({"metadata": METADATA}))
        (directory / "producer-browser-report.json").write_text(json.dumps({"clips": []}))
        checked = subprocess.run([sys.executable, str(ROOT / "tools/verify-media.py"), str(directory)],
                                 cwd=ROOT, capture_output=True, text=True)
        self.assertNotEqual(checked.returncode, 0)
        self.assertIn("video/audio packet endpoint mismatch", checked.stderr)
        report = json.loads((directory / "media-verification.json").read_text())
        self.assertEqual(report["status"], "failed")
        self.assertFalse(report["files"][0]["verified"])
        self.assertGreater(report["files"][0]["avPacketAlignment"]["endDifferenceSeconds"], 1.9)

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

    def write_timeline(self, name, start, end):
        path = self.root / name
        path.write_text(json.dumps({"schema": "nitro-fury.timeline.v1", "metadata": METADATA,
                                    "shots": [{"id": "test-shot", "start": start, "end": end, "title": "ทดสอบเวลา"}]}), encoding="utf-8")
        return path

    def test_negative_race_offset_exports_a_mid_replay_clip(self):
        timeline = self.write_timeline("offset-timeline.json", 10.2, 11.2)
        target = self.root / "negative-offset.mp4"
        result = subprocess.run([
            sys.executable, str(ROOT / "tools/export-vertical.py"), str(self.streaming), str(target),
            "--timeline", str(timeline), "--shot", "test-shot", "--race-start", "-10", "--crf", "30",
        ], check=True, capture_output=True, text=True)
        report = json.loads(result.stdout)
        self.assertAlmostEqual(report["sourceStart"], .2)
        self.assertAlmostEqual(report["sourceEnd"], 1.2)
        self.assertEqual(report["timeMapping"]["method"], "explicit-1:1-offset")
        self.assertLess(abs(report["duration"] - 1), .1)

    def test_non_realtime_recording_map_interpolates_the_actual_file_interval(self):
        timeline = self.write_timeline("mapped-timeline.json", 10.75, 11.5)
        mapping = self.root / "recording-map.json"
        mapping.write_text(json.dumps(recording([(0, 10, "running"), (.3, 10.5, "running"),
                                                (1, 11, "running"), (1.3, 12, "running"),
                                                (1.5, 12, "finished")], 1.5)), encoding="utf-8")
        target = self.root / "mapped.mp4"
        result = subprocess.run([
            sys.executable, str(ROOT / "tools/export-vertical.py"), str(self.streaming), str(target),
            "--timeline", str(timeline), "--shot", "test-shot", "--recording-map", str(mapping), "--crf", "30",
        ], check=True, capture_output=True, text=True)
        report = json.loads(result.stdout)
        self.assertAlmostEqual(report["sourceStart"], .65)
        self.assertAlmostEqual(report["sourceEnd"], 1.15)
        self.assertEqual(report["timeMapping"]["method"], "recorded-frame-interpolation")
        self.assertLess(abs(report["duration"] - .5), .1)
        self.assertLess(abs(decoded_audio_seconds(target) - .5), .1)

    def test_explicit_start_and_end_remain_file_times_when_a_map_is_supplied(self):
        mapping = self.root / "absolute-map.json"
        mapping.write_text(json.dumps(recording([(0, 100, "running"), (1.5, 102, "running")], 1.5)), encoding="utf-8")
        target = self.root / "absolute-times.mp4"
        result = subprocess.run([
            sys.executable, str(ROOT / "tools/export-vertical.py"), str(self.streaming), str(target),
            "--start", ".2", "--end", "1.2", "--recording-map", str(mapping), "--crf", "30",
        ], check=True, capture_output=True, text=True)
        report = json.loads(result.stdout)
        self.assertEqual((report["sourceStart"], report["sourceEnd"]), (.2, 1.2))
        self.assertIsNone(report["timeMapping"])

    def test_cli_rejects_missing_mapping_nonfinite_offsets_and_uncovered_shots(self):
        timeline = self.write_timeline("invalid-timeline.json", 10.2, 11.2)
        mapping = self.root / "incomplete-map.json"
        mapping.write_text(json.dumps(recording([(0, 10, "running"), (1.5, 11, "running")], 1.5)), encoding="utf-8")
        cases = [([], "--recording-map or explicit --race-start"),
                 (["--race-start", "nan"], "must be finite"),
                 (["--recording-map", str(mapping)], "not fully covered")]
        for i, (arguments, error) in enumerate(cases):
            target = self.root / f"invalid-{i}.mp4"
            result = subprocess.run([
                sys.executable, str(ROOT / "tools/export-vertical.py"), str(self.streaming), str(target),
                "--timeline", str(timeline), "--shot", "test-shot", *arguments,
            ], capture_output=True, text=True)
            with self.subTest(arguments=arguments):
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(error, result.stderr)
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
