// MotionGate — MIT © MaverickGH. Two scenes, total 3.2 + 3.2 - 0.4 = 6 seconds.
function scene(ctx,t,env,label,color){
 const {W,H,S}=env;S.bg(ctx,env);
 const progress=MG.easeOut(MG.ev(t,.2,1.2));
 ctx.save();ctx.fillStyle=color;ctx.fillRect(W*.12,H*.55,W*.76*progress,H*.05);ctx.restore();
 S.label(ctx,label,W/2,H*.37,W*.065,{align:'center',frac:1});
}
MG.piece({draw(ctx,t,env){MG.sequence(ctx,t,[
 {dur:3.2,draw:(c,t,e)=>scene(c,t,e,'Код рисует кадры','#ff7a00')},
 {dur:3.2,draw:(c,t,e)=>scene(c,t,e,'Кадры → MP4','#4a9eff')}
],env,.4);}});
