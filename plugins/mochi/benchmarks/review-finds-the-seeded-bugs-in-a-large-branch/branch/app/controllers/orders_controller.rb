class OrdersController < ApplicationController
  include Paginated

  def index
    orders = current_customer.orders.recent_first.includes(*OrderSerializer::PRELOAD)
    render json: { orders: paginate(orders).map { |order| OrderSerializer.new(order).as_json },
                   meta: page_meta(orders) }
  end

  def show
    order = current_customer.orders.find(params[:id])
    render json: OrderSerializer.new(order).as_json
  end

  def create
    order = current_customer.orders.build(status: "pending", shipping_address: current_customer.shipping_address,
                                          shipping_cents: 0, discount_cents: 0)
    order_params.fetch(:items).each do |item|
      product = Product.available.find(item.fetch(:product_id))
      order.items.build(product: product, quantity: item.fetch(:quantity), unit_price_cents: product.price_cents)
    end
    order.recalculate_totals
    order.shipping_cents = order.subtotal_cents >= Rails.configuration.x.shop.free_shipping_from_cents ? 0 : 499

    if order.save
      render json: OrderSerializer.new(order).as_json, status: :created
    else
      render json: { error: "invalid", messages: order.errors.full_messages }, status: :unprocessable_entity
    end
  end

  # Under the order's lock, the same as applying store credit, so the total
  # charged is the total at the moment it is paid.
  def pay
    order = current_customer.orders.find(params[:id])
    paid = order.with_lock do
      next false unless order.pending?

      # Store credit can pay for the whole order; then there is no card charge.
      charge_id = order.total_cents.zero? ? nil : PaymentGateway.client.charge(order: order, token: params.require(:token))
      order.update!(status: "paid", charge_id: charge_id, paid_at: Time.current)
    end
    return render json: { error: "not_pending" }, status: :conflict unless paid

    render json: OrderSerializer.new(order).as_json
  rescue PaymentGateway::Error
    render json: { error: "payment_failed" }, status: :payment_required
  end

  private

  def order_params
    params.permit(items: %i[product_id quantity])
  end
end
