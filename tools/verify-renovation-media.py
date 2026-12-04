"""Decode the actual producer captures; do not synthesize a smoother frame rate."""
import json
import pathlib
import subprocess
import sys

folder = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'artifacts/renovation')
report = []
def timestamps(path):
    result = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0',
                        '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', str(path)]))
    return [float(frame['best_effort_timestamp_time']) for frame in result['frames']]

for name, dimensions in [('before-opening-landscape', (1920, 1080)),
                         ('after-opening-landscape', (1920, 1080)),
                         ('after-opening-portrait', (1080, 1920))]:
    source = folder / (name + '.webm')
    probe = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams',
                                                '-show_format', '-of', 'json', str(source)]))
    video = next(s for s in probe['streams'] if s['codec_type'] == 'video')
    audio = next(s for s in probe['streams'] if s['codec_type'] == 'audio')
    assert (video['width'], video['height']) == dimensions, name
    assert float(probe['format']['duration']) > 10, name
    subprocess.run(['ffmpeg', '-v', 'error', '-i', str(source), '-f', 'null', '-'], check=True)
    target = source.with_suffix('.mp4')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(source), '-map', '0:v:0',
                    '-map', '0:a:0', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20',
                    '-fps_mode', 'passthrough', '-enc_time_base', '1:1000',
                    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k',
                    '-movflags', '+faststart', str(target)], check=True)
    original_pts, converted_pts = timestamps(source), timestamps(target)
    assert len(original_pts) == len(converted_pts) and len(original_pts) > 5, name
    cadence_error = max(abs((a-original_pts[0])-(b-converted_pts[0])) for a, b in zip(original_pts, converted_pts))
    assert cadence_error <= .00101, (name, cadence_error)
    report.append({'source': source.name, 'mp4': target.name, 'dimensions': dimensions,
                   'duration': float(probe['format']['duration']), 'sourceVideoCodec': video['codec_name'],
                   'sourceAudioCodec': audio['codec_name'], 'fullDecode': 'pass',
                   'decodedVideoFrames': len(original_pts), 'maximumRelativeTimestampErrorSeconds': cadence_error,
                   'firstFrameShiftSeconds': converted_pts[0]-original_pts[0],
                   'frameRateConversion': 'passthrough; decoded frame count and relative timestamp cadence verified'})
(folder / 'media-verification.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report, indent=2))
