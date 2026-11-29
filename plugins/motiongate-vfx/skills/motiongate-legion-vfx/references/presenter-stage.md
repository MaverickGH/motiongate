# Shared presenter stage

OpenMotion's normal Studio path edits the project's explicit HTML/CSS/JS and native timing metadata. It uses HyperFrames for preview and capture, and exports from a fixed project revision. Motion.md is production direction. The independently bundled Presenter Tech example uses its own `renderAt(t)` and explicit mapping from output time to a scene interval. Its renderer samples each frame, evaluates effects and camera state, then draws captions for the output time. See [HyperFrames integration](https://github.com/nexu-io/openmotion/blob/1d5a15875969f6bd0b5f7e595fd34402e0333f33/docs/hyperframes.md) and [Presenter Tech package](https://github.com/nexu-io/openmotion/tree/1d5a15875969f6bd0b5f7e595fd34402e0333f33/library/templates/presenter-tech).

Previously MotionGate switched independent full-frame effects. The optional `browser/presenter-stage` effect keeps a single scene alive and evaluates every layer and the optional camera from absolute source seconds. Shared stage units are original Python code. They are not HyperFrames files or importable OpenMotion projects.

## Controls

- `layers`: IDs, kinds `presenter`, `screen` or `text`, and ascending `keyframes`. Each layer starts with a key at scene start, including invisible layers. The current video frame supplies the presenter. A screen needs an actual `image`. A text layer needs `text` and can set `role`, `size` and `color`.
- A keyframe has `at`, `box:[x,y,width,height]` in design pixels, optional `alpha` and `angle` in degrees. Values interpolate with eased timing and hold after the last key. `z` establishes composition order.
- The optional parent `camera` has keys `at,x,y,scale`. A layer with `fixed:true` stays in screen space. Use fixed layers for text or presenter when its position needs to be independent of the camera. Speech captions are composited after the scene, as before.
- For a fixed two-band shot, give the presenter an explicit normalized `crop:[left,top,right,bottom]`, `fit:"contain"` and optionally `framed:false`. Put the picture in a fixed full-width layer with a constant box. Keep the face fully inside the selected crop throughout the clip. Default behavior remains the centered framed cover used by older timelines.
- Optional scene-level `caption_bottom` moves the captions to a design y-coordinate between 240 and 1920. Leave enough room for the longest two-line cue. The render audit retains `scene_bounds` alongside default bounds, and the SRT retains the same timing and text.
- The variant does not change speech time or automatically track the face. Check the explicit presenter crop over the whole scene. Use a source frame with the speaker in a compatible position. Layer opacity and overlap are creative choices; keep the foreground screen legible during the hold.

## Review differently

Compare the same timed excerpt before and after. Check not only hold frames but the points where attention moves from presenter to evidence. In an explainer, repeat only meaningful elements such as the active page or the presenter. Motion helps the viewer understand that these are related states of the same scene.
