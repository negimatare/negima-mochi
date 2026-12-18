# Each rule has one home

**Check:** Look for knowledge repeated across handlers, components, or parallel representations: the same rule, threshold, format or mapping written out in more than one place. Name the home the rule should have, reusing an existing seam when one owns it. A helper that leaves the callers still repeating the rule is not a fix.

**Evidence:** The `path:line` of each copy, and the line of each that holds the rule.

**Important when:** A change to the rule must edit every copy, and a copy that is missed gives a wrong result: money, access, or data that users see.

**Why:** Each copy drifts on its own, so a change to the rule fixes some paths and leaves the others wrong.
