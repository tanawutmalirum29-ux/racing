#!/usr/bin/env python3
"""Inspect actual browser recordings and produce portable H.264/AAC previews."""
import array
import json
import math
from pathlib import Path
import subprocess
import sys
from media_probe import duration_info, probe

root = Path(sys.argv[1] if len(sys.argv) > 1 else 'artifacts')

def audio_measure(path):
    pcm = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-vn', '-ac', '2', '-ar', '48000', '-f', 'f32le', '-'])
    samples = array.array('f'); samples.frombytes(pcm)
    if not samples:
        raise RuntimeError('recording has no decoded audio samples: ' + str(path))
    peak = max(abs(x) for x in samples)
    power = sum(x*x for x in samples) / len(samples)
    rms = math.sqrt(power)
    return {'sampleRate': 48000, 'channels': 2, 'samples': len(samples), 'seconds': len(samples)/96000, 'peak': peak, 'peakDBFS': 20*math.log10(max(peak, 1e-12)), 'rmsDBFS': 20*math.log10(max(rms, 1e-12)), 'clippedSamples': sum(abs(x)>=.999 for x in samples), 'stereoDifferenceRMS': math.sqrt(sum((samples[i]-samples[i+1])**2 for i in range(0,len(samples)-1,2))/max(1,len(samples)//2))}

report = {'source':'actual browser MediaRecorder output, shared game audio mix', 'files': [], 'limits':['Software WebGL rendering is not a real-device FPS measurement.', 'Signal and decode checks do not replace listening on the target phone or headphones.']}
paths = sorted(root.glob('sample-*.webm'))
if len(paths) != 6:
    raise RuntimeError('Expected three landscape/portrait clip pairs; found ' + str(len(paths)))
for path in paths:
    info = probe(path)
    video = next(s for s in info['streams'] if s['codec_type']=='video')
    sound = next(s for s in info['streams'] if s['codec_type']=='audio')
    expected = (1080,1920) if 'portrait' in path.name else (1920,1080)
    if (video['width'],video['height']) != expected:
        raise RuntimeError('incorrect dimensions '+str(path))
    signal = audio_measure(path)
    if signal['peak'] <= .001 or signal['clippedSamples']:
        raise RuntimeError('silent or digitally clipped captured audio '+str(path)+' '+str(signal))
    timing = duration_info(path, info)
    duration = timing['seconds']
    delta = abs(duration-signal['seconds'])
    if delta > 1.25:
        raise RuntimeError('video/audio duration mismatch '+str(path)+' '+str(delta))
    output = path.with_suffix('.mp4')
    subprocess.run(['ffmpeg','-v','error','-y','-i',str(path),'-map','0:v:0','-map','0:a:0','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-r','30','-c:a','aac','-b:a','192k','-movflags','+faststart',str(output)],check=True)
    converted = probe(output)
    report['files'].append({'file':path.name,'portableFile':output.name,'width':video['width'],'height':video['height'],'sourceVideo':video['codec_name'],'sourceAudio':sound['codec_name'],'duration':duration,'durationMeasurement':timing,'audioDurationDifference':delta,'signal':signal,'portableDuration':duration_info(output,converted)['seconds'],'decoded':True})
    print('VERIFIED',path.name,round(duration,3),signal['peakDBFS'],'dBFS')
# A tested post-production path for a SimVerse master, using an actual fork clip.
master = root/'sample-junction-landscape.mp4'
vertical = root/'sample-junction-postproduction-1080x1920.mp4'
subprocess.run([sys.executable,'tools/export-vertical.py',str(master),str(vertical),'--layout','wide','--end','6','--caption','ทางหลักหรือทางลัด ใครออกมาเร็วกว่า?','--overwrite'],check=True)
report['postproduction']={'source':master.name,'output':vertical.name,'layout':'wide','keepsBothRoutes':True,'probe':probe(vertical)}
for path in sorted((root/'presentation').glob('*.webm')):
    report.setdefault('audioProbes',[]).append({'file':str(path.relative_to(root)),'signal':audio_measure(path),'probe':probe(path)})
(root/'media-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
