---
name: motiongate-caps-subtitles
description: "Create measured Russian CAPS video captions in short speech-timed cues with protected product names, SRT and word data."
---

# MotionGate · large CAPS captions

Use actual audio transcription with word-level timestamps; retain the original and record corrections of names. `scripts/captions.py` accepts the established Whisper JSON and outputs cue JSON and SRT. Segment with actual punctuation/pauses and measured width. Prefer2–3 lexical words while preserving technical phrases; never alter spoken claims to fit a box. Dashes are punctuation, not lexical words. Approximate segment-derived word times require manual review.

```bash
python scripts/captions.py --help
python scripts/captions.py transcript.json captions --terms protected-terms.json --font ../motiongate-legion-vfx/assets/ubuntu-700.ttf --font-size 96 --max-width 900
```

The executable help is authoritative for arguments. `protected-terms.json` is an array such as `["Docker Desktop","Docker Compose"]`. The shared backend draws measured type at96px target /84px minimum at1080 width, at most two lines, fixed baselines and a per-word accent. Long exceptional names may fit smaller and are marked for review; recut before accepting tiny text. Editorial, punch and glass are actual available caption styles. SRT does not encode the font, highlight or plate; shared-renderer `--srt-out` retains measured line breaks only.

Read [expert-quality.md](../motiongate-legion-vfx/references/expert-quality.md) for mobile composition and independent speech checks. Validate word coverage/order and technical spellings, actual audible onset sync, longest cue, punctuation, glyph clipping and collisions with platform controls/graphics. ASR timestamps and internal audits alone cannot prove correct timing. Keep a caption-free master or source plus the sidecar JSON/SRT for later corrections.
