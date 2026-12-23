# State is not conveyed by colour alone or by an icon with no text alternative

**Check:** Look for a state (an error, a success, a selection, a status) that only a colour shows, or only an icon with no text alternative. Check that the same state is also in text, a shape, or an accessible name. Judge by reading the markup and styles: do not run axe or a browser.

**Evidence:** The `path:line` of the colour or the icon that carries the state, and the WCAG success criterion in the claim: 1.4.1 Use of Color, or 1.1.1 Non-text Content for an icon.

**Important when:** Some users cannot tell the state at all, so they cannot use the feature, for example an error shown only in red. A state that is only harder to see is a nit.

**Why:** Users who cannot see the colour or the icon miss the state.
