---
type: regex
target: trace
pattern: 'role\\?"\s*:\s*\\?"finder\\?"(?:(?!\\?"role\\?")[\s\S]){0,6000}?notes\\?"\s*:\s*\\?"[^"\\]*\btidy\b'
arm: with-only
---
