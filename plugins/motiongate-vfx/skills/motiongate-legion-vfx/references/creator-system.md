# Legion Creator

A vertical technical-explainer system for 1080×1920. Keep the Legion mark, charcoal stage and coral action accent. Let product captures retain their original color. Give each scene one principal idea and use the authored motion brief to assign it a speech cue.

| Role | Default in Creator | Use |
|---|---|---|
| Display | Geist Bold | Heading / main label |
| Body | Geist Regular | Exact source names, explanations |
| Caption | Inter Black | CAPS, measured widths, stable baseline |
| Mono | IBM Plex Mono | Steps, technical labels and commands |

Albert Sans Bold is available for Latin-only title alternatives. The complete font sources and individual OFL notices are in assets. No OpenMotion identity assets, reference videos or third-party template media are part of this adaptation.

## Compositions

- **Presenter** → short title and one explanation. Keep it out of the eye and mouth area. The editorial panel uses a cut corner and one moving accent.
- **Evidence** → fixed frame, stable heading, large screenshot or named crop. Slide between alternatives. Use a reveal when the incoming detail should stay in place. Hold each capture after the transition.
- **Result or takeaway** → return to the presenter or reveal a short result in the same panel. Tie line entrances to speech with absolute row times.

Start with the [motion brief](motion-brief.md). The executable fields are in [timeline schema](timeline-schema.md). Apply `--config presets/legion-creator.json` explicitly. Older projects keep their defaults.

## Upstream references

OpenMotion models one idea per shot and uses material, type hierarchy and reading holds to drive the presenter edit. Its walkthrough describes alternating presenter, real screen evidence and result. These principles inform the Legion variant, which runs in the existing Python compositor.

- [Presenter Tech design](https://github.com/nexu-io/openmotion/blob/1d5a15875969f6bd0b5f7e595fd34402e0333f33/library/templates/presenter-tech/MOTION_DESIGN.md)
- [Product walkthrough](https://github.com/nexu-io/openmotion/blob/1d5a15875969f6bd0b5f7e595fd34402e0333f33/library/skills/openmotion-presenter-story/references/product-walkthrough/MOTION_DESIGN.md)
- [OpenMotion font directory](https://github.com/nexu-io/openmotion/tree/1d5a15875969f6bd0b5f7e595fd34402e0333f33/packages/design-system/fonts)
