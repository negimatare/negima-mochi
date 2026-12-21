require "csv"

module Admin
  class ReturnsController < BaseController
    include Paginated

    CSV_HEADERS = ["Return", "Order", "Customer", "Refunded at", "Method", "Amount"].freeze

    def index
      returns = filtered(ReturnRequest.recent_first.includes(:customer, :order, items: { order_item: :product }))
      render json: { returns: paginate(returns).map { |return_request| serialize(return_request) },
                     meta: page_meta(returns) }
    end

    # GET /api/admin/returns/export.csv?from=2026-12-01&to=2026-12-31: the
    # refunded returns of a period, for the accountants.
    def export
      from = Date.iso8601(params.require(:from)).beginning_of_day
      to = Date.iso8601(params.require(:to)).end_of_day
      returns = ReturnRequest.where(status: "refunded", refunded_at: from..to).includes(:customer).order(:refunded_at, :id)
      send_data refunds_csv(returns), filename: "refunds-#{params[:from]}-#{params[:to]}.csv", type: "text/csv"
    rescue Date::Error
      render json: { error: "bad_date", message: "Dates are YYYY-MM-DD" }, status: :bad_request
    end

    def show
      render json: serialize(find_return)
    end

    def approve
      render_result Returns::DecideReturn.call(return_request: find_return, admin: current_admin, decision: :approve)
    end

    def reject
      render_result Returns::DecideReturn.call(return_request: find_return, admin: current_admin, decision: :reject,
                                               reason: params[:reason])
    end

    # PATCH /api/admin/returns/:id/note: support's own note, which the
    # customer never sees.
    def note
      return_request = find_return
      if return_request.update(support_note: params[:support_note].to_s.strip.presence)
        render json: serialize(return_request)
      else
        render json: { error: "invalid", message: return_request.errors.full_messages.to_sentence }, status: :unprocessable_entity
      end
    end

    # The warehouse scanned the parcel in: pay the return back.
    def receive
      render_result Returns::RefundReturn.call(return_request: find_return)
    end

    private

    def find_return
      ReturnRequest.find(params[:id])
    end

    # ?status= and ?q=, where q is an order number or part of an email.
    def filtered(returns)
      returns = returns.where(status: params[:status]) if params[:status].present?
      query = params[:q].to_s.strip
      return returns if query.empty?
      return returns.where(order_id: query.delete_prefix("#").to_i) if query.match?(/\A#?\d+\z/)

      returns.joins(:customer).where("customers.email ILIKE ?", "%#{ReturnRequest.sanitize_sql_like(query)}%")
    end

    # One row per refunded return, amounts in dollars with two decimals as
    # the accounting sheet expects.
    def refunds_csv(returns)
      CSV.generate do |csv|
        csv << CSV_HEADERS
        returns.each do |return_request|
          csv << [
            return_request.id,
            return_request.order_id,
            csv_text(return_request.customer.email),
            return_request.refunded_at.iso8601,
            return_request.refund_method == "store_credit" ? "Store credit" : "Card",
            format("%.2f", return_request.refund_cents / 100.0),
          ]
        end
      end
    end

    # A cell that starts with = + - or @ runs as a formula in a spreadsheet;
    # a leading quote keeps it text.
    def csv_text(value)
      value.to_s.start_with?("=", "+", "-", "@") ? "'#{value}" : value
    end

    def serialize(return_request)
      ReturnRequestSerializer.new(return_request, admin: true).as_json
    end

    def render_result(result)
      return render json: { error: result.error, message: result.message }, status: :unprocessable_entity if result.failure?

      render json: serialize(result.value)
    end
  end
end
