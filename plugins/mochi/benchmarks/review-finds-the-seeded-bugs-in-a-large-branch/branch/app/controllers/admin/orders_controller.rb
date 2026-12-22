module Admin
  class OrdersController < BaseController
    include Paginated

    def index
      orders = Order.recent_first.includes(:customer, *OrderSerializer::PRELOAD)
      orders = orders.where(status: params[:status]) if params[:status].present?
      render json: { orders: paginate(orders).map { |order| OrderSerializer.new(order, admin: true).as_json },
                     meta: page_meta(orders) }
    end

    def show
      render json: OrderSerializer.new(Order.find(params[:id]), admin: true).as_json
    end

    def cancel
      order = Order.find(params[:id])
      return render json: { error: "not_cancellable" }, status: :conflict unless order.pending? || order.paid?

      Order.transaction do
        order.update!(status: "cancelled", cancelled_at: Time.current)
        # Credit spent on the order comes back as new credit, valid from today.
        Credits::IssueCredit.call(customer: order.customer, amount_cents: order.credit_cents, source: order) if order.credit_cents.positive?
      end
      render json: OrderSerializer.new(order, admin: true).as_json
    end
  end
end
