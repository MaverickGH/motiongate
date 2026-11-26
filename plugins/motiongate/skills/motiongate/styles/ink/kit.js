/*
 * MotionGate style: "ink"
 * Warm paper, dark ink strokes that wobble on 2s, one accent colour.
 * Primitives a scene composes with: bg, pen, inkLine, inkRect, label, dot, axes.
 * (c) MaverickGH — MIT
 */
MG.style("ink", {
  paper: "#f4ecdd",
  ink: "#1c1a17",
  faint: "#9a9284",
  accent: "#e4572e", // the one accent — spend it only on the subject
  font: "600 __PXpx 'Georgia','Times New Roman',serif",

  // paper background with a faint, seeded speckle (stable per frame)
  bg(ctx, env) {
    const { W, H } = env;
    MG.clear(ctx, W, H, this.paper);
    const r = MG.rng(7);
    ctx.save();
    ctx.fillStyle = "rgba(60,50,40,0.05)";
    for (let i = 0; i < Math.floor((W * H) / 9000); i++) {
      ctx.fillRect(r() * W, r() * H, 1.4, 1.4);
    }
    ctx.restore();
  },

  // a wobbling ink stroke between two points; `tick` = MG.boil(t,fps) to animate the wobble
  inkLine(ctx, x1, y1, x2, y2, tick, { width = 5, color } = {}) {
    const seg = 10;
    ctx.save();
    ctx.strokeStyle = color || this.ink;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i <= seg; i++) {
      const u = i / seg;
      const j = MG.jitter(i + 1, tick, width * 0.5);
      const x = MG.lerp(x1, x2, u) + j.x;
      const y = MG.lerp(y1, y2, u) + j.y;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  },

  inkRect(ctx, x, y, w, h, tick, opt = {}) {
    this.inkLine(ctx, x, y, x + w, y, tick, opt);
    this.inkLine(ctx, x + w, y, x + w, y + h, tick + 1, opt);
    this.inkLine(ctx, x + w, y + h, x, y + h, tick + 2, opt);
    this.inkLine(ctx, x, y + h, x, y, tick + 3, opt);
  },

  // a filled dot "hero" that can grow; wobble keeps it alive
  dot(ctx, x, y, radius, tick, { color } = {}) {
    const j = MG.jitter(99, tick, Math.max(1, radius * 0.04));
    ctx.save();
    ctx.fillStyle = color || this.accent;
    ctx.beginPath();
    ctx.arc(x + j.x, y + j.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  },

  label(ctx, text, x, y, px, { color, align = "left", frac = 1 } = {}) {
    ctx.save();
    ctx.fillStyle = color || this.ink;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.font = this.font.replace("__PX", String(px));
    ctx.fillText(MG.typed(text, frac), x, y);
    ctx.restore();
  },

  // light dotted axes for a diagram
  axes(ctx, x, y, w, h, tick) {
    ctx.save();
    ctx.strokeStyle = this.faint;
    ctx.lineWidth = 2;
    ctx.setLineDash([2, 8]);
    this.inkLine(ctx, x, y + h / 2, x + w, y + h / 2, tick, { width: 2, color: this.faint });
    ctx.restore();
  },
});
