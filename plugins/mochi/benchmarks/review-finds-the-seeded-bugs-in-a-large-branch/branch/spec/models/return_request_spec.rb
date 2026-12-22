require "rails_helper"

RSpec.describe ReturnRequest do
  it { is_expected.to validate_inclusion_of(:reason).in_array(ReturnRequest::REASONS) }
  it { is_expected.to validate_inclusion_of(:refund_method).in_array(ReturnRequest::REFUND_METHODS) }

  it "needs at least one item" do
    return_request = build(:return_request)
    return_request.items = []

    expect(return_request).not_to be_valid
    expect(return_request.errors[:items]).to include("can't be blank")
  end

  it "refuses an order of another customer" do
    return_request = build(:return_request, customer: create(:customer))

    expect(return_request).not_to be_valid
    expect(return_request.errors[:order]).to include("is not this customer's")
  end

  it "refunds an order paid with store credit as store credit only" do
    order = create(:order, :delivered, credit_cents: 500)

    card = build(:return_request, order: order, refund_method: "original_payment")
    credit = build(:return_request, order: order, refund_method: "store_credit")

    expect(card).not_to be_valid
    expect(card.errors[:refund_method]).to include("must be store credit for an order paid with store credit")
    expect(credit).to be_valid
  end

  it "has a label only while approved" do
    expect(build(:return_request).label_available?).to be(false)
    expect(build(:return_request, :approved).label_available?).to be(true)
    expect(build(:return_request, status: "refunded").label_available?).to be(false)
  end

  it "tells its steps in order" do
    travel_to Time.zone.parse("2026-12-01 10:00") do
      return_request = create(:return_request)
      return_request.update!(status: "approved", approved_at: 1.hour.from_now)
      return_request.update!(status: "refunded", received_at: 2.days.from_now, refunded_at: 2.days.from_now)

      expect(return_request.timeline.pluck(:event)).to eq(%w[requested approved received refunded])
      expect(return_request.timeline.first[:at]).to eq(Time.zone.parse("2026-12-01 10:00"))
    end
  end

  describe "item quantities" do
    let(:order) { create(:order, :delivered, quantity: 3) }
    let(:order_item) { order.items.first }

    it "refuses more than was bought" do
      return_request = build(:return_request, order: order, order_item_quantity: 4)

      expect(return_request).not_to be_valid
      expect(return_request.errors["items.quantity"]).to include("is more than the 3 left to return")
    end

    it "counts what an earlier open return already takes back" do
      create(:return_request, order: order, order_item_quantity: 2)

      second = build(:return_request, order: order, order_item_quantity: 2)

      expect(second).not_to be_valid
      expect(second.errors["items.quantity"]).to include("is more than the 1 left to return")
    end

    it "frees the items of a rejected or cancelled return" do
      create(:return_request, order: order, order_item_quantity: 3, status: "cancelled")

      expect(build(:return_request, order: order, order_item_quantity: 3)).to be_valid
    end
  end
end
