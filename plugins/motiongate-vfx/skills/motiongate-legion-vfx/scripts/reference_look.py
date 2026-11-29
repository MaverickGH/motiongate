"""Measure a bounded color look and approximate CAPS from locally decoded frames."""
import json
import subprocess
import sys

try:
    import numpy as np
except ImportError:
    np = None

try:
    import cv2
except ImportError:
    cv2 = None

LUMA = (.2126,.7152,.0722)


def sample(path, demuxer, width, height, duration, start=0):
    rate = min(max(4,1/duration),48/duration)
    input_args = ['-protocol_whitelist','file,pipe']
    if demuxer:
        input_args += ['-f',demuxer]
    probe = ['ffprobe','-v','error',*input_args,'-select_streams','V:0',
             '-show_entries','stream_side_data=rotation','-of','json',path]
    metadata = json.loads(subprocess.run(probe,check=True,capture_output=True).stdout)
    rotation = next((side.get('rotation',0) for stream in metadata.get('streams',[])
                     for side in stream.get('side_data_list',[]) if 'rotation' in side),0)
    if abs(rotation)%180==90:
        width,height = height,width
    ratio = 384/max(width,height)
    width,height = (max(24,round(value*ratio)) for value in (width,height))
    command = ['ffmpeg','-v','error','-nostdin','-threads','2',*input_args]
    command += ['-ss',str(start),'-t',str(duration),'-i',path,'-map','0:V:0','-vf',f'fps={rate:.6f},scale={width}:{height}',
                '-an','-pix_fmt','rgb24','-f','rawvideo','-']
    data = subprocess.run(command,check=True,capture_output=True).stdout
    return np.frombuffer(data,dtype=np.uint8).reshape(-1,height,width,3)


def color_stats(frames):
    if len(frames) == 0:
        return None
    _,height,width,_ = frames.shape
    pixels = frames[:,height//12:height*2//3:3,width//10:width*9//10:3].reshape(-1,3).astype(np.float32)
    luma = pixels@np.array(LUMA,dtype=np.float32)
    good = (luma>10)&(luma<245)
    if good.sum()<100:
        return None
    pixels,luma = pixels[good],luma[good]
    low,mid,high = np.percentile(luma,[12,50,88])
    r,g,b = pixels.T
    return dict(low=round(float(low),3),mid=round(float(mid),3),high=round(float(high),3),
                warm=round(float(np.median((r-b)/2)),3),tint=round(float(np.median(g-(r+b)/2)),3),
                sat=round(float(np.median(np.ptp(pixels,axis=1))),3))


def hex_color(pixels):
    return '#'+''.join(f'{v:02x}' for v in np.rint(np.median(pixels,axis=0)).astype(int))


def caption_rows(frame):
    height,width = frame.shape[:2]
    rgb = frame.astype(np.float32)
    gray = rgb@np.array(LUMA,dtype=np.float32)
    chroma = np.ptp(rgb,axis=2)
    local = cv2.GaussianBlur(gray,(0,0),2.2)
    bright = (((gray>160)&(gray-local>24))|((chroma>85)&(gray>87)&(gray-local>24))).astype(np.uint8)
    bright[:round(height*.45)] = 0
    bright[round(height*.96):] = 0
    _,labels,stats,_ = cv2.connectedComponentsWithStats(bright)
    glyphs = []
    for i,(x,y,w,h,area) in enumerate(stats[1:],1):
        if height*.012<=h<=height*.068 and 1<=w<=1.25*h and area>=max(3,h*.60):
            glyphs.append((i,x,y,w,h))
    for _,_,base_y,_,base_h in glyphs:
        matching = [g for g in glyphs if abs(g[2]+g[4]-base_y-base_h)<max(2,base_h*.33)
                    and .62*base_h<=g[4]<=1.55*base_h]
        matching.sort(key=lambda g:g[1])
        groups = []
        for glyph in matching:
            if not groups or glyph[1]-sum(groups[-1][-1][j] for j in (1,3))>base_h*2.45:
                groups.append([])
            groups[-1].append(glyph)
        for group in groups:
            if len(group)<4:
                continue
            left = group[0][1]; right = max(g[1]+g[3] for g in group)
            top = min(g[2] for g in group); bottom = max(g[2]+g[4] for g in group)
            if right-left<width*.24 or abs((left+right)/2-width*.5)>width*.19:
                continue
            # Use component centers only to avoid picking up outlined edges or the background.
            colors = frame[np.isin(labels,[g[0] for g in group])]
            pocket = max(2,round(base_h*.20))
            background = frame[top:bottom,left:right][bright[top:bottom,left:right]==0]
            dark = background.mean(axis=1)<55 if len(background) else np.array([],dtype=bool)
            plate = dark.mean()>.65 if len(dark) else False
            if plate and bottom+pocket<height:
                plate = float(frame[bottom:bottom+pocket,left:right].mean())<65
            yield dict(bottom=(bottom+pocket*2)/height,size=float(np.median([g[4] for g in group]))/height,
                       foreground=colors,plate=background[dark] if plate else None,score=len(group)*(right-left))


def caption_look(frames):
    if cv2 is None:
        return None
    rows = []
    for frame in frames:
        candidates = list(caption_rows(frame))
        if not candidates:
            continue
        strongest = max(candidates,key=lambda row:row['score'])
        nearby = [row for row in candidates if row['score']>=strongest['score']*.37 and
                  strongest['bottom']<=row['bottom']<=strongest['bottom']+.092]
        rows.append(max(nearby,key=lambda row:row['bottom']))
    if len(rows) < 3:
        return None
    anchor = max(rows,key=lambda row:sum(abs(peer['bottom']-row['bottom'])<.065 for peer in rows))
    group = [row for row in rows if abs(row['bottom']-anchor['bottom'])<.065]
    if len(group)<max(3,len(frames)*.16):
        return None
    rgb = np.concatenate([row['foreground'] for row in group])
    saturation = np.ptp(rgb,axis=1)
    text = rgb[(saturation<55)&(rgb.mean(axis=1)>164)]
    accent = rgb[(saturation>80)&(rgb.mean(axis=1)>90)]
    if len(text)<12 and len(accent)<12:
        return None
    main = hex_color(text if len(text)>=12 else accent)
    highlight = hex_color(accent) if len(accent)>=max(12,len(rgb)*.07) else main
    plates = [row['plate'] for row in group if row['plate'] is not None]
    has_plate = len(plates)*2>=len(group)
    return dict(text=main,accent=highlight,style='editorial' if has_plate else 'outline',
                plate_color=hex_color(np.concatenate(plates)) if has_plate else '#0c0e13',
                size=int(np.clip(round(np.median([row['size'] for row in group])*1920/.72),56,150)),
                bottom=int(np.clip(round(np.median([row['bottom'] for row in group])*1920),650,1850)))


def measure(path, demuxer, width, height, duration, captions=True, start=0):
    if np is None:
        return dict(color=None,caps=None)
    frames = sample(path,demuxer,width,height,duration,start)
    if cv2 is not None:
        cv2.setNumThreads(2)
    return dict(color=color_stats(frames),caps=caption_look(frames) if captions else None)


if __name__=='__main__':
    path,demuxer,w,h,duration,*mode = sys.argv[1:]
    start = float(mode[1]) if len(mode)>1 else 0
    print(json.dumps(measure(path,demuxer,int(w),int(h),float(duration),not mode,start),allow_nan=False))
