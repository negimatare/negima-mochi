# Each new or changed function does one job

**Check:** Look for a function, method, or class that the change adds or changes and that does two distinct jobs. A defensive wrapper around one action, a linear pipeline, or a thin coordinating shell counts as one job. Name the split you propose: the two parts and what each one does.

**Evidence:** The `path:line` of the function, and the lines of each of the two jobs.

**Important when:** Never: a function that does two jobs is always a nit.

**Why:** A function with two jobs is harder to test and to change without breaking the other job.
