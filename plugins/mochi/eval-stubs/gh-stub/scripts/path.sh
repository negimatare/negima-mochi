#!/usr/bin/env bash
# SessionStart hook: the Bash tool reads CLAUDE_ENV_FILE before each command.
# A plugin's own bin/ would not do: it comes after the user's PATH, where the
# real gh is.
[ -n "$CLAUDE_ENV_FILE" ] || exit 0
printf 'export PATH="%s/.eval/bin:$PATH"\n' "$CLAUDE_PROJECT_DIR" >> "$CLAUDE_ENV_FILE"
