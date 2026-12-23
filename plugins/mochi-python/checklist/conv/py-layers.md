# Layers added when the module earns them

**Check:** First read the Ruff config and the import-linter contracts (`pyproject.toml`, `ruff.toml`, `.importlinter`): a rule they fail on is skipped, but a rule set only to warn, a boundary no contract covers, or a module with no contract of its own is still a finding, and so is the missing contract. A module adds `domain/` only when a business rule or a value with its own validation appears, and a repository and unit of work only once it has `domain/`: a `domain/` or a repository with no rule and no write to guard is a finding. Once a module has `domain/`, no business `if` stays in an endpoint or a handler, and no write bypasses the aggregate. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/architecture/SKILL.md`, section "When a module earns its layers", and `${CLAUDE_PLUGIN_ROOT}/skills/service-layer/SKILL.md`, section "A slice's handler".

**Evidence:** The added layer, the business `if`, or the write at its path and line, with what the module has or lacks (a rule, a write, a `domain/`), or the lint config line that leaves the rule at warn or the boundary uncovered.

**Important when:** A business rule or a write escapes the aggregate, so callers can break the invariant, or no contract guards the boundary; a layer added early with nothing to guard is a nit.

**Why:** A layer that arrives with its trigger pays for itself, and a rule kept in the domain is tested in one place.
