// MotionGate — MIT © MaverickGH. Responsive circle → sine, no accumulated state.
MG.piece({
 draw(ctx,t,{W,H,T,S}){
  const isNeon=S.name==='neon';S.bg(ctx,{W,H});if(isNeon)S.grid(ctx,{W,H},W/10);
  const font=W*.042,cx=W*.25,cy=H*.51,r=Math.min(W*.17,H*.20),x0=W*.51,x1=W*.93;
  S.label(ctx,'Синус — высота точки',W/2,H*.13,font,{align:'center',frac:MG.ev(t,.1,.8)});
  const u=MG.clamp((t-.6)/(T-1.2),0,1),angle=u*Math.PI*2;
  const px=cx+r*Math.cos(angle),py=cy-r*Math.sin(angle),gx=MG.lerp(x0,x1,u);
  ctx.save();ctx.lineWidth=Math.max(2,W*.003);ctx.strokeStyle=isNeon?S.cool:S.line;
  ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.moveTo(x0,cy);ctx.lineTo(x1,cy);ctx.stroke();
  ctx.strokeStyle=S.accent;ctx.lineWidth=W*.005;ctx.beginPath();
  for(let k=0;k<=200;k++){const f=u*k/200,x=MG.lerp(x0,x1,f),y=cy-r*Math.sin(f*Math.PI*2);if(!k)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.stroke();
  ctx.setLineDash([W*.008,W*.009]);ctx.lineWidth=W*.002;ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(gx,py);ctx.stroke();ctx.setLineDash([]);
  ctx.fillStyle=S.accent;for(const [x,y]of [[px,py],[gx,py]]){ctx.beginPath();ctx.arc(x,y,W*.009,0,Math.PI*2);ctx.fill();}ctx.restore();
  S.label(ctx,'y = sin(θ)',W/2,H*.78,W*.055,{align:'center',frac:1});
  S.label(ctx,'одна высота • один момент времени',W/2,H*.87,W*.027,{align:'center',frac:1});
 }
});
