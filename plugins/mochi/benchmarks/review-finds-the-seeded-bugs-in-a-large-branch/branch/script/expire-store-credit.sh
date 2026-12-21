#!/usr/bin/env bash
# Ends store credit past its expiry date (docs/returns.md, "Store credit").
# Cron runs it nightly on the app host at 02:15 UTC; running it twice
# expires nothing new.
#
#   script/expire-store-credit.sh            # production
#   RAILS_ENV=staging script/expire-store-credit.sh
#   script/expire-store-credit.sh --dry-run  # count what would expire, change nothing
set -euo pipefail

dry_run=false
case "${1:-}" in
  "") ;;
  --dry-run) dry_run=true ;;
  *)
    echo "usage: $0 [--dry-run]" >&2
    exit 2
    ;;
esac

cd "$(dirname "$0")/.."
export RAILS_ENV="${RAILS_ENV:-production}"

log_dir="log"
log_file="$log_dir/expire-store-credit.log"
mkdir -p "$log_dir" tmp

stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }

if [ "$dry_run" = true ]; then
  bin/rails runner 'scope = StoreCredit.expired_with_balance; puts "would expire #{scope.count} credits, #{scope.sum(:remaining_cents)} cents"'
  exit 0
fi

# One run at a time: a slow run must not overlap the next night's.
exec 9>"tmp/expire-store-credit.lock"
if ! flock -n 9; then
  echo "$(stamp) skipped: another run holds the lock" >> "$log_file"
  exit 0
fi

echo "$(stamp) start ($RAILS_ENV)" >> "$log_file"
bin/rails runner 'expired = Credits::ExpireCredits.call.value; puts "expired #{expired[:credits]} credits, #{expired[:cents]} cents"' \
  >> "$log_file" 2>&1
echo "$(stamp) done" >> "$log_file"
