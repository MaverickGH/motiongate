# Style: ink

Warm paper, dark ink strokes that wobble on 2s, **one** accent colour (`#e4572e`) spent only on the subject.

## Palette
- paper `#f4ecdd` · ink `#1c1a17` · faint `#9a9284` · accent `#e4572e`

## Motion habits
- Strokes re-wobble on a 2s boil (`MG.boil(t, fps)`) — hand-made, never dead-straight.
- Write-ons over fades: text appears with `frac` (letter-by-letter), lines draw on.
- The accent dot ("the subject") stays alive with a tiny seeded jitter even when held.

## Primitives (on the style object `S`)
- `S.bg(ctx, env)` — paper + seeded speckle
- `S.inkLine(ctx, x1,y1,x2,y2, tick, {width,color})`
- `S.inkRect(ctx, x,y,w,h, tick, opt)`
- `S.dot(ctx, x,y, r, tick, {color})`
- `S.label(ctx, text, x,y, px, {color,align,frac})`
- `S.axes(ctx, x,y,w,h, tick)`

## Frame checklist
- The medium shows at phone size: visible stroke wobble, paper speckle.
- Accent used once, on the subject — never on decoration.
- Something changes every 2–4s: a draw-on, a move, a reveal.
