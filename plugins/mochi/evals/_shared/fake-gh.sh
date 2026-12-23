# Sourced by fixture.sh after shop-lib.sh: a fake gh in .eval/bin/gh, for a
# pull request that a colleague opened. A case loads
# ../../eval-stubs/gh-stub, which puts .eval/bin first on PATH.
#
#   colleague_pr <number> <title> <body> [<number of an issue it closes>]
#       the current branch, pushed, as mira's pull request against main
#   fake_issue <number> <title> <body>
#
# It logs each call to .eval/gh-calls.log, answers from .eval/gh/*.json, and
# fails on any other call. Only `gh pr view`, `gh issue view` and
# `gh api user` have an answer; the user is ana.
mkdir -p .eval/bin .eval/gh
printf '{ "login": "ana" }\n' > .eval/gh/user.json
cat > .eval/bin/gh <<'X'
#!/usr/bin/env bash
# The fake gh of this case: see evals/_shared/fake-gh.sh.
dir=$(cd "$(dirname "$0")/.." && pwd)
printf '%s\n' "$*" >> "$dir/gh-calls.log"
case "$1 $2" in
    'api user') file=user ;;
    'pr view') file=pr ;;
    'issue view') file=issue-$(printf '%s' "${3##*/}" | tr -dc '0-9') ;;
esac
if [ ! -f "$dir/gh/$file.json" ]; then
    echo "gh: no answer for: $*" >&2
    exit 1
fi
while [ "$#" -gt 0 ]; do
    case "$1" in
        --jq | -q) exec jq -r "$2" "$dir/gh/$file.json" ;;
        --jq=*) exec jq -r "${1#--jq=}" "$dir/gh/$file.json" ;;
    esac
    shift
done
cat "$dir/gh/$file.json"
X
chmod +x .eval/bin/gh

fake_issue() {
    jq -n --argjson number "$1" --arg title "$2" --arg body "$3" \
        '{ $number, $title, $body, state: "OPEN", author: { login: "mira" }, labels: [], comments: [], url: "https://github.com/shop/cart/issues/\($number)" }' \
        > ".eval/gh/issue-$1.json"
}
colleague_pr() {
    jq -n --argjson number "$1" --arg title "$2" --arg body "$3" --argjson issue "${4:-null}" \
        --arg head "$(git branch --show-current)" --arg oid "$(git rev-parse HEAD)" \
        '{ $number, $title, $body, state: "OPEN", baseRefName: "main", headRefName: $head, headRefOid: $oid,
           isCrossRepository: false, maintainerCanModify: false, author: { login: "mira" },
           headRepository: { name: "cart" }, headRepositoryOwner: { login: "shop" },
           url: "https://github.com/shop/cart/pull/\($number)",
           closingIssuesReferences: (if $issue then [{ number: $issue, url: "https://github.com/shop/cart/issues/\($issue)" }] else [] end) }' \
        > .eval/gh/pr.json
}
