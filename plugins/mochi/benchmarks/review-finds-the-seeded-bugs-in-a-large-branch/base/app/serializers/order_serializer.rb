class OrderSerializer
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
      total_cents: @order.total_cents,
      placed_at: @order.created_at.iso8601,
      delivered_at: @order.delivered_at&.iso8601,
      items: @order.items.map { |item| item_json(item) },
    }.tap { |json| json[:customer] = { id: @order.customer_id, email: @order.customer.email } if @admin }
  end

  private

  def item_json(item)
    { id: item.id, product_id: item.product_id, name: item.name, quantity: item.quantity,
      unit_price_cents: item.unit_price_cents, total_cents: item.total_cents }
  end
end
