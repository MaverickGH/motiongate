#!/usr/bin/env node
// MotionGate — MIT © MaverickGH. Technical verification does not review semantics.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {pathToFileURL} from 'node:url';
export function verifyVideo(video,meta){
 const r=spawnSync('ffprobe',['-v','error','-count_frames','-show_streams','-show_format','-of','json',video],{encoding:'utf8'});
 if(r.error||r.status!==0)throw Error('ffprobe: '+(r.error?.message||r.stderr));const probe=JSON.parse(r.stdout),v=probe.streams.find(s=>s.codec_type==='video');
 if(!v)throw Error('no video stream');const fps=v.avg_frame_rate.split('/').map(Number);const duration=Number(v.duration??probe.format.duration);const frames=Number(v.nb_read_frames);
 if(meta&&(v.width!==meta.width||v.height!==meta.height||frames!==meta.frames||Math.abs(fps[0]/fps[1]-meta.fps)>1e-6||Math.abs(duration-meta.seconds)>1/meta.fps+0.001))throw Error('video does not match render metadata');
 return {width:v.width,height:v.height,fps:fps[0]/fps[1],frames,duration,codec:v.codec_name,pixelFormat:v.pix_fmt,audioStreams:probe.streams.filter(s=>s.codec_type==='audio').length};
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){try{const dir=process.argv[2];console.log(verifyVideo(path.join(dir,'out.mp4'),JSON.parse(fs.readFileSync(path.join(dir,'render.json'),'utf8'))));}catch(e){console.error(e.message);process.exitCode=1;}}
