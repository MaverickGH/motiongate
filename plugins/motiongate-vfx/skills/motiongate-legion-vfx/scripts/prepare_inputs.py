#!/usr/bin/env python3
"""Inspect a local recording and extract its speech track for Whisper."""
import argparse
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from render import probe


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input',type=Path)
    parser.add_argument('--out',required=True,type=Path,help='New directory for speech.wav and source.json')
    parser.add_argument('--audio-track',type=int,default=0,help='Zero-based audio track index')
    args = parser.parse_args()
    if args.out.exists():
        parser.error('The output folder already exists')
    if args.audio_track < 0:
        parser.error('Audio track index cannot be negative')

    metadata = probe(args.input)
    streams = metadata['streams']
    picture = next((s for s in streams
                    if s['codec_type']=='video' and not s.get('disposition',{}).get('attached_pic')),None)
    audio = [s for s in streams if s['codec_type']=='audio']
    if picture is None or args.audio_track >= len(audio):
        parser.error('Source needs a video stream and the selected audio track')
    speech = audio[args.audio_track]
    duration = float(metadata['format']['duration'])
    width,height = picture['width'],picture['height']
    rotation = next((r['rotation'] for r in picture.get('side_data_list',[]) if 'rotation' in r),0)
    display_width,display_height = (height,width) if abs(rotation)%180==90 else (width,height)
    source_zero = float(metadata['format'].get('start_time',0))
    audio_offset = float(speech.get('start_time',source_zero))-source_zero
    video_offset = float(picture.get('start_time',source_zero))-source_zero
    report = {
        'source': args.input.name,
        'duration_seconds': duration,
        'encoded_size': [width,height],
        'display_size': [display_width,display_height],
        'rotation_degrees': rotation,
        'average_frame_rate': picture.get('avg_frame_rate'),
        'video_offset_seconds': video_offset,
        'audio_track': args.audio_track,
        'audio_offset_seconds': audio_offset,
        'whisper_audio': 'speech.wav',
    }

    args.out.parent.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory(dir=args.out.parent,prefix='.motiongate-input-') as folder:
        ready = Path(folder)/'inputs'
        ready.mkdir()
        subprocess.run([
            'ffmpeg','-v','error','-xerror','-nostdin','-i',str(args.input),
            '-map',f'0:a:{args.audio_track}','-af','aresample=async=1:first_pts=0',
            '-ac','1','-ar','16000','-c:a','pcm_s16le',str(ready/'speech.wav'),
        ],check=True)
        (ready/'source.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
        ready.rename(args.out)
    print(f'Whisper input and source metadata: {args.out}')


if __name__=='__main__':
    main()
