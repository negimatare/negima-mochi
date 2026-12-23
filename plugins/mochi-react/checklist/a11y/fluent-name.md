# Fluent controls have an accessible name

**Check:** `jsx-a11y` inspects DOM elements unless the project maps components in its settings, so `<Button icon={<Dismiss />} />` with no `aria-label` passes lint; Fluent gives its own components correct roles and keyboard handling, and this item checks what the app adds on top. Flag an icon-only `Button`, `ToggleButton` or `MenuButton` without `aria-label`. Flag an input, `Dropdown` or `Combobox` outside a `Field` with no `label` or `aria-labelledby`, and a decorative icon that is not hidden. Open the parent that renders the component when its accessible name depends on it.

**Evidence:** The `path:line` of the control, the parent that gives or withholds its name when the name comes from there, and the WCAG 2.2 success criterion it breaks. Judge from the code: do not run axe or a browser.

**Important when:** Some users cannot use the feature at all, for example the only control has no accessible name. A control that is only harder to use than it should be, or polish, is a nit.

**Why:** A control without a name is announced only by its role, so a screen-reader user cannot tell what it does.
