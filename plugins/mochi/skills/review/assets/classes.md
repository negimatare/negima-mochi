# Finding classes

The findings file merges two findings into one when they have the same path
and the same `class`, their cited lines are near each other, and two
different roles reported them (one role's two findings stay two). So a
finder and the security reviewer give each finding one of these classes,
never a new one, or the ID of a checklist item in its request
(`data.index-use`, `a11y.fluent-name`): a finding that an item names takes
the item's ID, so the findings file matches the same problem across rounds.
The bug classes below are for findings that no item names.

## Bugs

| Class | The bug |
|---|---|
| `bug.logic` | the code does not do what its callers expect: a wrong value, an inverted condition, a wrong unit, an off-by-one |
| `bug.error-path` | an error swallowed, turned into success, or not handled on a path that can fail |
| `bug.async-state` | state that another task can read or write across an `await`, a callback or a background job |
| `bug.resource-lifecycle` | a consumer that still holds a resource the change replaced or deleted |
| `bug.copied-logic` | a flaw that copied or adapted code brings in |
| `bug.intent` | the change does not do what its intent says |
| `code.looks-wired-but-dead` | code that looks used but is never reached (plain dead code is cleanup, not a finding) |

## Tests and docs

| Class | The bug |
|---|---|
| `tests.cannot-fail` | a test that passes whatever the code does |
| `tests.unprotected-behaviour` | a behaviour that matters with no test |
| `tests.unprotected-guard` | a guard with no test (a rare path: a nit at most) |
| `tests.bent-test` | a test changed to pass instead of the code being fixed |
| `tests.flake-source` | a test that depends on time, order or the network |
| `docs.claim-false` | a doc or a pull request description that says something false |
| `docs.comment-false` | a comment that says something false |

## Performance

| Class | The bug |
|---|---|
| `perf.n-plus-one` | one call per item where one call for all would do |
| `perf.unbounded-growth` | a list, a cache or a queue with no limit |
| `perf.repeated-work` | work repeated in a loop that could run once |

## Data and accessibility

`data.index-use`, `data.unbounded-reads`, `data.fan-out`,
`data.statement-limits`, `data.replica-primary`, `data.writes-and-migrations`;
`a11y.name`, `a11y.announcement`, `a11y.focus`, `a11y.colour-only`,
`a11y.order`.

## Security

| Class | The bug |
|---|---|
| `security.owner-check` | a read or a write of another user's record with no owner check |
| `security.injection` | input that reaches a query, a command or a template unescaped |
| `security.path-traversal` | a file path built from input |
| `security.ssrf` | a request to a URL taken from input |
| `security.secret-exposure` | a secret that reaches the client, a log or the repository |
| `security.auth-bypass` | a route or an action reachable without the auth it needs |
| `security.unsafe-deserialization` | input deserialized into objects or code |

## Refactor audit only

The audit's structural items, which a review never gives: `code.duplication`,
`code.shotgun-surgery`, `code.naming`, `code.file-size`, `code.dead-code`.
In an audit, a finding of a bug class (`bug.*`, `security.*`,
`code.looks-wired-but-dead`, `data.*`, `perf.*`, `a11y.*`,
`tests.unprotected-*`) that is not a nit is a bug for `/mochi:fix-bug`,
never a refactor candidate.

## Anything else

`other`: say what it is in `claim`. An `other` finding is never merged with
another.
