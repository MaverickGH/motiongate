import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {readConfig} from '../plugins/motiongate/skills/motiongate/tools/config.mjs';
const base={style:'neon',width:1080,height:1350,fps:30,seconds:6,scene:'scene.js'};
function withConfig(c,fn){const d=fs.mkdtempSync(path.join(os.tmpdir(),'motiongate-'));try{fs.writeFileSync(path.join(d,'piece.json'),JSON.stringify(c));fs.writeFileSync(path.join(d,'scene.js'),'');return fn(d);}finally{fs.rmSync(d,{recursive:true,force:true});}}
test('exact 4:5 config produces 180 frames',()=>withConfig(base,d=>assert.equal(readConfig(d).frames,180)));
for(const [label,patch]of [['zero fps',{fps:0}],['fractional frames',{seconds:.11}],['odd size',{width:1079}],['style traversal',{style:'../neon'}],['negative length',{seconds:-1}]])test('reject '+label,()=>withConfig({...base,...patch},d=>assert.throws(()=>readConfig(d))));
test('reject scene escaping its directory',()=>withConfig({...base,scene:'../escape.js'},d=>{const f=path.join(path.dirname(d),'escape.js');fs.writeFileSync(f,'');try{assert.throws(()=>readConfig(d));}finally{fs.unlinkSync(f);}}));
