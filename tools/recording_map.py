"""Map race-clock shots to timestamps actually recorded in a media file."""
from bisect import bisect_left, bisect_right
import math
from pathlib import Path

MAP_SCHEMA = "nitro-fury.recording-map.v1"
PHYSICS_TICK = 1 / 120
DURATION_TOLERANCE = 1.25
EPSILON = 1e-7
IDENTITY_FIELDS = ("gameVersion", "aiPolicyVersion", "trackId", "trackVersion", "seed")


def _finite(value, name):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("recording map " + name + " must be a finite number")
    try:
        result = float(value)
    except OverflowError as error:
        raise ValueError("recording map " + name + " must be a finite number") from error
    if not math.isfinite(result):
        raise ValueError("recording map " + name + " must be a finite number")
    return result


def validate_recording_map(data, *, filename=None, media_duration=None, metadata=None):
    if not isinstance(data, dict) or data.get("schema") != MAP_SCHEMA:
        raise ValueError("unsupported recording map schema")
    for name in ("file", "gameVersion", "aiPolicyVersion", "trackId"):
        if not isinstance(data.get(name), str) or not data[name].strip():
            raise ValueError("recording map is missing " + name)
    if filename is not None and Path(data["file"]).name != Path(filename).name:
        raise ValueError("recording map file does not match the input media filename")
    for name, minimum, maximum in (("trackVersion", 1, 2**31 - 1), ("seed", 0, 2**32 - 1)):
        if type(data.get(name)) is not int or not minimum <= data[name] <= maximum:
            raise ValueError("invalid recording map " + name)
    if metadata is not None:
        if not isinstance(metadata, dict):
            raise ValueError("timeline must contain race metadata for the recording map")
        for name in IDENTITY_FIELDS:
            if name not in metadata or metadata[name] != data[name]:
                raise ValueError("recording map and timeline disagree on " + name)
    duration = _finite(data.get("mediaDuration"), "mediaDuration")
    if duration <= 0:
        raise ValueError("recording map mediaDuration must be positive")
    if media_duration is not None:
        measured = _finite(media_duration, "measured media duration")
        if measured <= 0 or abs(duration - measured) > DURATION_TOLERANCE:
            raise ValueError("recording map duration differs from the recorded media by more than 1.25 seconds")
    source_frames = data.get("frames")
    if not isinstance(source_frames, list) or not source_frames:
        raise ValueError("recording map must contain recorded frames")
    frames = []
    for frame in source_frames:
        if not isinstance(frame, dict):
            raise ValueError("invalid recording map frame")
        media = _finite(frame.get("mediaTime"), "frame mediaTime")
        race = _finite(frame.get("raceTime"), "frame raceTime")
        if media < 0 or race < 0 or media > duration + EPSILON:
            raise ValueError("recording map frame is outside its recorded time range")
        if frame.get("phase") not in ("ready", "intro", "running", "finished"):
            raise ValueError("invalid recording map frame phase")
        if not frames and abs(media) > EPSILON:
            raise ValueError("recording map must start at mediaTime 0")
        if frames and (media < frames[-1]["mediaTime"] or race < frames[-1]["raceTime"]):
            raise ValueError("recording map clocks must be monotonic")
        value = {"mediaTime": media, "raceTime": race, "phase": frame["phase"]}
        if frames and media == frames[-1]["mediaTime"]:
            if race != frames[-1]["raceTime"]:
                raise ValueError("recording map has conflicting race times at one media timestamp")
            frames[-1] = value  # Same rendered instant; retain its latest phase.
        else:
            frames.append(value)
    frames[0]["mediaTime"] = 0.0
    return {**data, "mediaDuration": duration, "frames": frames}


def map_shot(data, race_start, race_end, *, media_duration=None):
    """Interpolate between recorded frames; never extrapolate an absent race range.

    A start on a constant race clock uses the last matching frame, skipping intro
    or pause time. An interior end uses the first match. An end at the last
    recorded race time includes the actual tail hold, bounded by the media file.
    """
    data = validate_recording_map(data, media_duration=media_duration)
    requested_start = _finite(race_start, "shot start")
    requested_end = _finite(race_end, "shot end")
    if requested_start < 0 or requested_end <= requested_start:
        raise ValueError("shot must have a positive race-time range")
    available_end = min(data["mediaDuration"], media_duration if media_duration is not None else data["mediaDuration"])
    # A valid wall-clock duration tolerance must not let us claim a race frame
    # that falls beyond the actual encoded file. No prediction past the last
    # available frame is used to extend coverage.
    frames = [frame for frame in data["frames"] if frame["mediaTime"] <= available_end + EPSILON]
    values = [frame["raceTime"] for frame in frames]
    lower, upper = values[0], values[-1]
    if requested_start < lower - PHYSICS_TICK - EPSILON or requested_end > upper + PHYSICS_TICK + EPSILON:
        raise ValueError(f"shot race range {requested_start:.6f}–{requested_end:.6f} is not fully covered by the recording ({lower:.6f}–{upper:.6f})")
    start_race, end_race = max(lower, requested_start), min(upper, requested_end)
    if end_race <= start_race:
        raise ValueError("shot has no recorded race-time range")

    def at(target, last_equal):
        left, right = bisect_left(values, target - EPSILON), bisect_right(values, target + EPSILON)
        if left < right:
            return frames[right - 1 if last_equal else left]["mediaTime"]
        high = bisect_right(values, target)
        if high == 0 or high >= len(frames):
            raise ValueError("shot timestamp is outside the recorded frame range")
        a, b = frames[high - 1], frames[high]
        ratio = (target - a["raceTime"]) / (b["raceTime"] - a["raceTime"])
        return a["mediaTime"] + ratio * (b["mediaTime"] - a["mediaTime"])

    start = at(start_race, True)
    first_end = at(end_race, False)
    end = available_end if abs(end_race - upper) <= EPSILON else first_end
    if end <= start or start < 0 or end > available_end + EPSILON:
        raise ValueError("shot does not have a positive interval in the recorded file")
    return {"method": "recorded-frame-interpolation", "start": start, "end": end,
            "requestedRaceStart": requested_start, "requestedRaceEnd": requested_end,
            "raceStart": start_race, "raceEnd": end_race,
            "coveredRaceStart": lower, "coveredRaceEnd": upper,
            "startPlateauSkippedSeconds": max(0, start - at(start_race, False)),
            "endHoldSeconds": max(0, end - first_end)}
