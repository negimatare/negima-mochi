# Focus order and visual order follow the DOM order

**Check:** Look for a positive `tabindex`, and for a visual order that differs from the DOM order (CSS `order`, a reversed `flex-direction`). Compare the order the user sees with the order of the elements in the markup. Judge by reading the markup and styles: do not run axe or a browser.

**Evidence:** The `path:line` of the `tabindex` or of the style that reorders, and the WCAG success criterion in the claim: 2.4.3 Focus Order for a positive `tabindex`, 1.3.2 Meaningful Sequence for a visual order that differs from the DOM order.

**Important when:** Some users cannot use the feature at all, for example when focus jumps past a control they need. An order that is only harder to follow is a nit.

**Why:** When focus or reading order differs from what users see, keyboard and screen reader users get lost.
