/*
 * MotionGate showcase — a five-scene neon explainer of how procedural video works.
 * Title → pipeline → sine-from-circle → frames-into-video → payoff, joined by crossfades.
 * Everything is a function of local scene time. Deterministic. (c) MaverickGH — MIT
 */
MG.piece({
  draw(ctx, t, env) {
    MG.sequence(ctx, t, [
      { dur: 3.8, draw: title },
      { dur: 4.9, draw: pipeline },
      { dur: 4.9, draw: sine },
      { dur: 4.6, draw: framesToVideo },
      { dur: 3.6, draw: payoff },
    ], env, 0.45);
  },
});

// ── Scene 1 · title ───────────────────────────────────────────────
function title(ctx, lt, env) {
  const { W, H, S } = env, cx = W / 2;
  S.bg(ctx, env); S.grid(ctx, env, 120);
  S.label(ctx, "ДЛЯ CLAUDE CODE · OPEN SOURCE", cx, 200, 30, { align: "center", color: S.faint });
  S.label(ctx, "MotionGate", cx, 520, 170, { align: "center", color: S.line, glow: true, frac: MG.ev(lt, 0.1, 1.1) });
  const sub = MG.ev(lt, 0.9, 0.8);
  if (sub > 0) S.label(ctx, "видео из кода", cx, 640, 74, { align: "center", color: S.accent, glow: true, frac: sub });
  S.glowLine(ctx, cx - 300, 700, cx + 300, 700, { width: 4, color: S.accent, frac: MG.ev(lt, 1.5, 0.8) });
  // a little circle→line motif breathing at the bottom
  const mx = cx - 260, my = 850, r = 54;
  S.ring(ctx, mx, my, r, { color: S.cool, frac: MG.ev(lt, 1.8, 0.7) });
  const a = MG.ev(lt, 2.0, 1.3) * Math.PI * 2;
  if (a > 0) {
    const pts = [];
    for (let k = 0; k <= 160; k++) { const aa = (k / 160) * (a); pts.push([mx + r + 2 + (aa / (Math.PI * 2)) * 460, my + r * Math.sin(aa - Math.PI / 2)]); }
    S.glowPath(ctx, pts, { width: 4, color: S.accent });
    S.node(ctx, mx + r * Math.cos(a - Math.PI / 2), my + r * Math.sin(a - Math.PI / 2), 10, { color: S.accent, pulse: 1 });
  }
}

// ── Scene 2 · the pipeline ────────────────────────────────────────
function pipeline(ctx, lt, env) {
  const { W, H, S } = env;
  S.bg(ctx, env); S.grid(ctx, env, 120);
  S.label(ctx, "как это работает", W / 2, 180, 46, { align: "center", color: S.line, frac: MG.ev(lt, 0, 0.6) });

  const names = ["1 · опишешь", "2 · canvas", "3 · Playwright", "4 · ffmpeg → MP4"];
  const caps = ["тема, стиль, длина", "каждый кадр кодом", "скриншотит кадры", "склеивает в видео"];
  const cols = [S.cool, S.accent, "#b07fd6", "#34d17a"];
  const pw = 380, y = 440, h = 210, x0 = 90, step = 460, cy = y + h / 2;
  const centers = names.map((_, i) => x0 + i * step + pw / 2);

  for (let i = 0; i < 4; i++) {
    const x = x0 + i * step, f = MG.ev(lt, 0.3 + i * 0.3, 0.6);
    if (f <= 0) continue;
    S.panel(ctx, x, y, pw, h, { color: cols[i], frac: f });
    S.label(ctx, names[i], centers[i], cy - 6, 36, { align: "center", color: cols[i], glow: true, frac: Math.min(1, f * 1.5) });
    S.label(ctx, caps[i], centers[i], cy + 38, 24, { align: "center", color: S.faint, frac: Math.min(1, f * 1.5) });
    if (i < 3) S.arrow(ctx, x + pw + 8, cy, x0 + (i + 1) * step - 8, cy, { color: S.faint, frac: MG.ev(lt, 1.7 + i * 0.3, 0.4) });
  }
  // a signal travels through the whole chain
  const u = MG.ev(lt, 2.7, 1.5);
  if (u > 0 && u < 1.0001) {
    const dx = MG.lerp(centers[0], centers[3], u);
    S.node(ctx, dx, cy, 16, { color: S.accent, pulse: 0.5 + 0.5 * Math.sin(lt * 10) });
  }
  if (u >= 1) S.playIcon(ctx, centers[3], cy, 52, { color: "#34d17a", scale: 0.9 + 0.1 * Math.sin(lt * 6) });
  S.label(ctx, "один <canvas>, нарисованный кодом, кадр за кадром", W / 2, 760, 30, { align: "center", color: S.faint, frac: MG.ev(lt, 2.0, 0.8) });
}

// ── Scene 3 · a sine wave from a circle ───────────────────────────
function sine(ctx, lt, env) {
  const { W, H, S } = env;
  S.bg(ctx, env); S.grid(ctx, env, 120);
  S.label(ctx, "sin: круг, развёрнутый во времени", W / 2, 150, 44, { align: "center", color: S.line, frac: MG.ev(lt, 0, 0.7) });

  const cx = 470, cy = 560, R = 250, axisX0 = cx + R + 90, axisLen = W - axisX0 - 90;
  S.glowLine(ctx, cx, cy - R - 20, cx, cy + R + 20, { width: 2, color: S.faint });
  S.ring(ctx, cx, cy, R, { color: S.cool, frac: MG.ev(lt, 0.2, 0.7), width: 4 });
  S.glowLine(ctx, axisX0, cy, axisX0 + axisLen, cy, { width: 2, color: S.faint });

  const trace = MG.easeInOut(MG.ev(lt, 0.6, 3.2));
  const a = trace * Math.PI * 2;
  const px = cx + R * Math.cos(a - Math.PI / 2), py = cy + R * Math.sin(a - Math.PI / 2);
  const pts = []; const steps = Math.max(2, Math.round(trace * 260));
  for (let k = 0; k <= steps; k++) { const aa = (k / 260) * Math.PI * 2; pts.push([axisX0 + (aa / (Math.PI * 2)) * axisLen, cy + R * Math.sin(aa - Math.PI / 2)]); }
  S.glowPath(ctx, pts, { width: 7, color: S.accent });
  if (trace > 0 && trace < 1.0001) {
    const waveX = axisX0 + trace * axisLen;
    S.glowLine(ctx, px, py, waveX, py, { width: 2, color: S.faint });
    S.node(ctx, px, py, 18, { color: S.accent, pulse: 0.6 + 0.4 * Math.sin(lt * 8) });
    S.node(ctx, waveX, py, 14, { color: S.accent });
  }
  S.label(ctx, "высота точки на круге = значение синуса", W / 2, 960, 30, { align: "center", color: S.faint, frac: MG.ev(lt, 1.2, 0.8) });
}

// ── Scene 4 · frames assemble into a video ────────────────────────
function framesToVideo(ctx, lt, env) {
  const { W, H, S } = env;
  S.bg(ctx, env); S.grid(ctx, env, 120);
  S.label(ctx, "каждый кадр — одна картинка, ffmpeg их склеивает", W / 2, 170, 40, { align: "center", color: S.line, frac: MG.ev(lt, 0, 0.6) });

  const vals = [3, 5, 4, 7, 9, 8, 10, 8, 6, 7, 5, 4, 6, 8];
  S.bars(ctx, 170, 360, 740, 400, vals, { color: S.accent, frac: MG.ev(lt, 0.3, 1.9) });
  S.label(ctx, "180 кадров · 30 fps", 540, 820, 32, { align: "center", color: S.faint, frac: MG.ev(lt, 0.6, 0.8) });

  S.arrow(ctx, 960, 560, 1150, 560, { color: S.faint, frac: MG.ev(lt, 1.9, 0.5) });

  const pf = MG.ev(lt, 2.1, 0.8);
  if (pf > 0) {
    ctx.save(); ctx.globalAlpha = pf;
    S.playIcon(ctx, 1430, 560, 150, { color: "#34d17a", scale: MG.back(pf) });
    ctx.restore();
    S.label(ctx, "= 6 секунд MP4", 1430, 820, 32, { align: "center", color: "#8fe0b0", frac: MG.ev(lt, 2.4, 0.7) });
  }
}

// ── Scene 5 · payoff ──────────────────────────────────────────────
function payoff(ctx, lt, env) {
  const { W, H, S } = env, cx = W / 2;
  S.bg(ctx, env); S.grid(ctx, env, 120);
  S.label(ctx, "видео из кода", cx, 470, 120, { align: "center", color: S.accent, glow: true, frac: MG.ev(lt, 0.15, 1.0) });
  S.label(ctx, "детерминированно · повторяемо · инструменты $0", cx, 580, 40, { align: "center", color: S.line, frac: MG.ev(lt, 0.9, 0.9) });
  S.glowLine(ctx, cx - 320, 630, cx + 320, 630, { width: 3, color: S.cool, frac: MG.ev(lt, 1.3, 0.7) });
  // callback motif: circle → sine, alive
  const mx = cx - 300, my = 800, r = 60;
  S.ring(ctx, mx, my, r, { color: S.cool, frac: 1, width: 4 });
  const a = (MG.boil(lt, 30) % 30) / 30 * Math.PI * 2 + lt * 0.8;
  const pts = []; for (let k = 0; k <= 200; k++) { const aa = (k / 200) * Math.PI * 2; pts.push([mx + r + 2 + (aa / (Math.PI * 2)) * 520, my + r * Math.sin(aa - Math.PI / 2)]); }
  S.glowPath(ctx, pts, { width: 4, color: S.accent });
  S.node(ctx, mx + r * Math.cos(a - Math.PI / 2), my + r * Math.sin(a - Math.PI / 2), 10, { color: S.accent, pulse: 1 });
  S.label(ctx, "/motiongate", cx, 980, 34, { align: "center", color: S.faint, frac: MG.ev(lt, 1.6, 0.6) });
}
