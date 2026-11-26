#!/usr/bin/env node
// MotionGate — MIT © MaverickGH. Evenly spaced samples, including first and last.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {pathToFileURL} from 'node:url';
export function contactSheet(outDir,cols=5,rows=4){
 if(!Number.isInteger(cols)||!Number.isInteger(rows)||cols<1||rows<1||cols*rows>100)throw Error('invalid contact grid');
 const files=fs.readdirSync(path.join(outDir,'frames')).filter(f=>/^frame-\d{5}\.png$/.test(f)).sort();
 if(!files.length)throw Error('no rendered frames');
 const n=Math.min(files.length,cols*rows);const indices=Array.from({length:n},(_,i)=>n===1?0:Math.round(i*(files.length-1)/(n-1)));
 const select=indices.map(i=>`eq(n\\,${i})`).join('+');
 const output=path.join(outDir,'contact.png');
 const filter=`select='${select}',scale=300:-1,tile=${cols}x${rows}:nb_frames=${n}:margin=8:padding=6:color=0x11151c`;
 const r=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-framerate','30','-i',path.join(outDir,'frames/frame-%05d.png'),'-vf',filter,'-frames:v','1','-fps_mode','vfr',output],{encoding:'utf8'});
 if(r.error||r.status!==0)throw Error('contact: '+(r.error?.message||r.stderr));
 fs.writeFileSync(path.join(outDir,'contact.json'),JSON.stringify({columns:cols,rows,samples:indices.map(i=>({frameIndex:i,file:files[i]}))},null,2)+'\n');return output;
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){try{console.log(contactSheet(process.argv[2],Number(process.argv[3]??5),Number(process.argv[4]??4)));}catch(e){console.error(e.message);process.exitCode=1;}}
