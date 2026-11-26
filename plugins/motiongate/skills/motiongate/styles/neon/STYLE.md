# Style: neon

Dark stage, a faint grid, glowing hairlines, **one** bright accent (`#ff7a00`), a cool secondary (`#4a9eff`). For technical subjects: systems, data, algorithms.

## Palette
- stage gradient `#0d1017 → #070910` · grid `rgba(120,150,190,0.10)` · line `#cdd7e3` · accent `#ff7a00` · cool `#4a9eff`

## Motion habits
- Lines and paths **draw on** by `frac` (0..1), never fade in.
- Nodes pulse on cue; glow blur scales with size.
- Accent = the subject/signal; cool = secondary structure. Never spend accent on chrome.

## Primitives (on the style object `S`)
- `S.bg(ctx, env)` · `S.grid(ctx, env, step)`
- `S.glowLine(ctx, x1,y1,x2,y2, {width,color,frac})`
- `S.glowPath(ctx, pts, {width,color,frac})`
- `S.node(ctx, x,y, r, {color,pulse})`
- `S.label(ctx, text, x,y, px, {color,align,frac,glow})`

## Frame checklist
- The medium shows: glow and the faint grid read at phone size.
- Accent used once as the signal; `monospace` captions.
- Something new every 2–4s: a draw-on, a node pulse, a value change.
