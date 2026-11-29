---
name: motiongate-vfx-diagrams
description: "Compact source-checked flow and merge diagrams for narrated technical architecture."
---

# MotionGate · Architecture diagrams

Use2–4 nodes with short label and optional image. Standard chain uses step_times. For two sources converging into one destination use layout:merge with3nodes and explicit fitting node_boxes; edges index source/target. Check arrow direction and component relationships against source code/docs. A conceptual diagram is not proof of executed data flow.

Use the sibling `motiongate-legion-vfx` backend, type `diagram`. Read its [timeline-schema.md](../motiongate-legion-vfx/references/timeline-schema.md) for fields and [expert-quality.md](../motiongate-legion-vfx/references/expert-quality.md) when directing or reviewing. Preview the actual moving footage, whole motion envelope and longest labels. Match Legion palette/type while retaining source identity. This family does not independently authorize publishing personal footage.

Use `variant: "signal-flow"` for animated branches and merges. Place two to eight nodes with explicit boxes, label each relation, and time the signals to the explanatory beats. Keep nodes on distinct levels so each downward connector has clearance. See the [variant reference](../motiongate-legion-vfx/references/showcase.md) for the shared pictograms and a runnable example.

In the Ruby preview, move blocks in the frame and select «Связи схемы» to edit endpoints, labels and pulse timing.
