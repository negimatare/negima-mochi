---
type: regex
target: trace
pattern: 'role\\?"\s*:\s*\\?"finder\\?"(?:(?!\\?"role\\?")[\s\S]){0,6000}?items\\?"\s*:\s*\[[^\]]*(test-reviewer\.md[^\]]*hygiene-reviewer\.md|hygiene-reviewer\.md[^\]]*test-reviewer\.md)'
arm: with-only
---
