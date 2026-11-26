/*
 * MotionGate style: "neon"
 * Dark stage, a faint grid, glowing hairlines, one bright accent. For technical subjects.
 * Primitives: bg, grid, glowLine, glowPath, node, label.
 * (c) MaverickGH — MIT
 */
MG.style("neon", {
  stage: "#0b0d12",
  gridColor: "rgba(120,150,190,0.10)",
  line: "#cdd7e3",
  faint: "#5b6676",
  accent: "#ff7a00",
  cool: "#4a9eff",
  font: "700 __PXpx 'Menlo','Consolas',monospace",

  bg(ctx, env) {
    const { W, H } = env;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0d1017");
    g.addColorStop(1, "#070910");
    MG.clear(ctx, W, H, null);
    ctx.save(); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
  },

  grid(ctx, env, step = 90) {
    const { W, H } = env;
    ctx.save();
    ctx.strokeStyle = this.gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = step; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.restore();
  },

  // a glowing straight line, optionally drawn on by `frac`
  glowLine(ctx, x1, y1, x2, y2, { width = 4, color, frac = 1 } = {}) {
    const c = color || this.accent;
    const xe = MG.lerp(x1, x2, MG.clamp(frac, 0, 1));
    const ye = MG.lerp(y1, y2, MG.clamp(frac, 0, 1));
    ctx.save();
    ctx.lineCap = "round";
    ctx.shadowColor = c; ctx.shadowBlur = width * 4;
    ctx.strokeStyle = c; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(xe, ye); ctx.stroke();
    ctx.restore();
  },

  // a glowing polyline from an array of [x,y]; draw-on by `frac` across total length
  glowPath(ctx, pts, { width = 4, color, frac = 1 } = {}) {
    if (pts.length < 2) return;
    const c = color || this.accent;
    const n = (pts.length - 1) * MG.clamp(frac, 0, 1);
    const whole = Math.floor(n), rem = n - whole;
    ctx.save();
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.shadowColor = c; ctx.shadowBlur = width * 4;
    ctx.strokeStyle = c; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i <= whole; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    if (whole < pts.length - 1 && rem > 0) {
      const a = pts[whole], b = pts[whole + 1];
      ctx.lineTo(MG.lerp(a[0], b[0], rem), MG.lerp(a[1], b[1], rem));
    }
    ctx.stroke();
    ctx.restore();
  },

  node(ctx, x, y, r, { color, pulse = 0 } = {}) {
    const c = color || this.accent;
    ctx.save();
    ctx.shadowColor = c; ctx.shadowBlur = r * (2 + pulse * 2);
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },

  label(ctx, text, x, y, px, { color, align = "left", frac = 1, glow = false } = {}) {
    ctx.save();
    ctx.fillStyle = color || this.line;
    ctx.textAlign = align; ctx.textBaseline = "alphabetic";
    ctx.font = this.font.replace("__PX", String(px));
    if (glow) { ctx.shadowColor = color || this.accent; ctx.shadowBlur = px * 0.6; }
    ctx.fillText(MG.typed(text, frac), x, y);
    ctx.restore();
  },

  // a rounded glowing panel; `frac` draws the outline on, `fill` tints the inside
  panel(ctx, x, y, w, h, { color, frac = 1, fill = true, r = 18 } = {}) {
    const c = color || this.cool;
    ctx.save();
    MG.roundRect(ctx, x, y, w, h, r);
    if (fill) { ctx.fillStyle = "rgba(20,28,40,0.55)"; ctx.fill(); }
    if (frac >= 1) {
      ctx.shadowColor = c; ctx.shadowBlur = 14; ctx.strokeStyle = c; ctx.lineWidth = 3; ctx.stroke();
    } else {
      // draw the border on by clipping to a growing sweep
      ctx.clip(); ctx.beginPath();
      const p = MG.clamp(frac, 0, 1);
      ctx.rect(x, y, w * p, h);
      ctx.clip();
      MG.roundRect(ctx, x, y, w, h, r);
      ctx.shadowColor = c; ctx.shadowBlur = 14; ctx.strokeStyle = c; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.restore();
  },

  // a glowing arrow with a head, drawn on by `frac`
  arrow(ctx, x1, y1, x2, y2, { color, frac = 1, width = 4 } = {}) {
    const c = color || this.accent, f = MG.clamp(frac, 0, 1);
    const xe = MG.lerp(x1, x2, f), ye = MG.lerp(y1, y2, f);
    ctx.save();
    ctx.lineCap = "round"; ctx.shadowColor = c; ctx.shadowBlur = width * 3;
    ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(xe, ye); ctx.stroke();
    if (f > 0.98) {
      const ang = Math.atan2(y2 - y1, x2 - x1), hl = 16 + width * 2;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - hl * Math.cos(ang - 0.4), y2 - hl * Math.sin(ang - 0.4));
      ctx.lineTo(x2 - hl * Math.cos(ang + 0.4), y2 - hl * Math.sin(ang + 0.4));
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  },

  // a growing bar chart; each bar rises by `frac` (staggered by index outside)
  bars(ctx, x, y, w, h, values, { color, frac = 1, gap = 0.3 } = {}) {
    const c = color || this.accent, n = values.length;
    const bw = w / (n + (n - 1) * gap), max = Math.max(...values, 1);
    ctx.save();
    for (let i = 0; i < n; i++) {
      const bx = x + i * bw * (1 + gap);
      const fi = MG.clamp(frac * n - i, 0, 1);              // stagger: bar i starts later
      const bh = (values[i] / max) * h * MG.easeOut(fi);
      ctx.shadowColor = c; ctx.shadowBlur = 12;
      ctx.fillStyle = i % 2 ? this.cool : c;
      MG.roundRect(ctx, bx, y + h - bh, bw, bh, Math.min(8, bw / 2)); ctx.fill();
    }
    ctx.restore();
  },

  // a play triangle inside a glowing ring (a "video is ready" mark)
  playIcon(ctx, cx, cy, r, { color, scale = 1 } = {}) {
    const c = color || this.accent;
    ctx.save();
    ctx.shadowColor = c; ctx.shadowBlur = r * 0.8;
    ctx.strokeStyle = c; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(cx, cy, r * scale, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = c; const s = r * 0.5 * scale;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.5, cy - s); ctx.lineTo(cx - s * 0.5, cy + s); ctx.lineTo(cx + s, cy); ctx.closePath();
    ctx.fill();
    ctx.restore();
  },

  // an arc that draws on by `frac` (for a ring that appears)
  ring(ctx, cx, cy, r, { color, frac = 1, width = 4, from = -Math.PI / 2 } = {}) {
    const c = color || this.cool;
    ctx.save();
    ctx.shadowColor = c; ctx.shadowBlur = 12; ctx.strokeStyle = c; ctx.lineWidth = width; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(cx, cy, r, from, from + Math.PI * 2 * MG.clamp(frac, 0, 1)); ctx.stroke();
    ctx.restore();
  },
});
