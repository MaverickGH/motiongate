#!/usr/bin/env python3
"""Render two or three cuts of the same source beat in a single review folder."""
import argparse
from fractions import Fraction
from io import BytesIO
import json
import math
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFont

from render import probe

SCRIPTS = Path(__file__).resolve().parent


def frame_at(video, index):
    raw = subprocess.check_output([
        'ffmpeg','-v','error','-xerror','-i',str(video),
        '-vf',f'select=eq(n\\,{index}),scale=228:-2','-frames:v','1','-f','image2pipe','-c:v','png','-',
    ])
    with Image.open(BytesIO(raw)) as frame:
        return frame.convert('RGB')


def inspect(video):
    info = probe(video)
    picture = next(stream for stream in info['streams'] if stream['codec_type']=='video')
    audio = None
    if any(stream['codec_type']=='audio' for stream in info['streams']):
        audio = subprocess.check_output([
            'ffmpeg','-v','error','-xerror','-i',str(video),'-map','0:a:0',
            '-c:a','pcm_s16le','-f','hash','-hash','sha256','-',
        ],text=True).strip()
    return dict(width=picture['width'],height=picture['height'],fps=picture['avg_frame_rate'],
                frames=int(picture['nb_frames']),audio_hash=audio)


def contact_sheet(variants, indices, start, fps, target):
    frames = [[frame_at(variant['video'],i) for variant in variants] for i in indices]
    w,h = frames[0][0].size
    column,row = w+14,h+29
    sheet = Image.new('RGB',(len(variants)*column+14,len(indices)*row+59),'#10151d')
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.truetype(str(SCRIPTS.parent/'assets/ubuntu-700.ttf'),17)
    for j,variant in enumerate(variants):
        label = variant['label']
        while font.getlength(label)>w and len(label)>2:
            label = label.rstrip('…')[:-2]+'…'
        draw.text((14+j*column,15),label,font=font,fill='#fff9ed')
    for k,(index,items) in enumerate(zip(indices,frames)):
        y = 52+k*row
        draw.text((14,y-18),f'Source {start+index/fps:.2f}s',font=font,fill='#82c7c4')
        for j,frame in enumerate(items):
            sheet.paste(frame,(14+j*column,y))
    sheet.save(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input',required=True,type=Path)
    parser.add_argument('--mask',required=True,type=Path)
    parser.add_argument('--captions',type=Path)
    parser.add_argument('--config',type=Path)
    parser.add_argument('--variant',nargs=2,action='append',metavar=('LABEL','TIMELINE'),required=True)
    parser.add_argument('--start',required=True,type=float)
    parser.add_argument('--seconds',required=True,type=float)
    parser.add_argument('--width',default=540,type=int)
    parser.add_argument('--fps',default=30,type=int)
    parser.add_argument('--out',required=True,type=Path,help='New review folder')
    args = parser.parse_args()
    labels = [label.strip() for label,_ in args.variant]
    if not 2<=len(labels)<=3 or not all(labels) or len(labels)!=len(set(labels)):
        parser.error('Supply two or three uniquely labelled variants')
    if (not math.isfinite(args.start) or args.start<0 or not math.isfinite(args.seconds)
            or args.seconds<=0 or args.width<=0 or args.width%2 or args.fps<=0
            or round(args.seconds*args.fps)<1):
        parser.error('Use a valid source interval, positive FPS, and positive even width')
    if args.out.exists():
        parser.error('The review folder already exists')
    duration = float(probe(args.input)['format']['duration'])
    if args.start+args.seconds>duration+1e-6:
        parser.error('The requested interval exceeds the source duration')

    common = ['--input',str(args.input),'--mask',str(args.mask),'--start',str(args.start),
              '--limit',str(args.seconds),'--fps',str(args.fps),'--width',str(args.width)]
    for key in ('config','captions'):
        if getattr(args,key):
            common.extend([f'--{key}',str(getattr(args,key))])

    args.out.parent.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory(dir=args.out.parent,prefix='.motiongate-review-') as directory:
        review = Path(directory)/'review'
        review.mkdir()
        variants = []
        expected_frames = round(args.seconds*args.fps)
        for i,((_,timeline),label) in enumerate(zip(args.variant,labels)):
            video = review/f'variant-{i+1}.mp4'
            audit = video.with_suffix('.json')
            print(f'Rendering {label}',flush=True)
            subprocess.run([sys.executable,str(SCRIPTS/'reference_motion.py'),*common,
                            '--timeline',str(Path(timeline).resolve()),'--output',str(video),
                            '--audit',str(audit)],check=True)
            metadata = inspect(video)
            if metadata['frames']!=expected_frames or Fraction(metadata['fps'])!=args.fps:
                raise RuntimeError(f'Frame window mismatch for {label}: {metadata}')
            if variants and metadata!=variants[0]['media']:
                raise RuntimeError(f'Picture or audio does not match the other review clips for {label}')
            variants.append(dict(label=label,video=str(video),audit=audit.name,media=metadata))
        indices = sorted({round((expected_frames-1)*ratio) for ratio in (.12,.50,.86)})
        contact_sheet(variants,indices,args.start,args.fps,review/'contact.png')
        for variant in variants:
            variant['video'] = Path(variant['video']).name
        manifest = dict(source_start=args.start,source_seconds=args.seconds,
                        sample_frames=indices,variants=variants)
        (review/'comparison.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
        review.rename(args.out)
    print(f'Review clips and contact sheet: {args.out}')


if __name__=='__main__':
    main()
