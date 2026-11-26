#!/usr/bin/env node
// MotionGate — MIT © MaverickGH
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import {renderFrames} from './render.mjs';import {stitchVideo} from './stitch.mjs';import {contactSheet} from './contact.mjs';import {verifyVideo} from './verify.mjs';
export async function build(pieceDir,outDir){
 const piece=path.resolve(pieceDir),out=path.resolve(outDir||path.join(piece,'out'));const started=Date.now();
 const meta=await renderFrames(piece,out);fs.writeFileSync(path.join(out,'render.json'),JSON.stringify(meta,null,2)+'\n');
 console.log(`Rendered ${meta.frames} frames (${meta.width}×${meta.height}, ${meta.fps} fps)`);
 const mp4=stitchVideo(out,meta.fps),sheet=contactSheet(out),verification=verifyVideo(mp4,meta);
 const result={...verification,elapsedSeconds:(Date.now()-started)/1000};fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));console.log(`Review ${sheet} AND play ${mp4}`);return {mp4,sheet,meta,verification};
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){if(!process.argv[2]){console.error('usage: node build.mjs <pieceDir> [outDir]');process.exit(1);}build(process.argv[2],process.argv[3]).catch(e=>{console.error(e.stack||e.message);process.exitCode=1;});}
