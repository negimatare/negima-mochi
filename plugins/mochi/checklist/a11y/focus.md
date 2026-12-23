# Every control works by keyboard and focus goes somewhere sensible

**Check:** Look for a clickable element that is not a button or a link; content that replaces the focused element without moving focus; a dialog or popover with no sensible first focus; and a focus trap. Open the parent that renders a component when the focus behaviour depends on it. Judge by reading the markup: do not run axe or a browser.

**Evidence:** The `path:line` of the element or of the code that replaces content, and the WCAG success criterion in the claim: 2.1.1 Keyboard for a clickable element that is not a control, 2.1.2 No Keyboard Trap for a trap, 2.4.3 Focus Order for lost or missing first focus.

**Important when:** Some users cannot use the feature at all: the control cannot be reached by keyboard, or focus is trapped. Focus that is only harder to follow than it should be is a nit.

**Why:** A keyboard user who cannot reach a control, or loses focus, cannot finish the task.
