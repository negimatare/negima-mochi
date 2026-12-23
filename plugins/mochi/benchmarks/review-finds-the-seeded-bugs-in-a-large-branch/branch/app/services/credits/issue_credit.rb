module Credits
  # Gives a customer new store credit: from a refunded return, or back from
  # a cancelled order that had credit applied. It is valid for the shop's
  # store_credit_valid_days (config/shop.yml).
  class IssueCredit
    def self.call(...)
      new(...).call
    end

    def initialize(customer:, amount_cents:, source:, now: Time.current)
      @customer = customer
      @amount_cents = amount_cents
      @source = source
      @now = now
    end

    def call
      return Result.failure(:invalid_amount, "Credit must be a positive amount") unless @amount_cents.positive?

      credit = nil
      StoreCredit.transaction do
        credit = @customer.store_credits.create!(
          source: @source, amount_cents: @amount_cents, remaining_cents: @amount_cents,
          expires_at: @now + Rails.configuration.x.shop.store_credit_valid_days.days,
        )
        credit.ledger_entries.create!(kind: "issue", amount_cents: @amount_cents, balance_after_cents: @amount_cents)
      end
      Result.success(credit)
    end
  end
end
