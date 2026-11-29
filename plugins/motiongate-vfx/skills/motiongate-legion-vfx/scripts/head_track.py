#!/usr/bin/env python3
"""Estimate one talking-head box per frame from a local face model and matte."""
import argparse
from contextlib import ExitStack
import json
from pathlib import Path
import subprocess

import mediapipe as mp
import numpy as np

WIDTH, HEIGHT = 360, 640


def frames(stack, path, fps, pixel_format):
    process = stack.enter_context(subprocess.Popen([
        'ffmpeg', '-v', 'error', '-i', str(path), '-an',
        '-vf', f'scale={WIDTH}:{HEIGHT},fps={fps}', '-f', 'rawvideo',
        '-pix_fmt', pixel_format, 'pipe:1'
    ], stdout=subprocess.PIPE))
    # Close the pipe before waiting if another decoder or the detector fails.
    stack.callback(process.stdout.close)
    return process


def estimate(detection, mask):
    box = detection.bounding_box
    x, y, w, h = box.origin_x, box.origin_y, box.width, box.height
    if w <= 0 or h <= 0:
        return None
    left, right = max(0, round(x+.14*w)), min(WIDTH, round(x+.86*w))
    first, last = max(0, round(y-.75*h)), min(HEIGHT, round(y+.15*h))
    scalp = y-.25*h
    if right > left and last-first >= 3:
        density = (mask[first:last, left:right] > 135).mean(axis=1)
        hits = np.flatnonzero((density[:-2] > .3) & (density[1:-1] > .3) & (density[2:] > .3))
        if len(hits):
            scalp = min(y, first+int(hits[0]))
    def normalized(bounds):
        return [round(value / limit, 5) for value, limit in zip(bounds, (WIDTH, HEIGHT)*2)]
    return {'face': normalized((x,y,x+w,y+h)),
            'head': normalized((x-.09*w,scalp,x+1.09*w,y+1.08*h))}


def scan(source, matte, model, fps):
    vision = mp.tasks.vision
    options = vision.FaceDetectorOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(model)),
        running_mode=vision.RunningMode.VIDEO, min_detection_confidence=.52)
    rows = []
    with ExitStack() as stack:
        video = frames(stack, source, fps, 'rgb24')
        masks = frames(stack, matte, fps, 'gray')
        detector = stack.enter_context(vision.FaceDetector.create_from_options(options))
        while raw := video.stdout.read(WIDTH*HEIGHT*3):
            mask = masks.stdout.read(WIDTH*HEIGHT)
            if len(raw) != WIDTH*HEIGHT*3 or len(mask) != WIDTH*HEIGHT:
                raise RuntimeError(f'Incomplete video/matte frame {len(rows)}')
            image = np.frombuffer(raw, dtype=np.uint8).reshape(HEIGHT,WIDTH,3).copy()
            found = detector.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=image),
                                              round(len(rows)*1000/fps)).detections
            largest = max(found, key=lambda d:d.bounding_box.width*d.bounding_box.height, default=None)
            rows.append(estimate(largest,np.frombuffer(mask,dtype=np.uint8).reshape(HEIGHT,WIDTH)) if largest else None)
        if masks.stdout.read(1) or video.wait() or masks.wait() or not rows:
            raise RuntimeError('Video and matte must decode the same nonempty frame interval')
    return {'fps':fps,'frames':rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('input','mask','model','output'):
        parser.add_argument(f'--{arg}', type=Path, required=True)
    parser.add_argument('--fps', type=int, default=30, choices=range(1,61), metavar='1–60')
    args = parser.parse_args()
    track = scan(args.input,args.mask,args.model,args.fps)
    args.output.write_text(json.dumps(track))
    print(f'{sum(row is not None for row in track["frames"])}/{len(track["frames"])} frames tracked')


if __name__ == '__main__':
    main()
