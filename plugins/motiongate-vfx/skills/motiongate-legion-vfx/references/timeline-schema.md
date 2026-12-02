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
| transition | Graphic wipe with title and plane, or `dip-dark` and `dip-light` variants for full-frame dips. |
| terminal | title,code(1–4 lines),code_size(default40),line_times,characters_per_second,source_label. Long code requires explicit wrapping. |
| metrics | title,eyebrow,items(1–3): value,display(optional),unit,label; mode `dial` optional; source_label. Values remain factual; the dial reveals a declared value, not a live countdown. |
| comparison | Same items with identical units; proportional bars use numeric value, not display text. Use nonnegative magnitudes. |
| browser | title,url,image,crop,fit,theme,source_label; alternatively address,subtitle for a clearly illustrative address panel. |
| notifications | items(1–3): title,body,time,position,evidence. `evidence:false` is labeled ПРИМЕР; true requires an original source. |
| focus | region[x,y,x2,y2],lens_box,title,optional image. Without image it magnifies a source frame crop; not tracked automatically. |

Presets in ../presets/: legion-editorial.json, legion-punch.json, legion-glass.json. Their main difference is actual caption treatment; they do not implement different film lighting. CLI overrides `--caption-style` and `--caption-size`. Sample all families with `examples/effects-gallery.json` relative to this skill directory. Demo captions have synthetic timing; they do not demonstrate speech alignment.


### Animated metric card

Use `type: "metrics"` with `variant: "editorial-stat"`, exactly one item with a signed numeric `value`, an optional `unit` and an optional boolean `approximate`. Supply `title`, `source_label` and a `box` in design pixels, for example `[92,294,906,676]`. Choose `graphite` or `paper` for `theme`. The entrance reveals the card with the entered value. Position, scale, rotation and opacity support effect transform keys.

### Browser screenshot sequence

Set `shots` on a `browser` effect to reuse the same framed composition across consecutive captures. The first `at` equals the effect start. Later `at` times are strictly increasing absolute source seconds. Each shot has `image` and optional `label`, `crop` in source pixels, `fit` (contain by default), `transition` (slide by default, cut, reveal or focus) and `transition_seconds` (0–1, default .32). A slide, reveal or focus must end before the next shot. **Focus** moves between crops of the same image. Both neighboring shots use `fit: "cover"`; keep the screen frame and attribution fixed while the camera moves. Focus supports up to three seconds for `transition_seconds` and an optional `focus_ease` of `linear`, `ease-in`, `ease-out` or `ease-in-out`. Reveal uncovers a stationary capture from left to right. There are no implicit repeats. Set `full_stage:true` for an opaque dark insert on the front plane. Default frame is `[60,224,1020,1360]`. A smaller custom box must be at least 320×360 and inside the vertical canvas.

```json
{"type":"browser","start":12,"end":17,"title":"Два подхода","full_stage":true,"source_label":"ДЕМО ПРОЕКТА","shots":[{"at":12,"image":"first.png","label":"Первый вариант"},{"at":14.5,"image":"second.png","label":"Второй вариант","transition":"slide","transition_seconds":0.32}]}
```

The browser effect still accepts the earlier single-image and illustrative-address forms. Use a readable crop when a whole viewport would make the important detail too small. An enlarged source cannot recover detail missing from the original.

### Creator preset and editorial plate

Pass `--config presets/legion-creator.json` to use Geist Bold for display, Geist Regular for body, Inter Black for captions and IBM Plex Mono for code and labels. You can assign the bundled fonts via the style `fonts` object with keys `display`, `body`, `caption`, `mono`. `albert-sans-bold` should be restricted to Latin titles. Caption metrics and SRT line breaks are measured with the chosen font. The existing Ubuntu defaults remain for projects without font roles.

Use `"variant":"editorial"` with a `panel` effect. Set title, eyebrow and up to three lines. Give the lines absolute `row_times` to land on speech. Choose a tall enough `box` if supplying lines. The screenshot sequence and editorial plate both use the preset `design` colors. The roles do not automatically restyle older effect types that draw their own graphics.

### Kinetic Tech compositions

- `kinetic` with `variant:"metal"` creates a full-stage letter reveal, explicitly using Anton for Latin headlines and Inter Black for Cyrillic. Use `title`, optional `eyebrow`, up to two `lines`, optional `source_label` and `presenter:false` to turn off the picture-in-picture. The default inset uses the currently decoded source frame. Use a front layer and verify face framing.
- `browser` with `variant:"motion-wall"` uses two or three `shots` with absolute `at` times and original screenshots. It replaces the browser frame with an animated card wall: one prominent capture, two supporting positions, clipped explicit crops, and grounded attribution. It has a fixed short entrance instead of the ordinary sequence transition styles. Use a front layer, allow time to read and avoid holding many tiny shots.

### Shared presenter stage

Use `browser` with `variant:"presenter-stage"` and the `layers` and optional `camera` fields defined in [shared presenter stage](presenter-stage.md). This mode accepts layer keyframes on the 1080×1920 grid and uses the currently decoded frame for any presenter layer. It does not use `shots`.

Use `orbit` with `variant:"emblem"` for large square marks on a disc or rounded tile. Every `cards` entry requires a source `image` and may set `shape:"disc"|"tile"` and `accent`. Prefer an image with transparent margins and a source record. Existing orbit controls still set the route and mixed-depth handoff. `front_scale:1.6` yields up to 448 design pixels of width.

### Showcase

Use the [showcase variants](showcase.md) for staggered phones (`browser/phone-showcase`), a large retained URL (`cta/address-hold`), animated branches (`diagram/signal-flow`) and pictograms (`panel/icon-strip`).


### Effect transform keys

An effect can carry `transform_anchor:[x,y]` in design pixels and `transform_keys` with absolute `at`, `x`, `y`, `scale`, `angle` and `opacity`. Position locates the anchor. Scale is uniform, 1 is the original size. Angles are clockwise degrees and may span multiple turns. Opacity ranges from 0 to 1. Keys are sorted and inside the effect interval. Each key can set an outgoing segment curve with `ease` (`linear`, `ease-in`, `ease-out` or `ease-in-out`) and optionally `ease_strength` (0–1, default 1). Linear is the default for existing timelines. The same progress applies to all five fields. The renderer holds endpoints outside the keyed range. Each graphics plane is transformed before compositing with the person matte. CAPS and audio retain their original timeline timing.

The `source-zoom` variant of `focus` uses keyed `x`, `y` and `scale` to crop footage and its matte together around the selected center. CAPS and layer graphics are composited afterward.


### Шрифты графики

Необязательное поле `text_font` на уровне таймлайна задаёт гарнитуру заголовков и подписей эффектов. Поле с тем же именем внутри отдельного эффекта имеет приоритет. Если поля отсутствуют, композитор берет шрифты из оформления. Идентификаторы кириллических начертаний перечислены в `assets/typefaces.json`. Для субтитров используется отдельное поле `caption_look.font_role`.
