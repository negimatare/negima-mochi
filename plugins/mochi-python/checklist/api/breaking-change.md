# No breaking change inside a released version

**Check:** Inside a released version, nothing on the breaking list changes: a field removed, renamed, retyped or made required, a status changed, an endpoint removed, an operation id renamed. A breaking change gets a new version beside the old one. Read the committed spec's diff for these, not only the Python. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/api-design/SKILL.md`, section "Resources and versions", and `${CLAUDE_PLUGIN_ROOT}/skills/openapi/SKILL.md`, sections "The app" and "The committed spec".

**Evidence:** The spec diff line or the code line with the change, and the released version it sits in.

**Important when:** The version is released, so existing clients break; flag it as unsure when it is not clear the version is released.

**Why:** A client built against a released version must keep working until it moves to the next one.
