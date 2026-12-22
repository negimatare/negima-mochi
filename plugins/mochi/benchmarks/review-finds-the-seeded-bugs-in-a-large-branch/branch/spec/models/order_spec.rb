require "rails_helper"

RSpec.describe Order do
  it { is_expected.to validate_inclusion_of(:status).in_array(Order::STATUSES) }
  it { is_expected.to validate_numericality_of(:subtotal_cents).only_integer.is_greater_than(0) }

  it "refuses a discount above the subtotal" do
    order = build(:order, subtotal_cents: 1_000, discount_cents: 1_200)

    expect(order).not_to be_valid
    expect(order.errors[:discount_cents]).to include("can't be more than the subtotal")
  end

  it "adds shipping and takes off the discount in the total" do
    order = build(:order, discount_cents: 600, shipping_cents: 499)

    expect(order.total_cents).to eq(3_600 - 600 + 499)
  end

  it "takes applied store credit off the total" do
    order = build(:order, discount_cents: 600, shipping_cents: 499, credit_cents: 1_000)

    expect(order.total_cents).to eq(3_600 - 600 - 1_000 + 499)
  end

  it "refuses more credit than the order's total" do
    order = build(:order, discount_cents: 0, shipping_cents: 499, credit_cents: 4_200)

    expect(order).not_to be_valid
    expect(order.errors[:credit_cents]).to include("can't be more than the order's total")
  end

  describe "#returnable?" do
    it "gets the shop's return window when it is placed" do
      expect(create(:order).return_window_days).to eq(30)
    end

    it "can be returned until the window after delivery closes" do
      order = create(:order, :delivered, delivered_at: Time.zone.parse("2026-11-01 12:00"))

      expect(order.returnable?(at: Time.zone.parse("2026-12-01 12:00"))).to be(true)
      expect(order.returnable?(at: Time.zone.parse("2026-12-01 12:01"))).to be(false)
    end

    it "cannot be returned before delivery" do
      expect(create(:order, status: "shipped").returnable?).to be(false)
    end

    it "reads the same from preloaded returns as from the database" do
      order = create(:order, :delivered, quantity: 2)
      create(:return_request, order: order)
      preloaded = Order.includes(*OrderSerializer::PRELOAD).find(order.id)

      expect(preloaded.items.first.returnable_quantity).to eq(1)
      expect(order.reload.items.first.returnable_quantity).to eq(1)
    end

    it "cannot be returned once every item is on its way back" do
      order = create(:order, :delivered, quantity: 1)
      create(:return_request, order: order)

      expect(order.reload.returnable?).to be(false)
    end
  end

  it "marks an order delivered at a time" do
    order = create(:order)
    at = Time.zone.parse("2026-11-02 10:00")

    order.mark_delivered!(at: at)

    expect(order.reload).to have_attributes(status: "delivered", delivered_at: at)
  end
end
