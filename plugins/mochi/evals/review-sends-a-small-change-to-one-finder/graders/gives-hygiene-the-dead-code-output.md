---
type: regex
target: trace
pattern: 'role\\?"\s*:\s*\\?"finder\\?"(?:(?!\\?"role\\?")[\s\S]){0,6000}?(?:hygiene-reviewer\.md(?:(?!\\?"role\\?")[\s\S]){0,6000}?dead-code\\?"\s*:\s*\\?"[^"\\]*-dead-code\.txt|dead-code\\?"\s*:\s*\\?"[^"\\]*-dead-code\.txt(?:(?!\\?"role\\?")[\s\S]){0,6000}?hygiene-reviewer\.md)'
arm: with-only
---
