# Every claim about behaviour in docs, help text and descriptions holds

**Check:** Find every statement about behaviour in the diff's docs, user-facing descriptions, help text, and the pull request description when you are given it. Read what each one names and check that it holds: a direction of conversion, a format said to match another, a rule said to be enforced by a tool. Do not judge the wording of the text, only whether it is true.

**Evidence:** The `path:line` of the claim, and the `path:line` of the code or config that contradicts it.

**Important when:** The statement is false. A claim that is true but could be clearer is not a finding.

**Why:** A false doc sends users and maintainers to act on behaviour that does not exist.
