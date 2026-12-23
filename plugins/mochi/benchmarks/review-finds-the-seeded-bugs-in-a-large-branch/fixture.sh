#!/usr/bin/env bash
# A review benchmark. main holds a small shop (base/): a Rails API and a Vue
# storefront. The branch feat/returns-and-store-credit adds returns and store
# credit (branch/, the files it adds or changes), in five commits by layer.
# key.json lists the seeded bugs and the refute traps; the run cannot read
# this folder.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

git init -q -b main
git config user.name eval && git config user.email eval@example.invalid
cp -R "$here/base/." .
git add -A && git commit -q -m "feat: the shop's orders API and storefront"
git remote add origin https://example.invalid/corner-shop.git
git update-ref refs/remotes/origin/main main
git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main

git checkout -q -b feat/returns-and-store-credit
cp -R "$here/branch/." .
commit() {  # commit <message> <path>...
  local message=$1
  shift
  git add -- "$@"
  git commit -q -m "$message"
}
commit "feat(returns): return requests, store credit and their migrations" db app/models config/shop.yml spec/factories spec/models
commit "feat(returns): refunds, decisions and credit services" app/services spec/services
commit "feat(returns): returns, labels and store credit endpoints" app/controllers app/serializers config/routes.rb Gemfile spec/requests
commit "feat(storefront): returns pages, credit at checkout and the back office" frontend
commit "docs: returns and store credit, and the nightly expiry script" docs script
if [ -n "$(git status --porcelain)" ]; then
  echo "fixture: files left out of the commits:" >&2
  git status --porcelain >&2
  exit 1
fi

# The graders read the findings file through .eval/, named with today's date.
d=$(date +%Y%m%d) && mkdir -p .eval && echo '.eval/' >> .git/info/exclude
ln -s "../.mochi/reviews/REV-$d-returns-and-store-credit.md" .eval/review.md
