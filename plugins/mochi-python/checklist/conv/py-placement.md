# Slice and module placement

**Check:** Slices never import each other: logic two slices need moves down to `domain/` or `adapters/` instead of staying in one of them. Modules meet only through `__init__.py`, never through another module's internals, and every public name is in the module's `__all__`. A module is named by capability, never `utils.py`, `helpers.py`, `services.py`, `managers.py` or `core.py`, and a `shared/` entry needs a second consumer. A new module comes with its import-linter contracts. The rules are in `${CLAUDE_PLUGIN_ROOT}/skills/architecture/SKILL.md`, sections "Rules" and "Enforced dependency direction".

**Evidence:** The import line or the file path, the slice, module or `shared/` entry it concerns, and for a missing contract the `pyproject.toml` (or `.importlinter`) section that lacks it.

**Important when:** A slice or module now depends on another's internals, or a new module has no contract, so the next break passes lint unseen; a name or `__all__` gap alone is a nit.

**Why:** Slices and modules that meet only through their public API can change without breaking each other.
