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
    for packet in json.loads(result.stdout).get("packets", []):
        timestamp = _number(packet.get("pts_time"))
        if timestamp is None:
            timestamp = _number(packet.get("dts_time"))
        if timestamp is None:
            continue
        packet_duration = _number(packet.get("duration_time"))
        end = timestamp + max(0, packet_duration if packet_duration is not None else 0)
        index = packet.get("stream_index")
        stream = streams.setdefault(index, {"index": index, "start": timestamp, "end": end, "packets": 0})
        stream["start"] = min(stream["start"], timestamp)
        stream["end"] = max(stream["end"], end)
        stream["packets"] += 1
    if not streams:
        raise ValueError("recording has no usable packet timestamps: " + str(path))
    start = min(stream["start"] for stream in streams.values())
    end = max(stream["end"] for stream in streams.values())
    if end <= start:
        raise ValueError("recording has no positive measured duration: " + str(path))
    return {"seconds": end - start, "source": "packet-timestamps", "start": start, "end": end,
            "streams": list(streams.values())}
