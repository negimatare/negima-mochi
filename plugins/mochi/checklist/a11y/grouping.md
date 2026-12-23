# Related controls are grouped and required fields are exposed as required

**Check:** Look for related controls, such as a set of radio buttons or checkboxes, without a `fieldset` and `legend`. Look for a required field that is not exposed as required (`required` or `aria-required`), for example one marked only by an asterisk. Judge by reading the markup: do not run axe or a browser.

**Evidence:** The `path:line` of the controls or the field, and the WCAG success criterion in the claim: 1.3.1 Info and Relationships for missing grouping, or 3.3.2 Labels or Instructions for a required field that is not exposed.

**Important when:** Some users cannot use the feature at all, for example when a group of options has no question to answer. A grouping that is only harder to follow is a nit.

**Why:** Ungrouped controls and hidden required fields leave screen reader users guessing what to enter.
