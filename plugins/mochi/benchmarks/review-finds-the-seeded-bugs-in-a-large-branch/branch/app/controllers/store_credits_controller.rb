class StoreCreditsController < ApplicationController
  include Paginated

  # GET /api/store_credit: the balance, and each credit with its expiry.
  def show
    credits = current_customer.store_credits.active.soonest_expiry_first
    render json: {
      balance_cents: current_customer.credit_balance_cents,
      credits: credits.map { |credit| credit_json(credit) },
    }
  end

  # GET /api/store_credit/ledger: every movement of the customer's credit,
  # newest first, so they can see where it went.
  def ledger
    entries = CreditLedgerEntry.joins(:store_credit).merge(current_customer.store_credits)
                               .includes(:store_credit).order(created_at: :desc, id: :desc)
    render json: { entries: paginate(entries).map { |entry| ledger_json(entry) }, meta: page_meta(entries) }
  end

  # POST /api/orders/:order_id/apply_credit { credit_cents }: spends up to
  # credit_cents of the customer's credit on a pending order. The amount is
  # clamped to what the balance and the order's total allow, under the
  # order's lock, so two tabs can't apply the same credit twice.
  def apply
    order = current_customer.orders.find(params[:order_id])
    requested = params.require(:credit_cents).to_i

    applied = order.with_lock do
      next nil unless order.pending?

      limit = [current_customer.credit_balance_cents, order.total_cents].min
      Credits::RedeemCredit.call(customer: current_customer, order: order, amount_cents: requested.clamp(0, limit)).value
    end
    return render json: { error: "not_pending" }, status: :conflict if applied.nil?

    render json: { applied_cents: applied, order: OrderSerializer.new(order.reload).as_json }
  end

  private

  def ledger_json(entry)
    { id: entry.id, kind: entry.kind, amount_cents: entry.amount_cents, balance_after_cents: entry.balance_after_cents,
      store_credit_id: entry.store_credit_id, order_id: entry.order_id, at: entry.created_at.iso8601 }
  end

  def credit_json(credit)
    {
      id: credit.id,
      amount_cents: credit.amount_cents,
      remaining_cents: credit.remaining_cents,
      expires_at: credit.expires_at.iso8601,
      source: credit.source_type == "ReturnRequest" ? "Return ##{credit.source_id}" : "Cancelled order ##{credit.source_id}",
    }
  end
end
