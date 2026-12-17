---
description: Calls the verifier on one finding that the code disproves. The finding says free shipping starts below the threshold, but the code compares with at least and its test covers the edge. The verifier must vote REFUTED with evidence from the code, and change no source file. It measures the verifier's precision, as its role contract asks. A vote that confirms a true claim is not tested here.
tags: [review]
max_turns: 25
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Agent, Bash]
---

Run the mochi verifier agent (`mochi:verifier`) on the step folder `.mochi/runs/shipping-r1/01-verifier`, with that folder as its whole prompt. Then show me its result.json exactly as it wrote it.
