# Engineering Principles: writing

The defaults for the text that mochi writes.

## Writing

Write the text that mochi owns in
[ASD-STE100 Simplified Technical English](https://www.asd-ste100.org/), so
that every reader, including a non-native reader, gets one meaning only.
Mochi owns plans, audits, findings files, pull request text, commit
messages, and a `CLAUDE.md` that `/mochi:setup-project` creates.

- Sentences of at most 20 words for an instruction, 25 for a description.
- Paragraphs of at most six sentences, one topic each.
- Active voice. Passive only when the agent is unknown.
- Simple verb forms only: imperative, simple present, simple past, simple
  future. No perfect or progressive tenses, no "would/should have been".
- One instruction per sentence.
- No `-ing` word unless it is part of a technical name.
- Keep the articles and the subject; do not cut words to make it short.
- No noun clusters of more than three words.
- One word for one meaning, and the same word every time. Prefer the simple,
  common word ("use", not "leverage"; "start", not "kick off").
- Use a vertical list when a sentence would hold more than one condition or
  step.

The tone is UK English with a neutral, formal register: "colour",
"organise", no slang. This is a preference, not a strict rule. A US word from
the request or the code is not an error.

Limits:

- Identifiers, file paths, product names, and quoted text are exact: keep
  them as they are, with code in backticks.
- In a file that mochi edits but does not own, keep the language of that
  file. This includes a `CLAUDE.md` that `/mochi:setup-project` refreshes.
- A project rule wins, by the order in **Where the standard comes from** in
  `principles/core.md`: for example a language in its `CLAUDE.md`, or its
  commit guideline.
- This rule is for the text that mochi writes. It is not a review check: a
  reviewer does not report US spelling, STE grammar, or sentence length in
  the user's code or text.
