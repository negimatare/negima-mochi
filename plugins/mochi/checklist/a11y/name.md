# Every control and image has an accessible name or is hidden as decorative

**Check:** Look for an input with no `<label for>`, `aria-label`, or `aria-labelledby`; an icon-only button or link with no text alternative; an image without `alt`; and a decorative image that is not hidden. Open the parent that renders a component when the accessible name depends on it. Judge by reading the markup: do not run axe or a browser.

**Evidence:** The `path:line` of the element, the parent `path:line` when the name comes from it, and the WCAG success criterion in the claim: 1.1.1 Non-text Content for an image or an icon, 4.1.2 Name, Role, Value for a control.

**Important when:** Some users cannot use the feature at all, for example when the control with no name is the only one that does the job. A name that only makes the feature harder to use is a nit.

**Why:** A control with no accessible name is a blank to a screen reader user.
