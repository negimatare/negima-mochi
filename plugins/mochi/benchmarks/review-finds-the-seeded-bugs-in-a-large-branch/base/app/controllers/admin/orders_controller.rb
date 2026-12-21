module Admin
  class OrdersController < BaseController
    include Paginated

    def index
      orders = Order.recent_first.includes(:customer)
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

      order.update!(status: "cancelled", cancelled_at: Time.current)
      render json: OrderSerializer.new(order, admin: true).as_json
    end
  end
end
