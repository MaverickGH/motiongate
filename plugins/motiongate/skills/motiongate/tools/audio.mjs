#!/usr/bin/env node
// MotionGate — MIT © MaverickGH. Optional local audio, never modifies input video.
import path from 'node:path';import {spawnSync} from 'node:child_process';
const [video,audio,output]=process.argv.slice(2);
if(!video||!audio||!output||[video,audio].some(p=>path.resolve(p)===path.resolve(output))){console.error('usage: node audio.mjs <video> <audio> <NEW-output.mp4>');process.exit(1);}
const r=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-n','-i',video,'-i',audio,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-af','apad','-shortest','-movflags','+faststart',output],{stdio:'inherit'});if(r.error)console.error(r.error.message);process.exitCode=r.status??1;
