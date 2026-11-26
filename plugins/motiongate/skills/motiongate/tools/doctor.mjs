#!/usr/bin/env node
// MotionGate — MIT © MaverickGH
import {spawnSync} from 'node:child_process';import {launchBrowser} from './render.mjs';
let failed=false;console.log('Node',process.version);for(const cmd of ['ffmpeg','ffprobe']){const r=spawnSync(cmd,['-version'],{encoding:'utf8'});if(r.status!==0){console.error(cmd+' missing');failed=true;}else console.log(r.stdout.split('\n')[0]);}
try{const b=await launchBrowser();console.log('Chromium',b.version());await b.close();}catch(e){console.error(e.message);failed=true;}process.exitCode=failed?1:0;
