# MotionGate

MotionGate combines a **local Ruby editor for vertical footage** with a **procedural animation plugin for Claude Code**. The editor brings clips, CAPS captions, VFX and audio into one workspace, with frame-accurate trimming and MP4 export.

[Русская версия](README.ru.md) · [Release 3.8 and ZIP](https://github.com/MaverickGH/motiongate/releases/tag/v3.8.0) · [Editor guide](plugins/motiongate-vfx/skills/motiongate-legion-vfx/references/preview-editor.md)

[![MotionGate 3.8 · Defender XDR typography before and after](docs/images/motiongate-3.8-cover.webp)](https://github.com/MaverickGH/motiongate/releases/download/v3.8.0/motiongate-3.8-defender-fonts.mp4)

## Edit a vertical video

Version 3.8 bundles nine Cyrillic typefaces. Preview the current caption in the CAPS inspector and apply a face to one clip or the project. In VFX, choose a separate face for graphic titles and labels across the timeline or on a single effect.

In 3.7, choose the background and corner logo per clip in the Color inspector. Set the incoming background dissolve in seconds. Each field can inherit the project default.

In 3.6, choose a background and corner logo when applying the Legion preset or in the Color inspector for the entire project. The kit includes presenter lighting, two nebula palettes, an orbital station, paper and the PWN THE GALAXY mark.

Version 3.5 adds the Legion editing preset. It reads reference cuts, motion and audio onsets and creates editable cut, transition, sound and CAPS elements. The opening shot holds for at least 2.4 seconds by default.

Version 3.4 adds adjustable creator color filters for a clip or the entire project.

Version 3.3 lets you draw the overview and detail crops for Focus inside the preview and move its timing markers on the timeline.

Version 3.2 adds source-attributed metric cards with editable values and transform keys.

Version 3.1 applies reference color and CAPS to individual clips and saves reusable looks. Edit them in preview, then export or import a look as JSON.

Version 3.0 matches reference color and estimates the style of burned-in CAPS. Edit the grade and shared caption style alongside the preview, or drag a visible caption vertically to adjust that cue.

Version 2.9 adds a VFX keyframe lane with direct retiming, Alt/Option-drag duplication and adjustable outgoing easing. The Reference tab suggests shot cuts, dips through black or white, zooms and rectangular inserts. Apply selected suggestions, then adjust the resulting clips, effects and keys on the timeline.

- **Timeline.** Trim clip edges to the frame, reorder clips by dragging, and snap to the playhead, cuts or CAPS boundaries. Video, captions, VFX and audio share one ruler.
- **CAPS and graphics.** Select a cue or effect on the timeline to edit its properties. Adjust caption size and placement, position graphics in the preview, and animate position, scale, rotation and opacity with keyframes.
- **Audio.** See voice, music and sound effects on separate waveforms. Check sample peaks in dBFS before the limiter and jump to the first overload.
- **Delivery.** Check the frame against Reels or Shorts guides, export the timeline or a range to MP4, and archive a project with its media in a portable ZIP.

| VFX inspector | MP4 export |
| --- | --- |
| [![VFX library and layer controls](docs/images/vfx.png)](docs/images/vfx.png) | [![Resolution and time range controls](docs/images/export.png)](docs/images/export.png) |

The 2.9 demo uses real footage and a prepared reference with known edits. The VFX and export screenshots below use the bundled illustrated example. The editor and rendering run locally. Optional image generation uses a configured API key.

## Run the bundled example

Use Ruby with WEBrick, Python 3.12, FFmpeg and FFprobe. Clone the repository or download the [skills ZIP](https://github.com/MaverickGH/motiongate/releases/download/v3.8.0/motiongate-vfx-suite-3.8.0.zip). Run these commands from `plugins/motiongate-vfx` in the clone or from the extracted kit root.

```bash
gem install webrick
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt

ruby skills/motiongate-legion-vfx/scripts/preview_editor.rb \
  --input examples/edit-comparison/source.mp4 \
  --mask examples/edit-comparison/mask.mkv \
  --captions examples/edit-comparison/captions.json \
  --timeline examples/edit-comparison/split.json \
  --project motiongate-demo.json
```

For reference zoom, graphic and burned-in CAPS analysis, use a Python environment where `import cv2` works. If OpenCV is absent, install `opencv-python-headless` in that environment.

The editor opens in a browser on `127.0.0.1:8794`. Press **Space** to play or pause, **← / →** to step a frame, and **S** to split the selected clip at the playhead. To open an existing project, pass its JSON to `--project`. See the [editor guide](plugins/motiongate-vfx/skills/motiongate-legion-vfx/references/preview-editor.md) for custom footage, autosave recovery and ZIP projects.

## Install the Claude Code plugins

```
/plugin marketplace add MaverickGH/motiongate
/plugin install motiongate@motiongate
/plugin install motiongate-vfx@motiongate
```

| Plugin | What it does |
| --- | --- |
| `motiongate` | Generates animations from code on a deterministic canvas and renders them to MP4 with Node.js, Chromium and FFmpeg. |
| `motiongate-vfx` | Composites motion graphics over video with Python, Pillow and FFmpeg. Includes 20 skills, 16 effect families and the Ruby editor. |

Try `/motiongate how a sine wave comes from a circle, neon style` for a procedural animation. For footage, see the [VFX catalogue](plugins/motiongate-vfx/README.md), [showcase presets](plugins/motiongate-vfx/skills/motiongate-legion-vfx/references/showcase.md) and [three edits of one beat](plugins/motiongate-vfx/examples/edit-comparison/README.md).

## License

[MIT](LICENSE) © MaverickGH. Bundled fonts include their licenses in the [assets directory](plugins/motiongate-vfx/skills/motiongate-legion-vfx/assets).
