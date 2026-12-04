#!/usr/bin/env python3
"""Inspect actual browser recordings and produce portable H.264/AAC previews."""
import array
import json
import math
from pathlib import Path
import subprocess
import sys
from media_probe import av_packet_alignment, duration_info, probe
from recording_map import map_shot, validate_recording_map
from verify_tail import audit_tail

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

report = {'source':'actual browser MediaRecorder output, shared game audio mix', 'files': [], 'limits':['Software WebGL rendering is not a real-device FPS measurement.', 'Signal and decode checks do not replace listening on the target phone or headphones.', 'Packet timing cannot identify the depicted race time; inspect the final decoded video frame.']}
sample_paths = sorted(root.glob('sample-*.webm'))
if len(sample_paths) != 6:
    raise RuntimeError('Expected three landscape/portrait clip pairs; found ' + str(len(sample_paths)))
live_paths = [root/name for name in ('live-seed3-landscape.webm','live-seed3-portrait.webm') if (root/name).is_file()]
if len(live_paths) == 1:
    raise RuntimeError('The live race recording must contain both landscape and portrait outputs')
paths = sample_paths + live_paths
timeline_path = root/'sample-timeline.json'
timeline = json.loads(timeline_path.read_text(encoding='utf-8'))
producer_report = json.loads((root/'producer-browser-report.json').read_text(encoding='utf-8'))
if not isinstance(timeline.get('metadata'), dict):
    raise RuntimeError('sample timeline is missing race metadata')
for path in paths:
    info = probe(path)
    video = next(s for s in info['streams'] if s['codec_type']=='video')
    sound = next(s for s in info['streams'] if s['codec_type']=='audio')
    expected = (1080,1920) if 'portrait' in path.name else (1920,1080)
    if (video['width'],video['height']) != expected:
        raise RuntimeError('incorrect dimensions '+str(path))
    timing = duration_info(path, info, force_packets=True)
    duration = timing['seconds']
    alignment = av_packet_alignment(timing, video['index'], sound['index'])
    if not alignment['withinTolerance']:
        message = ('video/audio packet endpoint mismatch '+str(path)
                   +' start='+str(alignment['startDifferenceSeconds'])
                   +' end='+str(alignment['endDifferenceSeconds'])
                   +' limit='+str(alignment['toleranceSeconds']))
        report.update(status='failed', error=message)
        report['files'].append({'file':path.name, 'durationMeasurement':timing, 'avPacketAlignment':alignment, 'verified':False})
        (root/'media-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
        raise RuntimeError(message)
    signal = audio_measure(path)
    if signal['peak'] <= .001 or signal['clippedSamples']:
        raise RuntimeError('silent or digitally clipped captured audio '+str(path)+' '+str(signal))
    delta = abs((alignment['audio']['end']-alignment['audio']['start'])-signal['seconds'])
    if delta > 1.25:
        raise RuntimeError('audio packet/decoded duration mismatch '+str(path)+' '+str(delta))
    recording_path = path.with_name(path.stem+'-recording-map.json')
    recording = validate_recording_map(json.loads(recording_path.read_text(encoding='utf-8')), filename=path.name, media_duration=duration, metadata=timeline['metadata'])
    normalization = recording.get('tailNormalization', {})
    tail_audit = None
    if normalization.get('status') == 'trimmed':
        tail_audit = audit_tail(root/'raw-native'/path.name, path, normalization, video['index'], sound['index'])
    is_live = path.name.startswith('live-seed3-')
    kind = 'live-race' if is_live else path.stem.split('-')[1]
    if is_live:
        shot_id = None
        mapped_shot = map_shot(recording, timeline.get('startTime',0), timeline['duration'], media_duration=duration)
    else:
        clip = next((clip for clip in producer_report.get('clips', []) if clip.get('kind') == kind), None)
        if not clip or not isinstance(clip.get('shot'), dict):
            raise RuntimeError('missing producer shot for '+path.name)
        shot_id = clip['shot']['id']
        mapped_shot = map_shot(recording, clip['shot']['start'], clip['shot']['end'], media_duration=duration)
    output = path.with_suffix('.mp4')
    subprocess.run(['ffmpeg','-v','error','-y','-i',str(path),'-map','0:v:0','-map','0:a:0','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-r','30','-c:a','aac','-b:a','192k','-movflags','+faststart',str(output)],check=True)
    converted = probe(output)
    report['files'].append({'file':path.name,'kind':kind,'portableFile':output.name,'width':video['width'],'height':video['height'],'sourceVideo':video['codec_name'],'sourceAudio':sound['codec_name'],'duration':duration,'durationMeasurement':timing,'avPacketAlignment':alignment,'audioPacketDecodedDurationDifference':delta,'signal':signal,'portableDuration':duration_info(output,converted)['seconds'],'recordingMap':{'file':recording_path.name,'frames':len(recording['frames']),'mediaDuration':recording['mediaDuration'],'durationDifference':abs(recording['mediaDuration']-duration),'shotId':shot_id,'mappedShot':mapped_shot,'validated':True},'decoded':True,'verified':True,'tailNormalization':normalization,'tailAudit':tail_audit})
    print('VERIFIED',path.name,round(duration,3),signal['peakDBFS'],'dBFS')
# A tested post-production path for a SimVerse master, using an actual fork clip.
master = root/'sample-junction-landscape.webm'
vertical = root/'sample-junction-postproduction-1080x1920.mp4'
junction = next(clip for clip in producer_report['clips'] if clip['kind'] == 'junction')
junction_map = root/'sample-junction-landscape-recording-map.json'
converted = subprocess.run([sys.executable,'tools/export-vertical.py',str(master),str(vertical),'--layout','wide','--timeline',str(timeline_path),'--shot',junction['shot']['id'],'--recording-map',str(junction_map),'--caption','ทางหลักหรือทางลัด ใครออกมาเร็วกว่า?','--overwrite'],check=True,capture_output=True,text=True)
export_report = json.loads(converted.stdout)
report['postproduction']={'source':master.name,'output':vertical.name,'layout':'wide','keepsBothRoutes':True,'timeline':timeline_path.name,'shotId':junction['shot']['id'],'recordingMap':junction_map.name,'export':export_report,'probe':probe(vertical)}
for path in sorted((root/'presentation').glob('*.webm')):
    report.setdefault('audioProbes',[]).append({'file':str(path.relative_to(root)),'signal':audio_measure(path),'probe':probe(path)})
report['status'] = 'passed'
(root/'media-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
