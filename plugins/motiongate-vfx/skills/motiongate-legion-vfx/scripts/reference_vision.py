"""Local suggestions from a low-resolution frame stream. Geometry, not content recognition."""
import json
import math
import subprocess
import sys

import numpy as np

try:
    import cv2
except ImportError:
    cv2 = None

RATE = 12


def frame_data(path, demuxer, width, height, duration):
    args = ['ffmpeg', '-v', 'error', '-nostdin', '-threads', '2', '-protocol_whitelist', 'file,pipe',
            '-f', demuxer, '-noautorotate', '-i', path, '-t', str(duration), '-map', '0:V:0',
            '-vf', f'fps={RATE},scale={width}:{height}', '-an', '-pix_fmt', 'gray', '-f', 'rawvideo', '-']
    data = subprocess.run(args, check=True, capture_output=True).stdout
    return np.frombuffer(data, dtype=np.uint8).reshape(-1, height, width)


def dips(frames):
    dark = (frames <= 28).mean(axis=(1, 2)) > .84
    light = (frames >= 225).mean(axis=(1, 2)) > .84
    for kind, mask in [('dip-dark', dark), ('dip-light', light)]:
        boundaries = np.flatnonzero(np.diff(np.r_[False, mask, False]))
        for first, end in boundaries.reshape(-1, 2):
            if first < 2 or end > len(frames) - 2 or end - first > RATE:
                continue
            before, after = frames[first-2], frames[end+1]
            if min(before.std(), after.std()) < 14:
                continue
            lead = first-1
            tail = end+1
            # Keep the fade duration close to its observed near-solid interval.
            yield {'kind': kind, 'start': lead/RATE, 'end': tail/RATE,
                   'confidence': .9 if end-first > 1 else .72}


def step_scale(before, after):
    height, width = before.shape
    features = cv2.goodFeaturesToTrack(before, 120, .012, 5)
    if features is None or len(features) < 16:
        return None
    new, valid, _ = cv2.calcOpticalFlowPyrLK(before, after, features, None)
    if new is None:
        return None
    backward, back_valid, _ = cv2.calcOpticalFlowPyrLK(after, before, new, None)
    if backward is None:
        return None
    ok = valid.ravel().astype(bool) & back_valid.ravel().astype(bool) & (
        np.linalg.norm((backward-features).reshape(-1, 2), axis=1) < 1.25)
    a, b = features.reshape(-1,2)[ok], new.reshape(-1,2)[ok]
    if len(a) < 14:
        return None
    matrix, inliers = cv2.estimateAffinePartial2D(a, b, method=cv2.RANSAC, ransacReprojThreshold=1.4)
    if matrix is None or inliers is None:
        return None
    pts = a[inliers.ravel() == 1]
    ratio = len(pts)/len(features)
    if len(pts) < 14 or ratio < .34 or np.ptp(pts[:,0]) < width*.61 or np.ptp(pts[:,1]) < height*.61:
        return None
    scale = math.hypot(matrix[0,0], matrix[1,0])
    if abs(matrix[1,0]) > .045 or not .86 <= scale <= 1.16:
        return None
    return math.log(scale)


def zooms(frames):
    values = [step_scale(a,b) for a,b in zip(frames,frames[1:])]
    first = 0
    while first < len(values):
        speed = values[first]
        if speed is None or abs(speed) < .008:
            first += 1
            continue
        last, total = first+1, speed
        while last < len(values):
            step = values[last]
            if step is None or abs(step) < .006 or step*speed <= 0:
                break
            total += step
            last += 1
        if last-first >= 2 and abs(total) >= math.log(1.062):
            ramp_end = last/RATE
            yield {'kind':'zoom', 'start':first/RATE, 'ramp_end':ramp_end,
                   'end':min(len(frames)/RATE, ramp_end+.65),
                   'scale':round(min(1.4, math.exp(abs(total))),4),
                   'reverse':total < 0, 'confidence':min(.9,.52+(last-first)*.052)}
        first = last


def rectangles(frame):
    height, width = frame.shape
    edges = cv2.Canny(frame, 38, 110)
    edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, np.ones((3,3), np.uint8))
    contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    for contour in contours:
        x,y,w,h = cv2.boundingRect(contour)
        if w < width*.16 or h < height*.08 or not .025 < w*h/(width*height) < .47:
            continue
        if x < 2 or y < height*.06 or x+w > width-2 or y+h > height*.80:
            continue
        fill = cv2.contourArea(contour)/(w*h)
        if fill < .69:
            continue
        points = cv2.approxPolyDP(contour, .026*cv2.arcLength(contour, True), True)
        if len(points) not in (4,5,6):
            continue
        patch = frame[y+2:y+h-2,x+2:x+w-2]
        border = frame[y:y+h,x:x+w].mean()
        if patch.std() < 8 or not (border < 88 or border > 170):
            continue
        yield (x,y,w,h), fill


def overlays(frames):
    interval = 4
    height, width = frames.shape[1:]
    for index in range(interval, len(frames)-interval, 2):
        frame, old, later = (frames[k] for k in (index,index-interval,index+interval))
        onset = cv2.absdiff(frame, old)
        stable = cv2.absdiff(frame, later)
        for (x,y,w,h), fill in rectangles(frame):
            inner = np.s_[y+2:y+h-2,x+2:x+w-2]
            change, steady = onset[inner].mean(), stable[inner].mean()
            area_outside = stable.size-stable[inner].size
            outside = (stable.sum()-stable[inner].sum())/area_outside
            outer_change = (onset.sum()-onset[inner].sum())/area_outside
            if change < max(13, steady*3, 1.6*outer_change) or steady > 8 or outside < 2 or steady > outside*.8:
                continue
            first = index
            while first > index-interval and cv2.absdiff(frame[inner], frames[first-1][inner]).mean() < 10:
                first -= 1
            last = index+interval
            while last+2 < len(frames) and last-index < RATE*8:
                if cv2.absdiff(frame[inner], frames[last+2][inner]).mean() > max(10,steady*2):
                    break
                last += 2
            aspect = w/h
            yield {'kind':'phone' if aspect < .76 and h > height*.28 else 'panel',
                   'start':first/RATE,'end':min(len(frames)/RATE,(last+1)/RATE),
                   'box':[x/width,y/height,(x+w)/width,(y+h)/height],
                   'confidence':min(.9, .38+.23*fill+.002*change+.015*(last-index))}
            break


def separate(events):
    selected = []
    for event in sorted(events, key=lambda item: -item['confidence']):
        family = 'overlay' if event['kind'] in ('phone','panel') else event['kind']
        if any(other_family == family and max(event['start'], other['start']) < min(event['end'], other['end'])
               for other_family, other in selected):
            continue
        selected.append((family,event))
    return sorted((event for _,event in selected[:30]), key=lambda item:item['start'])


def scan(path, demuxer, width, height, duration):
    if cv2 is not None:
        cv2.setNumThreads(2)
    factor = 260/max(width,height)
    frames = frame_data(path, demuxer, max(24,round(width*factor)), max(24,round(height*factor)), duration)
    events = list(dips(frames))
    if cv2 is not None:
        events.extend(zooms(frames))
        events.extend(overlays(frames))
    return {'events': separate(events), 'vision': cv2 is not None}


if __name__ == '__main__':
    file, demuxer, w, h, limit = sys.argv[1:]
    print(json.dumps(scan(file, demuxer, int(w), int(h), float(limit)), allow_nan=False))
