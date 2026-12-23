# Focus moves sensibly through Fluent surfaces

**Check:** Flag a `Dialog`, `Drawer` or popover that opens without a sensible first focus. Flag content that replaces the focused element without moving focus. Flag a custom clickable `div` used instead of a `Button`. Open the parent that renders the component when its focus behaviour depends on it.

**Evidence:** The `path:line` of the surface or element, where focus goes (or stays) after the change, and the WCAG 2.2 success criterion it breaks. Judge from the code: do not run axe or a browser.

**Important when:** Some users cannot use the feature at all, for example a focus trap, or a clickable `div` that a keyboard cannot reach. Focus that is only harder to follow than it should be, or polish, is a nit.

**Why:** A keyboard or screen-reader user who loses focus loses their place in the screen.
