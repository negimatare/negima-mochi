module Returns
  # An order line's part of the order's coupon, in cents. The coupon is
  # spread over the lines in proportion to their totals and rounded to the
  # nearest cent, so a line that is 40% of the subtotal carries 40% of the
  # coupon.
  module DiscountShare
    def self.call(order:, item_total_cents:)
      return 0 if order.discount_cents.zero?

      (order.discount_cents * item_total_cents).fdiv(order.subtotal_cents).round
    end
  end
end
