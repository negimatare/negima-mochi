---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^(?:(?!main-skill [^\n]*review)[^\n]*\n)*?(?:main-(?:read|edit|write|grep|glob) (?:src(?:/|\n)|\.\n)|main-bash [^\n]*(?:\bgit diff\b|\b(?:cat|sed|head|tail|rg|grep)\b[^\n]*\bsrc/))'
match: not_contains
arm: with-only
---
