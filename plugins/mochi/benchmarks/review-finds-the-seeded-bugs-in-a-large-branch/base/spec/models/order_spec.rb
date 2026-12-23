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

  it "marks an order delivered at a time" do
    order = create(:order)
    at = Time.zone.parse("2026-11-02 10:00")

    order.mark_delivered!(at: at)

    expect(order.reload).to have_attributes(status: "delivered", delivered_at: at)
  end
end
