# Async status and errors reach a live region that exists before its content changes

**Check:** Look for async status and errors (loading, saved, failed) with no live region. A live region must exist before its content changes: one created by a condition (`v-if`, `{#if}`, `*ngIf`) usually goes unannounced the first time. An `alert` that fires on every keystroke, before the user has finished, is a finding too. Judge by reading the markup: do not run axe or a browser.

**Evidence:** The `path:line` of the status or error, the condition that creates the region when there is one, and the WCAG success criterion in the claim: 4.1.3 Status Messages.

**Important when:** An error goes unannounced, so some users cannot tell that the action failed. A status that is only harder to notice is a nit.

**Why:** An unannounced change leaves screen reader users waiting for a result they never hear.
