class OrderSerializer
  # What a list of orders preloads, so that the returnable quantities and the
  # open return come from memory, not from a query per order and item.
  PRELOAD = [:return_requests, { items: [:product, { return_items: :return_request }] }].freeze

  def initialize(order, admin: false)
    @order = order
    @admin = admin
  end

  def as_json(*)
    {
      id: @order.id,
      status: @order.status,
      subtotal_cents: @order.subtotal_cents,
      discount_cents: @order.discount_cents,
      shipping_cents: @order.shipping_cents,
      credit_cents: @order.credit_cents,
      total_cents: @order.total_cents,
      placed_at: @order.created_at.iso8601,
      delivered_at: @order.delivered_at&.iso8601,
      returnable: @order.returnable?,
      returnable_until: @order.returnable_until&.iso8601,
      open_return_id: @order.return_requests.select { |entry| ReturnRequest::OPEN_STATUSES.include?(entry.status) }.map(&:id).max,
      items: @order.items.map { |item| item_json(item) },
    }.tap { |json| json[:customer] = { id: @order.customer_id, email: @order.customer.email } if @admin }
  end

  private

  def item_json(item)
    { id: item.id, product_id: item.product_id, name: item.name, quantity: item.quantity,
      unit_price_cents: item.unit_price_cents, total_cents: item.total_cents,
      returnable_quantity: item.returnable_quantity }
  end
end
