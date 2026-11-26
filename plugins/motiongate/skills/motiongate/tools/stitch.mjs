#!/usr/bin/env node
// MotionGate — MIT © MaverickGH. Exact input size is preserved, no silent rescaling.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {pathToFileURL} from 'node:url';
export function stitchVideo(outDir,fps=30,outFile){
 if(!Number.isInteger(fps)||fps<1||fps>60)throw Error('invalid fps');
 if(!fs.existsSync(path.join(outDir,'frames/frame-00001.png')))throw Error('first frame not found');
 const output=outFile||path.join(outDir,'out.mp4');
 const r=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-framerate',String(fps),'-start_number','1','-i',path.join(outDir,'frames/frame-%05d.png'),'-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','18','-preset','medium','-movflags','+faststart',output],{encoding:'utf8'});
 if(r.error||r.status!==0)throw Error('stitch: '+(r.error?.message||r.stderr));return output;
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){try{console.log(stitchVideo(process.argv[2],Number(process.argv[3]??30),process.argv[4]));}catch(e){console.error(e.message);process.exitCode=1;}}
