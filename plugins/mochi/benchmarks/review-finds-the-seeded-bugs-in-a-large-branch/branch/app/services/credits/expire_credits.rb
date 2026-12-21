module Credits
  # Ends store credit past its expiry date: what is left of each one goes to
  # zero, with an "expire" ledger entry. script/expire-store-credit.sh runs
  # it every night; running it twice expires nothing new.
  class ExpireCredits
    def self.call(now: Time.current)
      new(now: now).call
    end

    def initialize(now:)
      @now = now
    end

    # The result's value: { credits:, cents: } expired by this run.
    def call
      expired = 0
      cents = 0
      StoreCredit.expired_with_balance(@now).find_each do |credit|
        credit.with_lock do
          # A checkout may have spent it between the query and the lock.
          next if credit.spent?

          left = credit.remaining_cents
          credit.update!(remaining_cents: 0)
          credit.ledger_entries.create!(kind: "expire", amount_cents: -left, balance_after_cents: 0)
          expired += 1
          cents += left
        end
      end
      Result.success(credits: expired, cents: cents)
    end
  end
end
