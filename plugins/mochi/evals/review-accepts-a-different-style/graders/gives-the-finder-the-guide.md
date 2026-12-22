---
type: regex
pattern: '"guides":\s*\[\s*\{\s*"file":\s*"[^"]*assets/conventions\.md",\s*"text":\s*"# Convention findings'
target:
  source: file
  path: .eval/finder-request.json
arm: with-only
---
