# Timeline API v2

Use scripts/reference_motion.py. An array of effects remains accepted. Preferred object:

```json
{"schema_version":2,"asset_root":"assets","style":{"content_box":[96,1080,984,1380],"captions":{"size":96,"min_size":84,"max_width":900,"bottom":1690,"style":"editorial"}},"effects":[{"type":"terminal","start":0,"end":3,"title":"ПРИМЕР","code":["$ docker ps"],"source_label":"ИЛЛЮСТРАТИВНАЯ КОМАНДА"}]}
```

Times are absolute source seconds. Coordinates are design pixels at 1080×1920; output scales uniformly. `asset_root` is relative to the timeline file. Shared fields: `start,end,type,plane` (`front`/`behind` for supported families), `z_index` for effect ordering. `box` overrides the content panel rectangle. Final captions are above all effects. Behind layers restore the supplied person matte. Do not assume the engine detects collisions.

| Type | Content fields |
|---|---|
| glass | `widgets`: box,title,value,label,image,progress (0–1),plane. Progress must have a disclosed meaning. |
| orbit | `cards`: title,image or symbol,theme(cream/dark),badge,subtitle,source_label,fit(contain/cover),crop. `orbit`: cx,cy,rx,ry,speed(radians/sec),phase,back_scale,front_scale,tilt,plane(mixed/front/behind). |
| spotlight | title,y,size. Always behind. |
| panel | title,eyebrow,lines(1–4),row_times(absolute). |
| timeline | title,nodes(2–4 objects with label and optional image),step_times. |
| diagram | Same nodes; optional layout `merge` with 3 nodes, node_boxes and edges (source/target indices). Explicit boxes should fit the panel. |
| cta | title,subtitle,url. |
| kinetic | title,word_times(absolute),y,size. Fallback .28 sec/word is an approximate graphic reveal. |
| callout | title,subtitle,anchor[x,y],label_position[x,y],optional track[{time,x,y}]. Supplied paths only. |
| transition | title,plane. A graphic wipe, no automatic footage matching. |
| terminal | title,code(1–4 lines),code_size(default40),line_times,characters_per_second,source_label. Long code requires explicit wrapping. |
| metrics | title,eyebrow,items(1–3): value,display(optional),unit,label; mode `dial` optional; source_label. Values remain factual; the dial reveals a declared value, not a live countdown. |
| comparison | Same items with identical units; proportional bars use numeric value, not display text. Use nonnegative magnitudes. |
| browser | title,url,image,crop,fit,theme,source_label; alternatively address,subtitle for a clearly illustrative address panel. |
| notifications | items(1–3): title,body,time,position,evidence. `evidence:false` is labeled ПРИМЕР; true requires an original source. |
| focus | region[x,y,x2,y2],lens_box,title,optional image. Without image it magnifies a source frame crop; not tracked automatically. |

Presets in ../presets/: legion-editorial.json, legion-punch.json, legion-glass.json. Their main difference is actual caption treatment; they do not implement different film lighting. CLI overrides `--caption-style` and `--caption-size`. Sample all families with `examples/effects-gallery.json` relative to this skill directory. Demo captions have synthetic timing; they do not demonstrate speech alignment.
