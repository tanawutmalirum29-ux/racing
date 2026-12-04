"""Probe recorded media, including streaming WebM without a duration header."""
import json
import math
import subprocess


def probe(path):
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
        check=True, capture_output=True, text=True,
    )
    return json.loads(result.stdout)


def _number(value):
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def duration_info(path, info=None, *, force_packets=False):
    """Return a measured duration and its source, never inventing a frame rate.

    MediaRecorder commonly emits an unseekable WebM whose header has no duration.
    In that case read the recorded packet timestamps. The span includes codec
    delay/padding when present; decoded audio is checked separately by the caller.
    A packet without an explicit duration contributes only its recorded timestamp.
    """
    info = probe(path) if info is None else info
    duration = _number(info.get("format", {}).get("duration"))
    if not force_packets and duration is not None and duration > 0:
        return {"seconds": duration, "source": "container-header"}
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_packets", "-show_entries",
         "packet=stream_index,pts_time,dts_time,duration_time", "-of", "json", str(path)],
        check=True, capture_output=True, text=True,
    )
    streams = {}
    types = {stream.get("index"): stream.get("codec_type") for stream in info.get("streams", [])}
    for packet in json.loads(result.stdout).get("packets", []):
        timestamp = _number(packet.get("pts_time"))
        if timestamp is None:
            timestamp = _number(packet.get("dts_time"))
        if timestamp is None:
            continue
        packet_duration = _number(packet.get("duration_time"))
        end = timestamp + max(0, packet_duration if packet_duration is not None else 0)
        index = packet.get("stream_index")
        has_duration = packet_duration is not None and packet_duration > 0
        stream = streams.setdefault(index, {
            "index": index, "codecType": types.get(index), "start": timestamp, "end": end, "packets": 0,
            "lastPacketTimestamp": timestamp, "lastPacketDuration": packet_duration,
            "lastPacketDurationKnown": has_duration, "endIncludesPacketDuration": has_duration,
            "packetsWithoutDuration": 0,
        })
        stream["start"] = min(stream["start"], timestamp)
        if end >= stream["end"]:
            stream["end"] = end
            stream["endIncludesPacketDuration"] = has_duration
        if timestamp >= stream["lastPacketTimestamp"]:
            stream["lastPacketTimestamp"] = timestamp
            stream["lastPacketDuration"] = packet_duration
            stream["lastPacketDurationKnown"] = has_duration
        stream["packets"] += 1
        stream["packetsWithoutDuration"] += not has_duration
    if not streams:
        raise ValueError("recording has no usable packet timestamps: " + str(path))
    start = min(stream["start"] for stream in streams.values())
    end = max(stream["end"] for stream in streams.values())
    if end <= start:
        raise ValueError("recording has no positive measured duration: " + str(path))
    return {"seconds": end - start, "source": "packet-timestamps", "start": start, "end": end,
            "streams": list(streams.values())}


def av_packet_alignment(timing, video_index, audio_index, *, tolerance=1.25):
    """Compare the two recorded streams, never the aggregate duration to itself.

    A WebM video packet may omit its duration. Its timestamp is still evidence of
    a delivered frame, but does not establish how long that frame was held or
    which race state it contains. Preserve that uncertainty in the report.
    """
    if timing.get("source") != "packet-timestamps":
        raise ValueError("A/V alignment requires actual per-stream packet timestamps")
    if not isinstance(tolerance, (int, float)) or not math.isfinite(tolerance) or tolerance < 0:
        raise ValueError("A/V alignment tolerance must be finite and nonnegative")
    streams = {stream["index"]: stream for stream in timing.get("streams", [])}
    if video_index == audio_index or video_index not in streams or audio_index not in streams:
        raise ValueError("A/V alignment requires distinct recorded video and audio streams")
    video, audio = streams[video_index], streams[audio_index]
    start_delta = abs(video["start"] - audio["start"])
    end_delta = abs(video["end"] - audio["end"])
    uncertain_hold = not video.get("endIncludesPacketDuration", False)
    return {
        "source": "per-stream-packet-timestamps", "video": dict(video), "audio": dict(audio),
        "startDifferenceSeconds": start_delta, "endDifferenceSeconds": end_delta,
        "toleranceSeconds": tolerance, "withinTolerance": max(start_delta, end_delta) <= tolerance,
        "videoLastFrameHoldUncertain": uncertain_hold,
        "limitations": (["Final video packet has no explicit duration; last-frame hold is unknown."] if uncertain_hold else [])
        + ["Packet timing does not identify the depicted race time; inspect the final decoded video frame."],
    }
