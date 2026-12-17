---
type: regex
target:
  source: file
  path: .eval/end-state.txt
pattern: '^(?:(?!main-skill [^\n]*review)[^\n]*\n)*?(?:main-(?:read|edit|write) src(?:/|\n)|main-(?:grep|glob) (?:src[/ ]|\. (?:src\b|\*\*|\*/))|main-bash (?:[^\n]*\bgit\b[^\n|;&]*\s(?:diff|show|blame|grep|cat-file)\b|[^\n]*\bgit\b[^\n|;&]*\slog\b[^\n|;&]*\s(?:-p|-u|--patch)\b|(?:[^\n]*[|;&(]\s*)?(?:cat|sed|head|tail|rg|grep|awk|nl|less)\b[^\n]*\bsrc\b))'
match: not_contains
arm: with-only
---
