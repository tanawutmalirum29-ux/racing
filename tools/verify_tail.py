"""Verify browser normalization without changing the original acceptance gate."""
import array
import json
import math
import subprocess

def packets(path):
    data = subprocess.check_output(['ffprobe','-v','error','-show_packets','-show_entries',
        'packet=stream_index,pts_time,duration_time,data_hash','-show_data_hash','sha256','-of','json',str(path)])
    return json.loads(data)['packets']

def stream_packets(data,index):
    return [(p['pts_time'],p.get('data_hash')) for p in data if p['stream_index']==index]

def audit_tail(source, output, receipt, video_index, audio_index):
    original, final = packets(source), packets(output)
    ov, fv = stream_packets(original,video_index), stream_packets(final,video_index)
    oa, fa = stream_packets(original,audio_index), stream_packets(final,audio_index)
    if not ov or ov!=fv or not fa or fa!=oa[:len(fa)]:
        raise RuntimeError('tail normalization changed video or retained audio packets')
    removed=len(oa)-len(fa)
    if removed<=0 or removed!=receipt['removedPackets']:
        raise RuntimeError('tail normalization removed an unexpected packet count')
    first=float(oa[len(fa)][0])
    if abs(first-receipt['firstRemovedTimestamp'])>.1 or first<receipt['mutedAt']+.4:
        raise RuntimeError('tail normalization crossed the muted boundary')
    pcm=array.array('f')
    pcm.frombytes(subprocess.check_output(['ffmpeg','-v','error','-ss',str(max(0,first-.1)),'-i',str(source),'-vn','-f','f32le','-']))
    peak=max((abs(x) for x in pcm),default=math.inf)
    if not math.isfinite(peak) or peak>.001:
        raise RuntimeError('removed source suffix is not silent: '+str(peak))
    return {'videoPacketsIdentical':len(ov),'retainedAudioPacketsIdentical':len(fa),'removedSilentAudioPackets':removed,'removedSuffixPeak':peak,'nativeSource':str(source.name)}
