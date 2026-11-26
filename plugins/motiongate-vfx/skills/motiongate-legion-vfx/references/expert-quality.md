# Legion: art direction and independent acceptance

Read for a new edit, a visual-quality complaint, or before calling an export final. These are project acceptance targets, not universal broadcast standards.

## Start with the edit
Map spoken claim → editorial purpose → evidence → composition → motion cue. An effect must explain, demonstrate, compare, orient, or emphasize. A plain shot is an available deliberate choice. Establish rhythm from speech pauses and emphasis before adding animation. Use one dominant visual statement at a time. Review the densest caption plus graphic together, not separately. Inspect at actual phone display size, with platform controls overlaid.

## Asset direction
For Vlad's Legion technical videos, prefer original product capture, the project's official assets, actual code/terminal output and custom vector diagrams. Avoid the generic generated cyber-art look: glowing circuitry, anonymous devices, plastic metallic props, and irrelevant security imagery. Do not reuse a semantic illustration merely because it is bundled. Preserve the product's own colors and UI when placed in Legion framing. Retain screenshots' aspect ratio; crop intentionally to the spoken detail. Enlarge a readable detail instead of putting an unreadable entire app into a tiny phone card.

A raster generation is optional editorial illustration, only when it explains something real sources cannot show. Label it as conceptual, preserve the prompt, and judge it independently of the model that generated it. No fabricated UI, benchmarks, testimonials or command results. Do not make every card a boxed image: a terminal, isolated logo, architecture line drawing, measured chart, screen crop and typographic reveal are distinct useful compositions.

## Primary-source record
For each factual visual record: spoken time, exact claim, source URL/path, repository commit or software version, capture date, units, hardware/setup where relevant, asset hash and transformation (crop/redaction). Distinguish recorded behavior, author's reported measurement, unmeasured target, illustrative reconstruction and your independently reproduced test. README wording is a discovery aid; inspect the benchmark procedure/results and the relevant implementation before choosing an explanatory diagram. An author's JSON is primary evidence of their report, not independent verification of the claim. Check contradictions rather than silently choosing the most flattering number. Never imply a terminal animation is a real execution recording.

## Motion and compositing
Choose screen-space graphics or graphics attached to the filmed world intentionally. Screen-space graphics do not need camera tracking. An object attached to a wall/monitor needs planar tracking or checked manual keys; free scene placement may need camera solving. The built-in callout accepts manual paths; it does not compute tracking. The default orbit is a 2.5D homography, not a physically simulated 3D camera.

Foreground cards may be large and opaque over the speaker, as requested. Behind-person graphics use a real per-frame matte. Mixed orbit plane changes occur fully offscreen; allow exits, no viewport clamping, no Y jump or transparency through the face. Inspect the full path and interval around handoffs. Check hair, ears, fingers and shoulder edges at normal speed and frame by frame; coarse segmentation alone cannot guarantee clean roto.

For close-up hero shots, consider true perspective/focal length, depth-dependent softness, motion blur matched to the footage, restrained light/shadow integration, edge decontamination and color-managed compositing. Do not add blur, grain, bloom or shadows indiscriminately. Current Pillow compositor has no temporal motion blur, lens solve, linear-light pipeline or automatic tracking. Use Fusion/After Effects or extend and verify the backend for shots needing these. Optional native 3D remains a separate mode. A list of rendered effects is not a professional-quality certification.

Sound design is editorial: small purposeful cues under speech, no sound on every word. Keep original speech intelligible and inspect peaks and sync. Current compositor preserves/transcodes source audio; it does not perform a sound-design pass.

## Caption composition
Use actual speech and corrected technical names. Target 2–3 lexical words; preserve names/function-word relationships and punctuation. This count is an editorial preference, not a reason to break meaning or flash unreadable cues. Recut a crowded cue before shrinking text. Defaults at 1080×1920: 96 px target, 84 px minimum, maximum two lines, measured glyph widths and fixed baselines. Inspect the longest Russian words and names. Keep captions separate from explanatory graphics; avoid simultaneous kinetic titles repeating the same phrase. SRT cannot carry the typeface or baked-in style. Check speech timing independently against the audio, not only ASR timestamps.

## Acceptance checks
- Evidence: every factual visual traces to an immutable source/version or a recorded execution. Same units and test conditions in charts; display a qualifier when data are the author's report. Never present targets as measured results.
- Meaning: play without sound; an unfamiliar reviewer should identify the main point. Compare with the clean shot: does the effect improve understanding? Test both variants with people unfamiliar with the edit; preferences alone do not establish factual correctness.
- Motion: normal playback plus slow/frame-step entry, exit, head crossing and depth swap. No popping, unintended stalls, changing label sharpness or translucent front cards. Spatially attached objects must not visibly slide; for a tracked shot, predeclare a tolerance in final-resolution pixels and inspect landmarks held out from tracking.
- Matte: inspect contrast overlays on hair/ears/hands. No obvious halo, holes or temporal flicker at phone size and normal speed. A matte existing is not a pass.
- Captions: all intended words preserved in order, technical spellings reviewed, at most two lines, no clipped glyphs, no platform-UI collision. Proposed sync target: within two frames for clearly audible word onsets at 30 fps; review exceptions manually, do not infer a pass from generated timestamps.
- Delivery: full decode, source duration/frame count/FPS and audio sync, no unintended stretch, crop or color change. Recheck the compressed deliverable. A still/contact sheet cannot validate temporal quality.

Record measured results, manual observations, untested items and known failures separately. Do not label a draft release-ready because structural tests passed.

## Tool selection and primary documentation
- Fusion: planar/camera tracking, node compositing, linear color workflows: https://www.blackmagicdesign.com/products/davinciresolve/fusion and https://www.blackmagicdesign.com/products/fusion/visualeffects
- After Effects: roto and refined hair edges: https://helpx.adobe.com/after-effects/desktop/roto-brush-and-refine-matte/roto-brush/roto-brush-refine-matte.html
- Existing stack: Python/Pillow for deterministic layouts, FFmpeg for media checks, MediaPipe for an initial person matte; SVG/HTML/native drawing for intentional graphics. Blender is an option when the shot actually benefits from 3D, not a prerequisite for every card.
- Kiri example primary sources: https://github.com/libracoder/kiri/tree/main/brand ; https://github.com/libracoder/kiri/blob/main/bench/results.json ; https://github.com/libracoder/kiri/blob/main/docs/development.md . Pin the commit used by the edit. Do not carry version-specific claims into unrelated videos.
