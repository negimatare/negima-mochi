require "rails_helper"

RSpec.describe Returns::RefundReturn do
  let(:gateway) { PaymentGateway.client }
  let(:order) { create(:order, :delivered, item_count: 1, quantity: 2, shipping_cents: 499) }

  before { gateway.refunds.clear }

  it "refunds the card for the items, without shipping when the customer changed their mind" do
    return_request = create(:return_request, :approved, order: order, order_item_quantity: 2)

    result = described_class.call(return_request: return_request)

    expect(result).to be_success
    expect(return_request.reload).to have_attributes(status: "refunded", refund_cents: 3_600)
    expect(gateway.refunds).to contain_exactly(
      { charge_id: order.charge_id, amount_cents: 3_600, reference: "return-#{return_request.id}" },
    )
  end

  it "pays shipping back when the whole order was damaged" do
    return_request = create(:return_request, :approved, order: order, order_item_quantity: 2, reason: "damaged")

    described_class.call(return_request: return_request)

    expect(return_request.reload.refund_cents).to eq(3_600 + 499)
  end

  it "gives store credit instead when the customer chose it" do
    return_request = create(:return_request, :approved, :store_credit, order: order, order_item_quantity: 2)

    described_class.call(return_request: return_request)

    credit = order.customer.store_credits.sole
    expect(credit).to have_attributes(amount_cents: 3_600, remaining_cents: 3_600, source: return_request)
    expect(credit.ledger_entries.pluck(:kind, :amount_cents)).to eq([["issue", 3_600]])
    expect(gateway.refunds).to be_empty
  end

  it "pays nothing for a return that is not approved" do
    return_request = create(:return_request, order: order)

    result = described_class.call(return_request: return_request)

    expect(result.error).to eq(:not_approved)
    expect(return_request.reload.status).to eq("requested")
    expect(gateway.refunds).to be_empty
  end

  it "pays once when the parcel is scanned twice" do
    return_request = create(:return_request, :approved, order: order, order_item_quantity: 2)

    described_class.call(return_request: return_request)
    second = described_class.call(return_request: return_request)

    expect(second.error).to eq(:not_approved)
    expect(gateway.refunds.size).to eq(1)
  end

  it "keeps the return approved when the card refund fails" do
    return_request = create(:return_request, :approved, order: order, order_item_quantity: 2)
    allow(gateway).to receive(:refund).and_raise(PaymentGateway::Error, "processor down")

    result = described_class.call(return_request: return_request)

    expect(result.error).to eq(:refund_failed)
    expect(return_request.reload).to have_attributes(status: "approved", refund_cents: nil)
  end

  it "refunds a line less its share of the coupon" do
    order = create(:order, :delivered, item_count: 2, quantity: 1, discount_cents: 900)
    return_request = create(:return_request, :approved, order: order)

    described_class.call(return_request: return_request)

    # 1,800 of a 3,600 subtotal carries half of the 900 coupon.
    expect(return_request.reload.refund_cents).to eq(1_800 - 450)
  end

  it "records when the parcel arrived" do
    return_request = create(:return_request, :approved, order: order, order_item_quantity: 2)

    travel_to Time.zone.parse("2026-12-03 14:00") do
      described_class.call(return_request: return_request)
    end

    expect(return_request.reload).to have_attributes(received_at: Time.zone.parse("2026-12-03 14:00"),
                                                     refunded_at: Time.zone.parse("2026-12-03 14:00"))
  end

  it "gives credit that expires after the shop's validity" do
    return_request = create(:return_request, :approved, :store_credit, order: order, order_item_quantity: 2)

    travel_to Time.zone.parse("2026-12-03 14:00") do
      described_class.call(return_request: return_request)
    end

    expect(order.customer.store_credits.sole.expires_at).to eq(Time.zone.parse("2027-12-03 14:00"))
  end
end
