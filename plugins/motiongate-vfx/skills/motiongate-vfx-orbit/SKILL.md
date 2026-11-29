---
name: motiongate-vfx-orbit
description: "Continuous perspective card orbits with opaque front passes and real matte occlusion."
---

# MotionGate · Perspective orbit

Supply cards with title and a relevant original image or explicit symbol. Do not use speaker duplicates or unrelated generated art. Keep titles short and source crops readable. `orbit` config controls cx,cy,rx,ry,speed,phase,back_scale,front_scale,tilt,plane. Mixed mode must hand off fully offscreen. Large opaque front cards may cover the speaker; background cards use the real matte. No clamping, Y jumps or alpha crossfade through the face. Review a complete lap and both handoffs, not only entry. This is2.5D, not a true camera solve.

Use the sibling `motiongate-legion-vfx` backend, type `orbit`. Read its [timeline-schema.md](../motiongate-legion-vfx/references/timeline-schema.md) for fields and [expert-quality.md](../motiongate-legion-vfx/references/expert-quality.md) when directing or reviewing. Preview the actual moving footage, whole motion envelope and longest labels. Match Legion palette/type while retaining source identity. This family does not independently authorize publishing personal footage.

For a large logo instead of a tall card, use `variant:"emblem"` with a local source image in each card and optional `shape:"disc"|"tile"`. Check the most occluded beat and an offscreen handoff on the actual source. Use two or three short matched cuts when a spatial effect competes with the spoken point.
