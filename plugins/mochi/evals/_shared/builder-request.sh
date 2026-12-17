# Sourced by the fixture.sh of a builder case, after shop-lib.sh. Call
# builder_request after the case's own commits: it writes the step folder
# that a coordinator would write for the builder,
# .mochi/runs/20261216-case/01-builder/request.json, for HEAD and the base
# main, through the plugin's role-step.mjs, so a request that breaks the
# role contract fails the fixture. role-step.mjs also writes
# .mochi/.gitignore, so the run folder stays out of git status.
#
# $1 is the JSON object of "params". $2 is the JSON object of "inputs"
# (optional; { "standards": ["CLAUDE.md"] } when not given).
builder_request() {
    local role_step inputs='{ "standards": ["CLAUDE.md"] }'
    role_step="$(dirname "${BASH_SOURCE[0]}")/../../scripts/role-step.mjs"
    [ -z "${2:-}" ] || inputs=$2
    node "$role_step" builder --run 20261216-case --head "$(git rev-parse HEAD)" --base main --repo "$PWD" --stdin >/dev/null <<JSON
{ "inputs": $inputs, "params": $1 }
JSON
}
