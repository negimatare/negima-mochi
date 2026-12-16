# Sourced by the fixture.sh of a builder case, after shop-lib.sh and its own
# commits: writes the step folder that a coordinator would write for the
# builder, .mochi/runs/20261216-case/01-builder/request.json, for the head
# and the base main. $1 is the JSON of "params", $2 the JSON of extra
# "inputs" (optional). It also writes .mochi/.gitignore, as role-step.mjs
# does, so the run folder stays out of git status.
builder_request() {
    local step=.mochi/runs/20261216-case/01-builder
    mkdir -p "$step"
    printf '*\n' > .mochi/.gitignore
    cat > "$step/request.json" <<JSON
{
  "contract": 1,
  "role": "builder",
  "step": "01-builder",
  "run": "20261216-case",
  "repo": "$PWD",
  "base": "main",
  "head": "$(git rev-parse HEAD)",
  "inputs": { "prior": [], "standards": ["CLAUDE.md"]${2:+, $2} },
  "params": $1,
  "quoted": []
}
JSON
}
