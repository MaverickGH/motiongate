/*
 * MotionGate — core kit
 * Deterministic drawing helpers shared by every style and piece.
 * No randomness that isn't seeded: the same frame index always yields the same pixels.
 * (c) MaverickGH — MIT
 */
(function (global) {
  "use strict";

  // --- seeded PRNG (mulberry32): stable across runs, so renders are reproducible ---
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // --- scalar helpers ---
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const inv = (a, b, x) => (b === a ? 0 : clamp((x - a) / (b - a), 0, 1)); // inverse-lerp, clamped
  const mix = (a, b, x, lo, hi) => lerp(a, b, inv(lo, hi, x)); // remap x∈[lo,hi] → [a,b]

  // --- easing (all take 0..1 → 0..1) ---
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };     // smoothstep
  const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);                    // cubic out
  const easeIn = (t) => Math.pow(clamp(t, 0, 1), 3);                              // cubic in
  const easeInOut = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const back = (t) => { t = clamp(t, 0, 1); const c = 1.70158, c3 = c + 1; return 1 + c3 * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }; // overshoot pop

  // closed-form damped spring 0→1 over its natural settle; good for "has mass" motion
  function spring(t, freq = 4, damp = 0.5) {
    if (t <= 0) return 0;
    const w = freq * 2 * Math.PI;
    const z = clamp(damp, 0.05, 1);
    if (z < 1) {
      const wd = w * Math.sqrt(1 - z * z);
      return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
    }
    return 1 - Math.exp(-w * t) * (1 + w * t);
  }

  // --- timing: a tiny cue scheduler so scenes read as a timeline ---
  // ev(t, start, dur) → 0..1 progress of an event that begins at `start` and lasts `dur`
  const ev = (t, start, dur) => inv(start, start + dur, t);
  // hold(t, start, end) → 1 while start<=t<end, else 0 (step)
  const hold = (t, start, end) => (t >= start && t < end ? 1 : 0);
  // boil index: a value that ticks on 2s (12fps feel) for hand-drawn jitter
  const boil = (t, fps = 30) => Math.floor(t * fps / 2);

  // --- deterministic jitter for a hand-made feel (seeded by an id + boil tick) ---
  function jitter(id, tick, amp = 1) {
    const r = rng((id * 2654435761) ^ (tick * 40503));
    return { x: (r() - 0.5) * 2 * amp, y: (r() - 0.5) * 2 * amp, r: (r() - 0.5) * 2 * amp };
  }

  // --- canvas conveniences ---
  function clear(ctx, W, H, fill) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, W, H); } else ctx.clearRect(0, 0, W, H);
    ctx.restore();
  }
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  // text that writes on: returns the substring to show for progress 0..1
  function typed(str, frac) { const n = Math.round(clamp(frac, 0, 1) * str.length); return str.slice(0, n); }

  // --- scene sequencer: a piece is a list of scenes; this plays the active one,
  // with an optional crossfade dissolve into the next. Each scene draws in its own
  // LOCAL time (0..dur) and gets its progress k (0..1). Deterministic. ---
  const sceneLayers = new WeakMap();
  function sequence(ctx, t, scenes, env, xf = 0) {
    if (!scenes.length || !Number.isFinite(xf) || xf < 0) throw Error("invalid sequence");
    let start = 0;
    const items = scenes.map((s, i) => {
      if (!Number.isFinite(s.dur) || s.dur <= 0 || (scenes.length > 1 && xf >= s.dur / 2)) throw Error("crossfade must be less than half of each scene duration");
      if (i) start -= xf;
      const it = { ...s, t0: start }; start += s.dur; return it;
    });
    const total = start, tt = clamp(t, 0, Math.max(0,total - 1e-7));
    let active = 0;
    for (let i = 1; i < items.length; i++) if (tt >= items[i].t0) active = i;
    let layers = sceneLayers.get(ctx);
    if (!layers) { layers = [document.createElement("canvas"), document.createElement("canvas")]; sceneLayers.set(ctx,layers); }
    function drawLayer(slot, item) {
      const canvas = layers[slot];
      if (canvas.width !== env.W || canvas.height !== env.H) { canvas.width=env.W; canvas.height=env.H; }
      const c=canvas.getContext("2d"); c.reset();
      const local=clamp(tt-item.t0,0,item.dur);
      item.draw(c,local,env,local/item.dur);
      return canvas;
    }
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation="source-over";
    ctx.clearRect(0,0,env.W,env.H);
    const current=items[active], local=tt-current.t0;
    if(active>0 && xf>0 && local<xf){
      ctx.drawImage(drawLayer(0,items[active-1]),0,0);
      ctx.globalAlpha=smooth(local/xf);ctx.drawImage(drawLayer(1,current),0,0);
    }else ctx.drawImage(drawLayer(0,current),0,0);
    ctx.restore();return {index:active,local,total};
  }

  // point at fraction u (0..1) along a polyline of [x,y] points
  function along(pts, u) {
    if (pts.length < 2) return pts[0] || [0, 0];
    const n = (pts.length - 1) * clamp(u, 0, 1), i = Math.min(Math.floor(n), pts.length - 2), f = n - i;
    return [lerp(pts[i][0], pts[i + 1][0], f), lerp(pts[i][1], pts[i + 1][1], f)];
  }

  global.MG = {
    rng, clamp, lerp, inv, mix,
    smooth, easeOut, easeIn, easeInOut, back, spring,
    ev, hold, boil, jitter,
    clear, roundRect, typed, sequence, along,
    _piece: null, _styles: {},
    piece(def) { this._piece = def; },          // a scene registers its draw(ctx,t,env)
    style(name, def) { this._styles[name] = Object.assign({ name }, def); },
  };
})(typeof window !== "undefined" ? window : globalThis);
