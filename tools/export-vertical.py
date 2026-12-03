#!/usr/bin/env python3
"""Convert an actual Nitro Fury landscape master to a 1080x1920 H.264/AAC clip.

Uses argv, never a shell. The default wide layout keeps every pixel of the race
view. Follow is an explicit centre crop for shots already framed for portrait.
"""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from media_probe import duration_info, probe


def filter_path(path):
    # FFmpeg's filter parser, not the shell, consumes this quoting layer.
    return str(path).replace("\\", "/").replace(":", "\\:").replace("'", "'\\''")


def subtitle_text(text):
    # Prevent subtitle override codes while retaining user-written line breaks.
    return text.replace("\\", "＼").replace("{", "｛").replace("}", "｝").replace("\n", "\\N")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="1920x1080 master with its recorded audio")
    parser.add_argument("output", type=Path, help="output .mp4 (1080x1920)")
    parser.add_argument("--layout", choices=["wide", "follow"], default="wide")
    parser.add_argument("--start", type=float, default=0, help="start time in the master, seconds")
    parser.add_argument("--end", type=float, help="end time in the master, seconds")
    parser.add_argument("--timeline", type=Path, help="JSON timeline downloaded from the producer")
    parser.add_argument("--shot", help="shot ID from the timeline, e.g. shot-12")
    parser.add_argument("--race-start", type=float, default=0, help="master timestamp corresponding to race time zero")
    parser.add_argument("--title", default="NITRO FURY")
    parser.add_argument("--caption", default="")
    parser.add_argument("--font", type=Path, help="font containing your title/caption characters")
    parser.add_argument("--fps", type=int, choices=[30, 60], default=30)
    parser.add_argument("--crf", type=int, default=19)
    parser.add_argument("--overwrite", action="store_true")
    args = parser.parse_args(argv)
    for command in ["ffmpeg", "ffprobe"]:
        if not shutil.which(command):
            parser.error(f"{command} is required")
    if not args.input.is_file() or args.input.resolve() == args.output.resolve():
        parser.error("input must exist and output must be a different file")
    if args.output.suffix.lower() != ".mp4":
        parser.error("output must end in .mp4")
    if args.output.exists() and not args.overwrite:
        parser.error("output exists; select another name or add --overwrite")
    if not 10 <= args.crf <= 35 or args.start < 0 or args.race_start < 0:
        parser.error("invalid CRF or negative start time")
    if args.shot:
        if not args.timeline:
            parser.error("--shot requires --timeline")
        timeline = json.loads(args.timeline.read_text(encoding="utf-8"))
        shot = next((s for s in timeline.get("shots", []) if s.get("id") == args.shot), None)
        if shot is None:
            parser.error("shot not found in timeline")
        args.start = float(shot["start"]) + args.race_start
        args.end = float(shot["end"]) + args.race_start
        if not args.caption:
            args.caption = str(shot.get("title", ""))
    info = probe(args.input)
    video = next((s for s in info["streams"] if s.get("codec_type") == "video"), None)
    audio = next((s for s in info["streams"] if s.get("codec_type") == "audio"), None)
    if not video or not audio:
        parser.error("master must contain both video and recorded audio")
    timing = duration_info(args.input, info)
    duration = timing["seconds"]
    end = min(args.end if args.end is not None else duration, duration)
    if not args.start < end:
        parser.error("clip must have a positive duration within the master")
    if max(len(args.title), len(args.caption)) > 110:
        parser.error("keep title and caption under 111 characters; insert line breaks for long captions")
    font = args.font
    if not font:
        for candidate in ["/usr/share/fonts/truetype/noto/NotoSansThai-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]:
            if Path(candidate).is_file():
                font = Path(candidate)
                break
    if font and not font.is_file():
        parser.error("font file does not exist")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="nitro-export-") as directory:
        subtitle_path = Path(directory) / "titles.ass"
        # libass chooses fallback glyphs for mixed Thai/Latin names. A single
        # drawtext fontfile cannot do this (Noto Sans Thai lacks Latin glyphs).
        subtitle_path.write_text("\n".join([
            "[Script Info]", "ScriptType: v4.00+", "PlayResX: 1080", "PlayResY: 1920", "WrapStyle: 0", "ScaledBorderAndShadow: yes", "",
            "[V4+ Styles]", "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
            "Style: Title,Noto Sans Thai,58,&H00FFFFFF,&H00FFFFFF,&H00221309,&H00221309,1,0,0,0,100,100,0,0,3,15,0,8,80,80,210,1",
            "Style: Caption,Noto Sans Thai,45,&H00FFE47E,&H00FFE47E,&H00221309,&H00221309,1,0,0,0,100,100,0,0,3,12,0,8,80,80,1330,1", "",
            "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
            "Dialogue: 0,0:00:00.00,9:59:59.99,Title,,0,0,0,," + subtitle_text(args.title),
            "Dialogue: 0,0:00:00.00,9:59:59.99,Caption,,0,0,0,," + subtitle_text(args.caption),
        ]), encoding="utf-8")
        if args.layout == "wide":
            # Full-width 16:9 view plus a dark vertical canvas, without cropping
            # opponents at a fork. The master HUD is preserved inside the view.
            graph = "[0:v]scale=1080:-2:flags=lanczos,pad=1080:1920:0:(oh-ih)/2:color=0x091322,setsar=1[base]"
        else:
            graph = "[0:v]crop=ih*9/16:ih:(iw-ow)/2:0,scale=1080:1920:flags=lanczos,setsar=1[base]"
        font_arg = f":fontsdir='{filter_path(font.parent)}'" if font else ""
        graph += f";[base]subtitles=filename='{filter_path(subtitle_path)}'{font_arg}[v]"
        command = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y" if args.overwrite else "-n", "-ss", str(args.start), "-i", str(args.input), "-t", str(end - args.start), "-filter_complex", graph, "-map", "[v]", "-map", "0:a:0", "-c:v", "libx264", "-preset", "medium", "-crf", str(args.crf), "-pix_fmt", "yuv420p", "-r", str(args.fps), "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(args.output)]
        subprocess.run(command, check=True)
    output_info = probe(args.output)
    output_video = next(s for s in output_info["streams"] if s.get("codec_type") == "video")
    output_audio = next(s for s in output_info["streams"] if s.get("codec_type") == "audio")
    if (output_video["width"], output_video["height"]) != (1080, 1920):
        raise RuntimeError("unexpected export dimensions")
    print(json.dumps({"file": str(args.output), "width": 1080, "height": 1920, "video": output_video["codec_name"], "audio": output_audio["codec_name"], "duration": duration_info(args.output, output_info)["seconds"], "layout": args.layout, "sourceStart": args.start, "sourceEnd": end, "sourceTiming": timing}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f"Export failed: {error}", file=sys.stderr)
        raise SystemExit(1)
