import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {chromium} from 'playwright';
const core=fs.readFileSync(new URL('../plugins/motiongate/skills/motiongate/kit/core.js',import.meta.url),'utf8');
test('crossfade stays opaque, uses nonnegative time and matches random-access frames',async()=>{
 const browser=await chromium.launch();try{const page=await browser.newPage();await page.setContent('<canvas id="c" width="20" height="20"></canvas>');await page.addScriptTag({content:core});
 const result=await page.evaluate(()=>{const ctx=document.querySelector('canvas').getContext('2d');const times=[];const scenes=['#ff0000','#0000ff'].map(color=>({dur:2,draw(c,t){times.push(t);c.clearRect(0,0,20,20);c.fillStyle=color;c.fillRect(0,0,20,20);}}));const env={W:20,H:20};const samples=[];let total;
 for(const t of [0,1.49,1.5,1.75,1.99,2,3.49]){total=MG.sequence(ctx,t,scenes,env,.5).total;samples.push([...ctx.getImageData(10,10,1,1).data]);}
 MG.sequence(ctx,1.75,scenes,env,.5);const a=[...ctx.getImageData(10,10,1,1).data];MG.sequence(ctx,3,scenes,env,.5);MG.sequence(ctx,1.75,scenes,env,.5);const b=[...ctx.getImageData(10,10,1,1).data];return {times,samples,a,b,total};});
 assert.equal(result.total,3.5);assert.ok(result.times.every(t=>t>=0));assert.ok(result.samples.every(p=>p[3]===255&&p[0]+p[2]>=250));assert.deepEqual(result.a,result.b);assert.ok(Math.abs(result.a[0]-result.a[2])<=2);
 }finally{await browser.close();}
});
