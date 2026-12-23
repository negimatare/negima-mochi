module Returns
  # An order line's part of the order's coupon, in cents. The coupon is
  # spread over the lines in proportion to their totals, in the order the
  # lines were added. Each line gets the rounded share up to and including
  # it, less the rounded share before it, so the parts add up to the coupon
  # exactly and no refund can pay back a cent more than was charged.
  module DiscountShare
    def self.call(order:, order_item:)
      return 0 if order.discount_cents.zero?

      before = order.items.sort_by(&:id).take_while { |line| line.id != order_item.id }.sum(&:total_cents)
      share_of(order, before + order_item.total_cents) - share_of(order, before)
    end

    def self.share_of(order, cents)
      (order.discount_cents * cents).fdiv(order.subtotal_cents).round
    end
  end
end
