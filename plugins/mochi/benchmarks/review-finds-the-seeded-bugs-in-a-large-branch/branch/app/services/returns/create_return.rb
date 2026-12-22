module Returns
  # Opens a return for items of a delivered order. The items arrive as
  # [{ order_item_id:, quantity: }] from the request; each must be an item
  # of the order, once, with no more than is left to return.
  class CreateReturn
    def self.call(...)
      new(...).call
    end

    def initialize(customer:, order:, reason:, refund_method:, items:, note: nil)
      @customer = customer
      @order = order
      @reason = reason
      @refund_method = refund_method
      @items = items
      @note = note
    end

    def call
      checked = checked_return
      return checked if checked.failure?

      return_request = checked.value

      saved = ReturnRequest.transaction do
        # Two returns of one order at the same time would both see the full
        # quantity as returnable; the order's lock makes the second wait.
        @order.lock!
        return_request.save
      end
      return Result.failure(:invalid, return_request.errors.full_messages.to_sentence) unless saved

      Result.success(return_request)
    end

    # What the return would pay back, without saving it, for the form's
    # running total. The same checks as #call apply.
    def preview
      checked = checked_return
      return checked if checked.failure?
      return Result.failure(:invalid, checked.value.errors.full_messages.to_sentence) unless checked.value.valid?

      Result.success(RefundCalculator.new(checked.value).breakdown)
    end

    private

    def checked_return
      return Result.failure(:not_returnable, "This order can no longer be returned") unless @order.returnable?
      return Result.failure(:no_items, "Choose at least one item to return") if @items.empty?
      return Result.failure(:duplicate_items, "Each item can be listed once") if duplicate_items?

      return_request = build_return
      return Result.failure(:unknown_item, "An item is not part of this order") if return_request.nil?

      Result.success(return_request)
    end

    def duplicate_items?
      ids = @items.map { |item| item[:order_item_id] }
      ids.uniq.size != ids.size
    end

    def build_return
      return_request = @order.return_requests.build(
        customer: @customer, reason: @reason, refund_method: @refund_method, note: @note.presence, status: "requested",
      )
      @items.each do |item|
        order_item = @order.items.find { |candidate| candidate.id == item[:order_item_id] }
        return nil if order_item.nil?

        return_request.items.build(order_item: order_item, quantity: item[:quantity])
      end
      return_request
    end
  end
end
