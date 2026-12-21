module Credits
  # Spends store credit on a pending order: the credit that expires first is
  # used first, and each debit gets a ledger entry. The amount is already
  # limited by the caller to the balance and the order's total, under the
  # order's lock (StoreCreditsController#apply); this service spreads it over
  # the credits and records it on the order.
  class RedeemCredit
    def self.call(...)
      new(...).call
    end

    def initialize(customer:, order:, amount_cents:)
      @customer = customer
      @order = order
      @amount_cents = amount_cents
    end

    def call
      return Result.success(0) if @amount_cents.zero?

      redeemed = 0
      StoreCredit.transaction do
        left = @amount_cents
        # FOR UPDATE: the nightly expiry and another checkout wait for this
        # one, and a credit that expired meanwhile drops out of `active`.
        @customer.store_credits.active.soonest_expiry_first.lock.each do |credit|
          break if left.zero?

          take = [credit.remaining_cents, left].min
          credit.update!(remaining_cents: credit.remaining_cents - take)
          credit.ledger_entries.create!(kind: "redeem", amount_cents: -take, order: @order,
                                        balance_after_cents: credit.remaining_cents)
          left -= take
          redeemed += take
        end
        @order.update!(credit_cents: @order.credit_cents + redeemed)
      end
      Result.success(redeemed)
    end
  end
end
