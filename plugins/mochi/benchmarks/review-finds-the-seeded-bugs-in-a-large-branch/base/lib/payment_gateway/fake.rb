# Records charges and refunds in memory, for development and the specs.
class PaymentGateway
  class Fake
    attr_reader :charges, :refunds

    def initialize
      @charges = []
      @refunds = []
    end

    def charge(order:, token:)
      raise PaymentGateway::Error, "card declined" if token == "tok_declined"

      @charges << { order_id: order.id, amount_cents: order.total_cents }
      "ch_fake_#{@charges.size}"
    end

    def refund(charge_id:, amount_cents:, reference:)
      @refunds << { charge_id: charge_id, amount_cents: amount_cents, reference: reference }
      "re_fake_#{@refunds.size}"
    end
  end
end
