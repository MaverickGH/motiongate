# Showcase variants

From the `motiongate-legion-vfx` skill directory, render the example with the standard Python environment and FFmpeg.

```bash
python scripts/reference_motion.py --demo --timeline examples/showcase.json --width 540 --output showcase.mp4
```

The [example timeline](../examples/showcase.json) uses an OpenGame diagram and public screenshots of [Карта](https://pwnthegalaxy.app/?view=galaxy), [Миссии](https://pwnthegalaxy.app/?view=missions) and [Статьи](https://pwnthegalaxy.app/?view=articles). The captures were resized and compressed to WebP for the example. ImageGen made the empty studio plate for the OpenGame reel. The plate was resized and darkened slightly for the demo. The diagram is based on the [OpenGame setup guide](https://github.com/nexu-io/opengame/blob/7dd267f7797fa0e926876a588c0d574254c020a0/docs/opengame-setup.md) at a pinned revision.

Times are absolute seconds. Boxes use `[left, top, right, bottom]` on the 1080×1920 design grid. Images are local paths relative to `asset_root`. Use the usual `plane` and `z_index` to composite with other effects.

| Type and variant | Fields |
|---|---|
| `browser` / `phone-showcase` | One to three `screens` with `image`, `label`, optional `icon`, `accent`, `crop` in source pixels and `at`. Defaults begin at `start` with .96 s spacing. Leave at least .94 s between reveals and 1.46 s after the last entry for all devices to settle. Optional `title`, `background` image and `full_stage`. The default stage is opaque. Set `full_stage:false` and omit `background` for a transparent overlay. |
| `cta` / `address-hold` | Supply `url`, optional `subtitle`, `accent`, `box` (minimum 430×134; default `[76,1084,912,1240]`), `arrow` and `backplate` (both default true). `intro_seconds` defaults to .28 s; 0 gives a cut. The address holds for at least 2 s after the entrance and remains visible through the last active frame. |
| `diagram` / `signal-flow` | Supply 2–8 `nodes` with `label`, `box` (minimum 140×78, or 140×116 with detail), and optional `detail`, `icon` and `accent`. Use `edges` with zero-based `from` and `to`, optional `at`, `seconds` (default .55) and `accent`. Edges accept optional `label` and route through facing ports with at least 20 px clearance on one axis. Nodes accept `at` for appearance. Set optional `title` and `full_stage:true` for a standalone diagram. |
| `panel` / `icon-strip` | Supply 1–4 `items` with `icon`, `label` and optional `detail`, `accent` and `at`. The default reveal is staggered by .12 s. Use `box` at least 420×178. Each item can have its own `box` (at least 96×150) within the vertical frame, and the strip can also be selected as a panel. |

## Pictograms

`map`, `target`, `page`, `code`, `folder`, `layers`, `remix`, `prompt`, `spark`, `browser`, `arrow`.

Start the address after the last phone settles and place it above the phone stage using `z_index`. Start with strong source captures at phone aspect ratio. The chassis fits each image without stretching. Use a tighter source crop when interface text needs to be larger. Play every reveal in the compressed export.


## Source imagery

Nodes and icon items can use `image` instead of a pictogram. Supply the local PNG, WebP or JPEG path relative to the project’s `asset_root`, `origin` (`official`, `capture`, or `generated`) and `source` (a source URL or a record of the generation prompt). Prepare the crop in the source file. For a real product screen or logo, use the project's original material. Generate illustration where there is no corresponding source asset and identify it as illustrative when viewers could mistake it for evidence.

Use the graphics section in the [preview editor](preview-editor.md) to attach the prepared image, record provenance, and inspect it at the exported size.
