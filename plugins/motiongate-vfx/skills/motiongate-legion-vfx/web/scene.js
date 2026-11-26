import * as T from 'three';
import {TTFLoader} from 'three/addons/loaders/TTFLoader.js';
import {Font} from 'three/addons/loaders/FontLoader.js';
import {TextGeometry} from 'three/addons/geometries/TextGeometry.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
const typeface=new Font(new TTFLoader().parse(await (await fetch('/skills/motiongate-legion-vfx/assets/ubuntu-700.ttf')).arrayBuffer()));
const brandData=await (await fetch('/skills/motiongate-legion-vfx/assets/legion-brand.json')).json();
const W=Number(new URLSearchParams(location.search).get('width')||1080),H=W*16/9;
await new FontFace('Ubuntu','url(/skills/motiongate-legion-vfx/assets/ubuntu-700.ttf)').load().then(f=>document.fonts.add(f));
const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});renderer.setSize(W,H);renderer.setPixelRatio(1);renderer.setClearColor(0,0);renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.2;document.body.append(renderer.domElement);
const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,9/16,.1,100);camera.position.set(0,0,15.4);
const pmrem=new T.PMREMGenerator(renderer);scene.environment=pmrem.fromScene(new RoomEnvironment(),.04).texture;
scene.add(new T.AmbientLight(0xfff9ed,1.5));const key=new T.DirectionalLight(0xfff2dc,5);key.position.set(-4,7,8);scene.add(key);const rim=new T.PointLight(0xff6559,50,25);rim.position.set(3,1,4);scene.add(rim);const cool=new T.PointLight(0x82c7c4,30,20);cool.position.set(-4,-1,3);scene.add(cool);
const coral=0xff6559,cream=0xfff9ed,mint=0x82c7c4;
const mat=(c,metal=.3,rough=.24)=>new T.MeshPhysicalMaterial({color:c,metalness:metal,roughness:rough,clearcoat:1,clearcoatRoughness:.15});
const dark=mat(0x171a21,.7,.24),red=mat(0xe94b40,.45,.25),white=mat(cream,.6,.22),teal=mat(mint,.5,.22);
const root=new T.Group();scene.add(root);
function mesh(geo,m,parent=root,x=0,y=0,z=0){const o=new T.Mesh(geo,m);o.position.set(x,y,z);parent.add(o);return o}
function box(w,h,d,m,parent,x=0,y=0,z=0,r=.12){return mesh(new RoundedBoxGeometry(w,h,d,3,r),m,parent,x,y,z)}
function ring(r,t,m,parent){return mesh(new T.TorusGeometry(r,t,12,128),m,parent)}
function textTexture(title,sub='',accent='#ff6559',type='card'){
const c=document.createElement('canvas');c.width=1024;c.height=type==='headline'?256:640;const d=c.getContext('2d');
if(type==='card'){
let bg=d.createLinearGradient(0,0,1024,640);bg.addColorStop(0,'#303540');bg.addColorStop(.5,'#16191f');bg.addColorStop(1,'#22262e');d.fillStyle=bg;d.beginPath();d.roundRect(0,0,1024,640,46);d.fill();d.strokeStyle='#717782';d.lineWidth=3;d.stroke();
d.fillStyle=accent;d.fillRect(55,62,11,38);d.font='bold 30px Ubuntu';d.fillStyle='#9ba3af';d.fillText('LEGION  /  CYBER INTELLIGENCE',88,94);
d.strokeStyle='#424852';d.beginPath();d.moveTo(55,134);d.lineTo(970,134);d.stroke();
}
let size=type==='headline'?150:74;d.font=`bold ${size}px Ubuntu`;while(d.measureText(title).width>910){size--;d.font=`bold ${size}px Ubuntu`}
d.textAlign='center';d.fillStyle=type==='headline'?accent:'#fff9ed';d.fillText(title,512,type==='headline'?170:397);
if(sub){let ss=39;d.font=`bold ${ss}px Ubuntu`;while(d.measureText(sub).width>920){ss--;d.font=`bold ${ss}px Ubuntu`}d.fillStyle=accent;d.fillText(sub,512,480)}
if(type==='card'){d.textAlign='left';d.font='bold 26px Ubuntu';d.fillStyle='#7d8795';d.fillText('SECURITY BRIEFING',55,590);d.textAlign='right';d.fillStyle=accent;d.fillText('● LIVE',970,590)}
const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;return tex;
}
function planeText(title,sub,w,h,parent,headline=false){return mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:textTexture(title,sub,'#ff6559',headline?'headline':'card'),transparent:true,side:T.DoubleSide}),parent)}
function shapeMesh(points,material,parent,depth=.16){const s=new T.Shape();points.forEach((p,i)=>i?s.lineTo(...p):s.moveTo(...p));s.closePath();const g=new T.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelThickness:.035,bevelSize:.035,bevelSegments:3,steps:1});return mesh(g,material,parent)}
function shield(parent,scale=1){const g=new T.Group();parent.add(g);shapeMesh([[-.72,.8],[0,1.06],[.72,.8],[.65,-.25],[.4,-.68],[0,-1],[-.4,-.68],[-.65,-.25]],dark,g,.2);const rim=shapeMesh([[-.64,.73],[0,.97],[.64,.73],[.56,-.23],[.33,-.6],[0,-.86],[-.33,-.6],[-.56,-.23]],red,g,.06);rim.position.z=.24;const face=shapeMesh([[-.52,.62],[0,.81],[.52,.62],[.45,-.18],[.26,-.46],[0,-.69],[-.26,-.46],[-.45,-.18]],dark,g,.04);face.position.z=.33;
const check=shapeMesh([[-.29,-.04],[-.11,-.23],[.35,.27],[.24,.38],[-.1,.02],[-.18,.13]],white,g,.08);check.position.z=.43;g.scale.setScalar(scale);return g}
function phone(parent,scale=1){const g=new T.Group();parent.add(g);box(1.25,2.2,.18,dark,g,0,0,0,.15);box(1.13,2.04,.05,white,g,0,0,.12,.12);box(1.03,1.89,.035,mat(0x10151c,.2,.3),g,0,0,.16,.1);box(.4,.065,.02,dark,g,0,.85,.2,.03);
for(let i=0;i<3;i++){const m=i%2?teal:red;box(.7,.27,.04,m,g,i%2?.08:-.08,.48-i*.47,.22,.06);for(let j=0;j<2;j++)box(.38-j*.07,.025,.008,white,g,0,.52-i*.47-j*.09,.25,.006)}
for(let i=0;i<3;i++){const lens=mesh(new T.CylinderGeometry(.11,.11,.05,24),dark,g,-.35+i%2*.3,.68-Math.floor(i/2)*.3,-.12);lens.rotation.x=Math.PI/2;const shine=mesh(new T.SphereGeometry(.06,16,12),teal,g,-.35+i%2*.3,.68-Math.floor(i/2)*.3,-.16)}
box(.14,.5,.025,red,g,-.11,-.12,-.115,.02);box(.4,.14,.025,red,g,.03,-.3,-.115,.02);g.scale.setScalar(scale);return g}
function chip(parent,scale=1){const g=new T.Group();parent.add(g);box(1.3,1.3,.2,dark,g);box(.9,.9,.08,red,g,0,0,.16);for(let i=0;i<5;i++)for(const side of [-1,1]){box(.08,.18,.08,white,g,(i-2)*.23,side*.78,0);box(.18,.08,.08,white,g,side*.78,(i-2)*.23,0)}
for(let i=0;i<3;i++)box(.45-i*.08,.045,.02,white,g,0,.18-i*.18,.22);g.scale.setScalar(scale);return g}
function globe(parent,scale=1){const g=new T.Group();parent.add(g);mesh(new T.SphereGeometry(.76,32,32),new T.MeshPhysicalMaterial({color:0x0c1d26,metalness:.65,roughness:.16,clearcoat:1}),g);for(let i=0;i<5;i++){const r=ring(.79,.018,i%2?teal:white,g);r.rotation.y=i*Math.PI/5}for(const yy of [-.43,0,.43]){const r=ring(Math.sqrt(.79*.79-yy*yy),.013,teal,g);r.rotation.x=Math.PI/2;r.position.y=yy}g.scale.setScalar(scale);return g}
function chat(parent,scale=1){const g=new T.Group();parent.add(g);box(1.8,1.14,.17,white,g,0,.1,0,.22);shapeMesh([[-.55,-.35],[-.65,-.76],[-.12,-.38]],white,g,.12);for(let i=0;i<3;i++)mesh(new T.SphereGeometry(.085,16,12),red,g,-.43+i*.43,.1,.16);g.scale.setScalar(scale);return g}
function brand(parent,scale=1){const g=new T.Group();parent.add(g);for(const [i,p] of brandData.paths.entries()){const pts=[...p.d.matchAll(/([\d.]+)\s+([\d.]+)/g)].map(m=>[(Number(m[1])-32)/27,(32-Number(m[2]))/27]);const m=shapeMesh(pts,i<2?red:white,g,i<2?.2:.035);m.position.z=i<2?0:.26}const r=ring(1.4,.018,teal,g);r.rotation.x=.25;g.scale.setScalar(scale);return g}
let objects=[],mode=null,active=null;
function clear(){root.clear();objects=[]}
const iconCreators=[phone,shield,chip,globe,chat];
function card(title,sub,creator,index){
const g=new T.Group();root.add(g);box(1.82,2.38,.10,dark,g,0,0,0,.14);
const c=document.createElement('canvas');c.width=640;c.height=840;const d=c.getContext('2d');let bg=d.createLinearGradient(0,0,640,840);bg.addColorStop(0,'#343c48');bg.addColorStop(.4,'#171c23');bg.addColorStop(1,'#222833');d.fillStyle=bg;d.beginPath();d.roundRect(0,0,640,840,42);d.fill();d.strokeStyle='#89919e';d.lineWidth=3;d.stroke();d.fillStyle='#ff6559';d.font='bold 23px Ubuntu';d.fillText('ЛЕГИОН',38,61);d.textAlign='right';d.fillStyle='#a8b3c4';d.fillText('0'+(index+1),597,61);d.textAlign='center';let sz=51;d.font=`bold ${sz}px Ubuntu`;while(d.measureText(title).width>570){sz--;d.font=`bold ${sz}px Ubuntu`}d.fillStyle='#fff9ed';d.fillText(title,320,674);d.strokeStyle='#ff6559';d.lineWidth=4;d.beginPath();d.moveTo(260,722);d.lineTo(380,722);d.stroke();d.font='bold 23px Ubuntu';d.fillStyle='#99a5b6';d.fillText('ПРОВЕРЯЙ КОНТАКТ',320,781);
const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;mesh(new T.PlaneGeometry(1.77,2.32),new T.MeshBasicMaterial({map:tex,transparent:true}),g,0,0,.065);
const icon=creator(g,.58);icon.position.set(0,.25,.36);return {group:g,icon,index}}
function setup(e){clear();mode=e.type;active=e;
if(mode==='orbit'){
const lines=e.lines.slice(0,3);const makers=e.title==='ИИ'?[chip,chat,globe]:[shield,phone,globe];lines.forEach((label,i)=>objects.push(card(label,'ДАННЫЕ / ПРОВЕРКА',makers[i],i)));
const rings=new T.Group();root.add(rings);for(let i=0;i<2;i++){const r=ring(2.28+i*.11,.010,i?red:teal,rings);r.rotation.x=1.08+i*.12;}objects.rings=rings;
}else if(mode==='spotlight'){
const geometry=new TextGeometry(e.title,{font:typeface,size:.73,depth:.09,curveSegments:8,bevelEnabled:true,bevelThickness:.018,bevelSize:.012,bevelSegments:3});geometry.computeBoundingBox();geometry.center();const title=mesh(geometry,red,root);const tw=geometry.boundingBox.max.x-geometry.boundingBox.min.x;title.scale.setScalar(Math.min(1,5.05/tw));title.position.set(0,3.35,-.2);objects.push({group:title,kind:'headline'});const icon=shield(root,.65);objects.push({group:icon,kind:'hero'});
}else if(mode==='cta'){
const g=brand(root,.58);objects.push({group:g,kind:'brand'});const c=document.createElement('canvas');c.width=1600;c.height=600;const d=c.getContext('2d');d.fillStyle='#1b2029';d.beginPath();d.roundRect(0,0,1600,600,50);d.fill();d.strokeStyle='#737d8b';d.lineWidth=4;d.stroke();d.fillStyle='#fff9ed';d.font='bold 163px Ubuntu';d.fillText('ЛЕГИОН',450,278);d.fillStyle='#ff6559';d.font='bold 44px Ubuntu';d.fillText('ЗНАЙ, КАК СЕБЯ ЗАЩИТИТЬ',450,382);d.fillStyle='#82c7c4';d.font='bold 31px Ubuntu';d.fillText('КИБЕРБЕЗОПАСНОСТЬ / ПРАКТИКА',450,493);const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;const txt=mesh(new T.PlaneGeometry(4.72,1.77),new T.MeshBasicMaterial({map:tex,transparent:true}),root);objects.push({group:txt,kind:'cta'});
}else{
const g=new T.Group();root.add(g);const slab=box(5.6,3.2,.15,dark,g,0,0,0,.18);const texture=document.createElement('canvas');texture.width=1400;texture.height=800;const d=texture.getContext('2d');let bg=d.createLinearGradient(0,0,1400,800);bg.addColorStop(0,'#343b47');bg.addColorStop(.5,'#15191f');bg.addColorStop(1,'#252a34');d.fillStyle=bg;d.fillRect(0,0,1400,800);d.strokeStyle='#737b87';d.lineWidth=3;d.strokeRect(2,2,1396,796);d.fillStyle='#ff6559';d.font='bold 43px Ubuntu';d.fillText('LEGION  /  SECURITY BRIEF',65,90);d.strokeStyle='#47505b';d.beginPath();d.moveTo(65,130);d.lineTo(1335,130);d.stroke();let size=65;d.font=`bold ${size}px Ubuntu`;while(d.measureText(e.title).width>1270){size--;d.font=`bold ${size}px Ubuntu`}d.fillStyle='#fff9ed';d.fillText(e.title,65,225);d.font='bold 47px Ubuntu';e.lines.forEach((line,i)=>{let sz=47;d.font=`bold ${sz}px Ubuntu`;while(d.measureText(line).width>1170){sz--;d.font=`bold ${sz}px Ubuntu`}d.fillStyle=i===0?'#fff9ed':'#adb7c5';d.fillText(line.replaceAll('→','/').replaceAll('≠','/'),110,350+i*110);d.fillStyle='#ff6559';d.beginPath();d.arc(78,332+i*110,9,0,7);d.fill()});d.fillStyle='#82c7c4';d.font='bold 29px Ubuntu';d.fillText(mode==='glass'?'ПРИМЕР / АНАЛИЗ КОНТАКТА':'РАЗБОР УГРОЗЫ / АЛГОРИТМ ЗАЩИТЫ',65,740);const tex=new T.CanvasTexture(texture);tex.colorSpace=T.SRGBColorSpace;const face=mesh(new T.PlaneGeometry(5.48,3.08),new T.MeshBasicMaterial({map:tex}),g,0,0,.09);g.scale.setScalar(.80);objects.push({group:g,kind:'panel'});
const icon=(mode==='glass'?phone:mode==='timeline'?globe:shield)(root,.65);objects.push({group:icon,kind:'accent'});
}
}
const clamp=x=>Math.min(1,Math.max(0,x));const ease=x=>1-Math.pow(1-clamp(x),3);
window.renderFrame=(t,e)=>{if(!e){root.visible=false;renderer.render(scene,camera);return renderer.domElement.toDataURL('image/png').split(',')[1]}root.visible=true;if(active!==e&&JSON.stringify(active)!==JSON.stringify(e))setup(e);const u=t-e.start,dur=e.end-e.start,entry=ease(u/.65),exit=ease((dur-u)/.45),env=entry*exit;
root.scale.setScalar(Math.max(.001,.82+.18*env));root.position.y=(1-env)*-.8;
if(mode==='orbit'){
objects.forEach((o,i)=>{const angle=u*.82+i*Math.PI*2/3;const x=1.70*Math.sin(angle),z=1.1*Math.cos(angle);o.group.position.set(x,-1.38+.28*Math.sin(angle),z);o.group.rotation.set(.06*Math.sin(u*.8+i),-.48*Math.sin(angle)+.12*Math.sin(u),-.05*Math.sin(angle));o.group.scale.setScalar(.79+.08*Math.cos(angle));o.icon.rotation.y=u*.85+i*.3;o.icon.rotation.z=.1*Math.sin(u*1.2+i)});objects.rings.position.y=-1.65;objects.rings.rotation.z=.12*Math.sin(u*.4);
}else objects.forEach((o,i)=>{const g=o.group;if(o.kind==='headline'){g.rotation.y=.04*Math.sin(u);g.position.y=3.4+.07*Math.sin(u*1.2)}if(o.kind==='hero'){g.position.set(1.75,-1.64,.3);g.rotation.set(.1*Math.sin(u),u*.8,.08)}if(o.kind==='panel'){g.position.set(0,-1.53,0);g.rotation.set(.06*Math.sin(u*.8),-.12+.1*Math.sin(u*.65),.015*Math.sin(u))}if(o.kind==='accent'){g.position.set(1.98,-.55,.8);g.rotation.set(.15*Math.sin(u),-.5+.8*Math.sin(u*.65),-.12+.08*Math.sin(u));g.scale.multiplyScalar(1)}if(o.kind==='brand'){g.position.set(-1.45,-1.55,.8);g.rotation.y=-.35+.6*Math.sin(u*.85);g.rotation.z=.05*Math.sin(u)}if(o.kind==='cta'){g.position.set(0,-1.62,.1);g.rotation.y=.03*Math.sin(u)}});
renderer.render(scene,camera);return renderer.domElement.toDataURL('image/png').split(',')[1]};window.ready=true;
