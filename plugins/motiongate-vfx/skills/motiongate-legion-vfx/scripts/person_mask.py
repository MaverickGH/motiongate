#!/usr/bin/env python3
"""Local MediaPipe person matte, one mask for every decoded video frame."""
import argparse, subprocess, json
from pathlib import Path
import numpy as np
from PIL import Image,ImageFilter
import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
p=argparse.ArgumentParser();p.add_argument('--input',required=True);p.add_argument('--model',required=True);p.add_argument('--output',required=True);p.add_argument('--start',type=float,default=0);p.add_argument('--seconds',type=float);p.add_argument('--fps',type=int,default=30);a=p.parse_args()
info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_format','-of','json',a.input]));duration=min(float(info['format']['duration'])-a.start,a.seconds or 1e10);count=round(duration*a.fps);w,h=320,568
options=vision.ImageSegmenterOptions(base_options=python.BaseOptions(model_asset_path=a.model),running_mode=vision.RunningMode.VIDEO,output_category_mask=False,output_confidence_masks=True)
dec=subprocess.Popen(['ffmpeg','-v','error','-ss',str(a.start),'-i',a.input,'-an','-vf',f'scale={w}:{h},fps={a.fps}','-frames:v',str(count),'-f','rawvideo','-pix_fmt','rgb24','pipe:1'],stdout=subprocess.PIPE)
enc=subprocess.Popen(['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','gray','-s',f'{w}x{h}','-r',str(a.fps),'-i','pipe:0','-c:v','ffv1','-level','3',a.output],stdin=subprocess.PIPE)
try:
 with vision.ImageSegmenter.create_from_options(options) as seg:
  for i in range(count):
   buf=dec.stdout.read(w*h*3)
   if len(buf)!=w*h*3:raise RuntimeError('Source EOF')
   arr=np.frombuffer(buf,dtype=np.uint8).reshape(h,w,3).copy();res=seg.segment_for_video(mp.Image(image_format=mp.ImageFormat.SRGB,data=arr),round(i*1000/a.fps));conf=res.confidence_masks[0].numpy_view().squeeze().copy()
   if i==0:print('Confidence samples bg/head/body',float(conf[30,20]),float(conf[220,160]),float(conf[450,160]),'masks',len(res.confidence_masks),flush=True)
   mask=Image.fromarray((np.clip((conf-.28)/.45,0,1)*255).astype('uint8')).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(.55));enc.stdin.write(mask.tobytes())
   if i%300==0:print(f'{i}/{count}',flush=True)
 enc.stdin.close();dec.stdout.close()
 if dec.wait()!=0 or enc.wait()!=0:raise RuntimeError('Mask FFmpeg failed')
except BaseException:
 dec.kill();enc.kill();dec.wait();enc.wait();raise
