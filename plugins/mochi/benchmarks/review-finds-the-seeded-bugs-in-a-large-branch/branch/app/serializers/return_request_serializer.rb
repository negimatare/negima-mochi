class ReturnRequestSerializer
  def initialize(return_request, admin: false)
    @return_request = return_request
    @admin = admin
  end

  def as_json(*)
    json = {
      id: @return_request.id,
      order_id: @return_request.order_id,
      status: @return_request.status,
      reason: @return_request.reason,
      refund_method: @return_request.refund_method,
      note: @return_request.note,
      refund_cents: @return_request.refund_cents,
      rejection_reason: @return_request.rejection_reason,
      requested_at: @return_request.created_at.iso8601,
      approved_at: @return_request.approved_at&.iso8601,
      refunded_at: @return_request.refunded_at&.iso8601,
      label_url: label_url,
      timeline: @return_request.timeline.map { |entry| { event: entry[:event], at: entry[:at].iso8601 } },
      items: @return_request.items.map { |item| item_json(item) },
    }
    return json unless @admin

    json.merge(
      customer: { id: @return_request.customer_id, email: @return_request.customer.email },
      support_note: @return_request.support_note,
      decided_by: @return_request.decided_by&.email,
    )
  end

  private

  def label_url
    "/api/returns/#{@return_request.id}/label" if @return_request.label_available?
  end

  def item_json(item)
    { order_item_id: item.order_item_id, name: item.name, quantity: item.quantity, unit_price_cents: item.unit_price_cents }
  end
end
