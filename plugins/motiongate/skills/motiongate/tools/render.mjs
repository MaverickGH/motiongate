#!/usr/bin/env node
// MotionGate — MIT © MaverickGH. Local trusted scene code, not a security sandbox.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {readConfig} from './config.mjs';
const SKILL=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const script=s=>s.replace(/<\/script/gi,'<\\/script');
export function assembleHtml(pieceDir) {
  const {cfg,scenePath,frames}=readConfig(pieceDir);
  const core=fs.readFileSync(path.join(SKILL,'kit/core.js'),'utf8');
  const style=fs.readFileSync(path.join(SKILL,'styles',cfg.style,'kit.js'),'utf8');
  const scene=fs.readFileSync(scenePath,'utf8');
  const html=`<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#000}canvas{display:block}</style></head><body><canvas id="c" width="${cfg.width}" height="${cfg.height}"></canvas><script>${script(core)}</script><script>${script(style)}</script><script>${script(scene)}</script><script>
const cfg=${JSON.stringify(cfg)},canvas=document.querySelector('#c'),ctx=canvas.getContext('2d');
const style=MG._styles[cfg.style],piece=MG._piece;
if(!style||!piece||typeof piece.draw!=='function')throw Error('scene/style must register MG.piece and MG.style');
window.__meta=()=>({...cfg,frames:${frames}});
window.__frame=async(i)=>{
 if(!Number.isInteger(i)||i<0||i>=${frames})throw Error('frame index out of range');
 ctx.reset();
 await piece.draw(ctx,i/cfg.fps,{W:cfg.width,H:cfg.height,T:cfg.seconds,S:style,MG,i,fps:cfg.fps});
 return true;
};</script></body></html>`;
  return {html,cfg,frames};
}
export async function launchBrowser(){
  const options={headless:true,args:['--force-color-profile=srgb']};
  if(process.env.MOTIONGATE_CHROME)return chromium.launch({...options,executablePath:process.env.MOTIONGATE_CHROME});
  try{return await chromium.launch(options);}catch(first){try{return await chromium.launch({...options,channel:'chrome'});}catch{throw Error('Chromium unavailable. Run: npx playwright install chromium\n'+first.message);}}
}
export async function renderFrames(pieceDir,outDir){
  const {html,cfg}=assembleHtml(pieceDir);const output=path.resolve(outDir),source=fs.realpathSync(pieceDir);
  // Never permit a render target that could replace source files through frames/.
  if(output===source)throw Error('output must be separate from piece directory');
  const framesDir=path.join(output,'frames');
  if(fs.existsSync(framesDir)&&fs.lstatSync(framesDir).isSymbolicLink())throw Error('frames directory must not be a symlink');
  if(fs.existsSync(framesDir)){
    const items=fs.readdirSync(framesDir);
    if(items.some(f=>!/^frame-\d{5}\.png$/.test(f)))throw Error('frames contains non-render files; choose a new output directory');
    for(const f of items)fs.unlinkSync(path.join(framesDir,f));
  }
  fs.mkdirSync(framesDir,{recursive:true});fs.writeFileSync(path.join(output,'index.html'),html);
  const browser=await launchBrowser();
  try{
    const context=await browser.newContext({viewport:{width:cfg.width,height:cfg.height},deviceScaleFactor:1,locale:'ru-RU',timezoneId:'UTC',serviceWorkers:'block'});
    await context.route(/^https?:\/\//,route=>route.abort('blockedbyclient'));
    const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.join(output,'index.html')).href,{waitUntil:'load'});
    await page.evaluate(()=>document.fonts.ready);
    if(errors.length)throw Error(errors.join('\n'));
    const meta=await page.evaluate(()=>window.__meta());const canvas=page.locator('#c');
    for(let i=0;i<meta.frames;i++){
      await page.evaluate(n=>window.__frame(n),i);
      if(errors.length)throw Error(errors.join('\n'));
      await canvas.screenshot({path:path.join(framesDir,`frame-${String(i+1).padStart(5,'0')}.png`),animations:'disabled',caret:'hide'});
    }
    return {...meta,browser:browser.version(),node:process.version};
  }finally{await browser.close();}
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){const [p,o]=process.argv.slice(2);if(!p||!o){console.error('usage: node render.mjs <pieceDir> <outDir>');process.exit(1);}renderFrames(p,o).then(m=>console.log(m)).catch(e=>{console.error(e.message);process.exitCode=1;});}
