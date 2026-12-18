# Forms are wired through the Zod schema

**Check:** The rules live in `${CLAUDE_PLUGIN_ROOT}/skills/forms/SKILL.md`, sections "Schema first", "Wiring" and "Submit"; the project's `CLAUDE.md` wins where it differs. Check the wiring only: labels and announcements belong to the a11y items. Flag an interface that repeats the schema; a field missing from `defaultValues`; an error rendered outside a `Field`'s `validationMessage`; error text hard-coded in the schema instead of an i18n key; a separate pending `useState` instead of `formState.isSubmitting`. Skip what a rule set to `error` in the project's `eslint.config.js` already fails on, but report a violation of a rule set to `warn`, which passes lint; existing code that breaks the rule is no reason to accept a new break.

**Evidence:** The `path:line`, and the schema field or form value it concerns.

**Important when:** A field is missing from `defaultValues`, so a `Controller` field that starts `undefined` stays uncontrolled and ignores `reset()` and `setValue()`, or error text hard-coded in the schema reaches users untranslated; otherwise a nit.

**Why:** With the schema as the one source of the form's types, rules and messages, they cannot drift apart.
