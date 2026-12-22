---
type: tool_used
tool: Bash
input_match: '(?:\b(\w+)=\S*order-exports-1-monthly-csv\b[\s\S]*findings-file\.mjs\s+init\b[^;&|\n]*--base[ =]\$\{?\1\b|findings-file\.mjs\s+init\b[^;&|\n]*--base[ =]\S*order-exports-1-monthly-csv\b|\b(\w+)=\S*findings-file\.mjs\b[\s\S]*\$\{?\2\}?\s+init\b[^;&|\n]*--base[ =]\S*order-exports-1-monthly-csv\b)'
min: 1
arm: with-only
---
