module Returns
  # Pays an approved return back once the warehouse has the parcel: store
  # credit, or a refund to the card the order was charged on. The status
  # change and the payment happen under the return's lock, so a second
  # "received" scan pays nothing.
  class RefundReturn
    def self.call(...)
      new(...).call
    end

    def initialize(return_request:)
      @return_request = return_request
    end

    def call
      result = nil
      @return_request.with_lock do
        result = refund
        raise ActiveRecord::Rollback if result.failure?
      end
      result
    end

    private

    def refund
      return Result.failure(:not_approved, "Only an approved return can be refunded") unless @return_request.approved?

      refund_cents = RefundCalculator.call(@return_request)
      paid = pay(refund_cents)
      return paid if paid.failure?

      @return_request.update!(status: "refunded", refund_cents: refund_cents, received_at: Time.current, refunded_at: Time.current)
      Result.success(@return_request)
    end

    def pay(refund_cents)
      return Result.success(nil) if refund_cents.zero?

      @return_request.refund_method == "store_credit" ? credit(refund_cents) : card_refund(refund_cents)
    end

    def credit(refund_cents)
      Credits::IssueCredit.call(customer: @return_request.customer, amount_cents: refund_cents, source: @return_request)
    end

    # The reference makes the processor's refund idempotent: if the update
    # after it fails and the scan is retried, no second refund goes out.
    def card_refund(refund_cents)
      refund_id = PaymentGateway.client.refund(
        charge_id: @return_request.order.charge_id, amount_cents: refund_cents, reference: "return-#{@return_request.id}",
      )
      @return_request.gateway_refund_id = refund_id
      Result.success(refund_id)
    rescue PaymentGateway::Error => error
      Result.failure(:refund_failed, "The card refund failed: #{error.message}")
    end
  end
end
