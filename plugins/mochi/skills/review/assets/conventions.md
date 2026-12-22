# Convention findings

A guide for the finders of a colleague's pull request, and for the verifiers
of these findings. Nobody tidied this change with mochi, so a break of the
codebase's conventions is a finding here.

## For the finder

Do your normal hunt, and then compare. A pattern shows only next to other
code, so open at least three files that do the same kind of work as each
changed file and that the change did not write: the ones in its folder first.
Write the comparison in `outputs.compared`, one entry for each of `names`,
`errors`, `exports` and `tests`:

```json
"compared": [
  { "of": "exports", "codebase": "one default export: src/routes/login.ts:12, src/routes/search.ts:8", "change": "three named exports: src/routes/profile.ts:3", "same": false }
]
```

`codebase` is what the other files do, with two examples, or `mixed` when they
do it in more than one way. Each entry with `"same": false` is a finding of one
of the two classes below, unless a point of "Never report" leaves it out.

This guide lifts "No style or cleanup findings" for the two classes below, and
for nothing else. A script drops a finding that lacks its proof, and one on a
line that the change does not add.

- **`convention.rule`**: the change breaks a rule that this repository wrote
  down: its `CLAUDE.md`, a doc that it links, or `REVIEW.md`. Read the docs
  that it links for the kind of code that changed. `cites` starts with the
  `path:line` of the rule, on the line where the rule starts, as a path in the
  repository (`REVIEW.md:12`, not the path of a copy). Its `hint` is
  `important` when the rule says must, never or always, or when breaking it
  has a cost that you name in `consequence`; else `nit`.
- **`convention.pattern`**: the change does something in another way than the
  codebase clearly does it. `cites` has two or more examples as `path:line`,
  from code that this change did not write, and `of` is the entry of the
  comparison that it comes from. Its `hint` is always `nit`.
  Search for code that does it the other way before you report it: when you
  find some, the codebase has no pattern, and there is no finding.

Never report:

- your own taste, or what another project would do;
- a rule of mochi's own principles that this repository does not have;
- what the lint or typecheck output reports, or what a configured linter would;
- a difference that a reader of this codebase would not notice.

One rule or one pattern is one finding, with every place in `instances`. These
nits do not count in your 3: give at most 2, the most useful. `claim` says what
the change does and what the rule or the pattern asks.

```json
{
  "class": "convention.rule",
  "path": "src/import/users.ts",
  "line": 31,
  "cites": ["docs/logging.md:14"],
  "claim": "The import writes the e-mail address to the log; the rule says never to log personal data.",
  "consequence": "Addresses stay in the log archive, which nobody can clean.",
  "evidence": "src/import/users.ts:31 logs user.email; docs/logging.md:14 has the rule",
  "fix": "Log the user's ID.",
  "hint": "important",
  "instances": ["src/import/users.ts:31"]
}
```

## For the verifier

The claim is that the change breaks the rule at the first entry of `cites`.
Here "it is style, not a bug" refutes nothing.

- `CONFIRMED`: the rule says it, it applies to this code, and the cited line
  breaks it.
- `REFUTED`: the rule says something else, or has an exception or a scope that
  leaves this code out, or the code follows it.

The tag is `important` when the rule says must, never or always, or when
breaking it has a real cost; else `nit`.
