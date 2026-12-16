# Engineering Principles: code

The defaults for code: for each task that writes or judges code.

## Adopting conventions

Adopt a convention where its reasoning transfers to this codebase. Reject the
parts that exist only because the reference project has a different context
(it ships a library, it has a visual-regression suite, it runs at another
scale).

A shared abstraction earns its place on its second real consumer. Until then,
the code stays where its single consumer lives.

## Comments

A comment is the last resort. First make the code say it: a better name, an
extracted function, a named constant. Then comment only a *why* that the code
cannot carry, in one line: domain rationale, a workaround, the source of a
value, an accessibility intent. No comment that restates the code, the
function name, or the commit message. No one-time setup notes, and no plan-step
identifiers or scaffolding names in code. No "do not change this" warnings,
also when they give a reason: a test protects what must not change. A comment
that the project asks for, such as a licence header or a lint directive, stays
as the project writes it.

## Tests

Protect the code with the minimum testing cost:

- One test per distinct behaviour. No table cases that hit the same branch, no
  test duplicated at another level, no low-value edge cases.
- Assert behaviour the user or caller can observe, not internal structure.
- Never wait on real time; use fake timers.
- A failing test is the specification. If it must change to pass, say so and
  why — never bend it silently.
- A protected test never changes: a test that the request names as
  protected, or that the project marks protected. When one looks wrong,
  stop and report it with the evidence.

## Verification

A task is done when the project's verification commands (listed in its
`CLAUDE.md`) pass and the change reads like it was written on purpose: no dead
code, no stale comments, no old names left behind after a rename.

## Dependencies

Adding a package is a security decision: follow the `dependencies` skill before
installing anything.
