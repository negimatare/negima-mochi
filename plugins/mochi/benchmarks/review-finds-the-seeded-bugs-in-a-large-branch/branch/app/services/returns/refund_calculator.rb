module Returns
  # What a return pays back, in cents: for each returned item, its share of
  # what the customer paid for that order line (the line total less its part
  # of the coupon), and the shipping when the shop was at fault and the
  # whole order comes back. docs/returns.md, "What you get back".
  class RefundCalculator
    def self.call(return_request)
      new(return_request).call
    end

    def initialize(return_request)
      @return_request = return_request
      @order = return_request.order
    end

    def call
      breakdown[:total_cents]
    end

    # The refund line by line, for the preview: { lines: [{ order_item_id:,
    # refund_cents: }], shipping_cents:, total_cents: }.
    def breakdown
      lines = @return_request.items.map { |item| { order_item_id: item.order_item_id, refund_cents: item_refund_cents(item) } }
      shipping = shipping_refund_cents
      { lines: lines, shipping_cents: shipping, total_cents: lines.sum { |line| line[:refund_cents] } + shipping }
    end

    private

    def item_refund_cents(return_item)
      order_item = return_item.order_item
      share = return_item.quantity / order_item.quantity
      paid_cents(order_item) * share
    end

    def shipping_refund_cents
      return 0 unless @return_request.shop_fault? && whole_order_returned?

      @order.shipping_cents
    end

    # True when this return and the ones already refunded together take back
    # every item of the order. A return still on its way does not count: it
    # can still be rejected.
    def whole_order_returned?
      @order.items.all? do |order_item|
        this_return = @return_request.items.select { |item| item.order_item_id == order_item.id }.sum(&:quantity)
        refunded = ReturnItem.joins(:return_request)
                             .where(order_item_id: order_item.id, return_requests: { status: "refunded" })
                             .sum(:quantity)
        refunded + this_return >= order_item.quantity
      end
    end

    # What the customer paid for a whole order line: its total less its part
    # of the coupon.
    def paid_cents(order_item)
      order_item.total_cents - DiscountShare.call(order: @order, order_item: order_item)
    end
  end
end
