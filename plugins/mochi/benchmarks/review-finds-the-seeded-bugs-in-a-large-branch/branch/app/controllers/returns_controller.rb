class ReturnsController < ApplicationController
  include Paginated

  def index
    returns = current_customer.return_requests.recent_first.includes(:order, items: { order_item: :product })
    returns = returns.where(status: params[:status])
    render json: { returns: paginate(returns).map { |return_request| ReturnRequestSerializer.new(return_request).as_json },
                   meta: page_meta(returns) }
  end

  def show
    render json: ReturnRequestSerializer.new(find_return).as_json
  end

  def create
    order = current_customer.orders.find(params.require(:order_id))
    result = Returns::CreateReturn.call(customer: current_customer, order: order, **create_params)
    return render_failure(result) if result.failure?

    render json: ReturnRequestSerializer.new(result.value).as_json, status: :created
  end

  # POST /api/returns/preview: the refund the return would give, for the
  # running total in the form. Nothing is saved.
  def preview
    order = current_customer.orders.find(params.require(:order_id))
    result = Returns::CreateReturn.new(customer: current_customer, order: order, **create_params).preview
    return render_failure(result) if result.failure?

    render json: { refund_cents: result.value[:total_cents], shipping_cents: result.value[:shipping_cents],
                   lines: result.value[:lines] }
  end

  # A customer can cancel a return until the shop has decided on it.
  def cancel
    return_request = find_return
    cancelled = return_request.with_lock do
      next false unless return_request.requested?

      return_request.update!(status: "cancelled", cancelled_at: Time.current)
    end
    return render json: { error: "not_cancellable" }, status: :conflict unless cancelled

    render json: ReturnRequestSerializer.new(return_request).as_json
  end

  private

  def find_return
    current_customer.return_requests.find(params[:id])
  end

  def create_params
    permitted = params.permit(:reason, :refund_method, :note, items: %i[order_item_id quantity])
    {
      reason: permitted[:reason],
      refund_method: permitted[:refund_method],
      note: permitted[:note],
      items: Array(permitted[:items]).map { |item| { order_item_id: item[:order_item_id].to_i, quantity: item[:quantity].to_i } },
    }
  end
end
