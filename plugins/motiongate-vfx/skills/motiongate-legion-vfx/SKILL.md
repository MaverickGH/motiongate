---
name: motiongate-legion-vfx
description: "Render source-led Legion video effects and measured captions from typed timelines using real person mattes; includes explicit backend limitations."
---

# MotionGate · Legion compositor v2

Use the [showcase variants](references/showcase.md) for staggered phone screens, a held address, animated diagrams and pictograms. The example runs in demo mode with bundled assets.

Read [timeline-schema.md](references/timeline-schema.md) for the executable API and [expert-quality.md](references/expert-quality.md) for editorial/technical acceptance. The standard path is 2D/2.5D, 16 data-driven effect types, a supplied per-frame person matte, and measured CAPS captions. Real Legion v3 mark, Ubuntu Bold/Mono and licenses are bundled. Brand graphite #141519, coral #ff6559, cream #fff9ed, restrained mint #82c7c4. Keep official source assets recognizable.

Tested environment: Python3.12, Pillow,numpy,MediaPipe; FFmpeg/ffprobe on PATH. Install the kit requirements in a separate environment. Run from this skill directory; input paths may be absolute.

```bash
curl -L --fail -o selfie_segmenter.tflite https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite
python scripts/person_mask.py --input source.mp4 --model selfie_segmenter.tflite --output person-mask.mkv
python scripts/reference_motion.py --input source.mp4 --mask person-mask.mkv --captions captions.json --timeline timeline.json --width 1080 --output legion.mp4 --audit render-audit.json
```

For a moving sample add `--start 4 --limit 8 --width 720`. For a still add `--still 4.7 --output check.jpg`. Source times remain absolute. Nonpersonal demo: `python scripts/reference_motion.py --demo --timeline examples/effects-gallery.json --captions examples/gallery-captions.json --width 720 --output showcase.mp4`. Its graphic-object matte and synthetic caption timing are not proof of person roto or speech alignment.

`--config presets/legion-punch.json` changes caption styling; `--caption-style editorial|punch|glass` and `--caption-size 96` are direct overrides. Standard9:16 output H264/yuv420p,30fps,AAC source audio. The design grid is1080×1920; other aspect ratios require a redesigned layout. Verify duration, full decode and audio sync. `--srt-out` exports measured caption line breaks when requested.

The supplied mask generator is a coarse local MediaPipe matte, not hand-finished roto. Composite behind graphics → restore original person with matte → front graphics → captions. Inspect hair/ears/hands and crossings in motion. Orbit is continuous homography-based2.5D, with opaque foreground and offscreen mixed-plane handoffs. Callout paths are supplied manually. No automatic camera solve, motion blur, color-managed linear-light compositing or sound-design pass is implemented in this path. Use a suitable compositor for shots requiring them; do not claim these checks passed by exporting a file.

Optional native3D: Node20+, Chromium; `npm ci` then `npx playwright install chromium`. `node tools/render-3d.mjs --timeline timeline.json --from 0 --to 12 --width 1080 --output overlay.mov`; the separate legacy `scripts/render.py --input source.mp4 --captions captions.json --timeline timeline.json --overlay overlay.mov --limit 12 --output preview.mp4` composites it. Its above-head titles do not use the person matte. Use reference_motion.py for actual occlusion.

Run `python -m unittest discover -s tests -v` for regressions. Tests cannot certify aesthetic quality. Keep private footage/transcripts/masks out of public packages. Model weights and node_modules are not bundled in the distribution.

For creator-led explainers, use [creator system](references/creator-system.md) and the optional `presets/legion-creator.json`. It controls role fonts, CAPS, the editorial plate and screenshot sequence.

For a metallic title beside the presenter or a layered evidence gallery, see [Kinetic Tech adaptation](references/kinetic-tech.md).

When successive product beats need the same presenter and screen space, use the [shared presenter stage](references/presenter-stage.md) with independent layer and parent-camera keyframes.

For short matched A/B comparisons, see [edit approaches](references/edit-approaches.md). Use `compare_edits.py` with a common source, mask, caption file and exact time interval.

For word-by-word CAPS edits, framing and panel placement, use the [local preview editor](references/preview-editor.md). Re-render the current window, review guide collisions and export edited sidecars for the final render.
