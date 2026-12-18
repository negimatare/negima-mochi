# Each error is marked on its field and linked from it

**Check:** For each validation error, check that `aria-invalid` is on the field that is wrong, and only on that one. Check that the error is linked from that field with `aria-describedby`, and that the error names a field the user can see. Open the parent that renders a component when the error depends on it. Judge by reading the markup: do not run axe or a browser.

**Evidence:** The `path:line` of the field and of the error, and the WCAG success criterion in the claim: 3.3.1 Error Identification, 1.3.1 Info and Relationships for the missing link, or 4.1.2 Name, Role, Value for the `aria-invalid` state.

**Important when:** Some users cannot find out what is wrong, so they cannot complete the form. An error that is only harder to find than it should be is a nit.

**Why:** An error that is not tied to its field leaves screen reader users unable to fix their input.
