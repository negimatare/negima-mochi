# Async status changes are announced

**Check:** Flag an async status change (loading, connected, an error, results) with no live region. The fix uses a `role="status"` or polite live region that the app already has. An announcement that fires on every render is a finding too.

**Evidence:** The `path:line` where the status changes and where it renders, the live region it should reach, and the WCAG 2.2 success criterion it breaks. Judge from the code: do not run axe or a browser.

**Important when:** Some users cannot use the feature at all, for example an error that is never announced. A status that is only harder to follow than it should be, or polish, is a nit.

**Why:** A screen-reader user does not learn of a status change that no live region announces.
