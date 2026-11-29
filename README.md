# MotionGate — procedural video from code, + VFX over real footage

A Claude Code plugin marketplace with two complementary tools for making video **with your AI agent**, not with a pixel-guessing model:

| Plugin | What it does | Stack |
|---|---|---|
| **`motiongate`** | Generates short animations **entirely from code** — one deterministic `<canvas>` drawn frame by frame, rendered to MP4. Explainers, histories, motion-graphics intros. | Node · Playwright · ffmpeg |
| **`motiongate-vfx`** (Legion VFX Suite 2.7) | Adds graphics **over real footage** — 16 effect types, person-mask compositing, reference-motion, and large CAPS captions timed from a transcript. | Python 3.12 · ffmpeg |

Both are deterministic and self-reviewing: a program draws every frame, so **text is crisp, numbers are right, and the same input always gives the same video**. By **MaverickGH**. MIT.

---

## Where it sits in the pipeline

Claude doesn't "edit video" by magic — it orchestrates tools. MotionGate is the **"video from code"** stage of that pipeline:

```
Ingest        Transcribe     Generate / Composite              Ship
yt-dlp    →   Whisper    →   motiongate (animation)        →   MP4
                             motiongate-vfx (graphics over footage)
```

- **Ingest** — [yt-dlp](https://github.com/yt-dlp/yt-dlp) pulls the source clip.
- **Transcribe** — [Whisper](https://github.com/openai/whisper) (word-level JSON) drives the CAPS captions in the VFX suite.
- **Generate** — `motiongate` draws procedural scenes from code.
- **Composite** — `motiongate-vfx` lays effects/graphics over footage, keyed to what's spoken.
- **Ship** — [ffmpeg](https://ffmpeg.org) stitches and encodes everything.

Peer tools in the same "video from code" space: [Remotion](https://github.com/remotion-dev/remotion) (React), [Motion Canvas](https://github.com/motion-canvas/motion-canvas) (TS), [three.js](https://github.com/mrdoob/three.js) (3D). MotionGate's angle is **deterministic canvas + an agent-driven storyboard/self-review loop**.

---

## Install

```
/plugin marketplace add MaverickGH/motiongate
/plugin install motiongate@motiongate          # procedural animation
/plugin install motiongate-vfx@motiongate      # VFX over footage
```

Or copy a skill folder by hand into `~/.claude/skills/` (Claude Code) or `~/.codex/skills/` (Codex).

**Requirements:** `ffmpeg` + `ffprobe` on PATH. `motiongate`: Node 18+, a Chromium the browser can launch (system Google Chrome or `npx playwright install chromium`). `motiongate-vfx`: Python 3.12 (`pip install -r plugins/motiongate-vfx/requirements.txt`); captions use a Whisper/whisper.cpp word-level JSON; person-mask needs a segmentation model (see its SKILL.md).

---

## Quick start

**Animation from code** (`motiongate`):
```
/motiongate how a sine wave comes from a circle, neon style
/motiongate a 30s history of the bicycle, ink
```
Run a worked example directly:
```bash
node plugins/motiongate/skills/motiongate/tools/build.mjs \
     plugins/motiongate/skills/motiongate/examples/sine
# → examples/sine/out/{out.mp4, contact.png, frames/}
```

**VFX over footage** (`motiongate-vfx`): map the spoken idea → verified source assets → composition, motion and CAPS captions. Demo render of all 16 effect types:
```bash
cd plugins/motiongate-vfx
python3.12 -m venv .venv && source .venv/bin/activate
python -m pip install -r requirements.txt
python skills/motiongate-legion-vfx/scripts/reference_motion.py --demo \
  --timeline examples/effects-gallery.json \
  --captions examples/gallery-captions.json --width 720 --output showcase.mp4
```

Version 2.8 adds frame steps and clip-edge trimming, snapping to the cursor, cuts and CAPS boundaries, and waveforms and pre-limiter sample peak checks for the mix.

The [Ruby editor](plugins/motiongate-vfx/skills/motiongate-legion-vfx/references/preview-editor.md) handles clip assembly, voice/music/effects tracks, CAPS timing and VFX keyframes. It saves checkpoints and bundles a portable project ZIP. The [2.7 release](https://github.com/MaverickGH/motiongate/releases/tag/v2.7.0) includes a skill ZIP and a recorded nonpersonal editor walkthrough.

Release 2.3 introduced a tool to compare two or three cuts of the same beat with matching audio and frames. It added a fixed presenter crop for split shots, per-scene caption placement, and large marks on a perspective orbit.

- [Try the comparison example](plugins/motiongate-vfx/examples/edit-comparison/README.md).
- [Choose an edit approach](plugins/motiongate-vfx/skills/motiongate-legion-vfx/references/edit-approaches.md).
- [See the production pipeline and ten tools](plugins/motiongate-vfx/skills/motiongate-legion-vfx/references/production-pipeline.md).
- [Download the published 2.3 ZIP](https://github.com/MaverickGH/motiongate/releases/tag/v2.3.0).

The [showcase variants](plugins/motiongate-vfx/skills/motiongate-legion-vfx/references/showcase.md) add staggered phones, a large held address, animated signal paths and pictogram strips.

The VFX suite's 16 effect types: `glass`, `orbit`, `spotlight`, `panel`, `timeline`, `cta`, `kinetic`, `callout`, `transition`, `terminal`, `metrics`, `comparison`, `browser`, `diagram`, `notifications`, `focus`.

---

## The loop (both tools)

Approve cheap things before spending minutes on a render:

1. **Intake** — subject, format, style; skip what can be inferred.
2. **Storyboard** — a numbered beat table; dates and numbers web-checked; one key frame per beat → your OK.
3. **Build** — render frames → stitch MP4 → **contact sheet**.
4. **Self-review** — read the contact sheet for cut-off text, dead stretches, broken frames; fix the scene; re-render.
5. **Deliver** — the MP4 + what was checked. A structurally valid render is **not** a final-quality edit until visual/audio review.

---

## Layout

```
.claude-plugin/marketplace.json     both plugins
plugins/
  motiongate/                       JS procedural animation (Claude Code plugin)
    skills/motiongate/{SKILL.md,kit,styles,tools,examples}
  motiongate-vfx/                   Python VFX suite (Legion VFX Suite 2.7)
    skills/motiongate-legion-vfx/   16 effects, person-mask, reference-motion, render backend
    skills/motiongate-caps-subtitles/  CAPS captions from a transcript
    presets/ · references/ · examples/
tests/
```

## License

MIT © MaverickGH. The kit, styles, effects backend and tools are original; the technique (canvas → headless-browser screenshots → ffmpeg; and graphics-over-footage compositing) is a general, open one. Bundled Ubuntu fonts in `plugins/motiongate-vfx/.../assets/` are under the **Ubuntu Font Licence** (see `assets/UFL.txt`), not MIT.
