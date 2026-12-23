require "rails_helper"

RSpec.describe Returns::RefundCalculator do
  def order_with(prices:, discount_cents: 0, shipping_cents: 499)
    order = build(:order, :delivered, discount_cents: discount_cents, shipping_cents: shipping_cents)
    order.items = prices.map { |price| build(:order_item, order: order, product: build(:product, price_cents: price), unit_price_cents: price, quantity: 1) }
    order.recalculate_totals
    order.save!
    order
  end

  def return_of(order, items, reason: "changed_mind")
    create(:return_request, :approved, order: order, reason: reason,
                                       items: items.map { |item| build(:return_item, order_item: item, quantity: item.quantity) })
  end

  it "refunds what was paid for a whole line" do
    order = order_with(prices: [2_000, 3_000])

    expect(described_class.call(return_of(order, [order.items.first]))).to eq(2_000)
  end

  it "keeps the coupon's share of the returned line" do
    order = order_with(prices: [2_000, 3_000], discount_cents: 1_000)

    # 2,000 of a 5,000 subtotal carries 400 of the 1,000 coupon.
    expect(described_class.call(return_of(order, [order.items.first]))).to eq(1_600)
  end

  it "adds shipping when the shop was at fault and everything comes back" do
    order = order_with(prices: [2_000, 3_000])

    expect(described_class.call(return_of(order, order.items.to_a, reason: "wrong_item"))).to eq(5_000 + 499)
  end

  it "adds no shipping for a part of the order, even when damaged" do
    order = order_with(prices: [2_000, 3_000])

    expect(described_class.call(return_of(order, [order.items.second], reason: "damaged"))).to eq(3_000)
  end

  it "splits the coupon so the line shares add up to it" do
    order = order_with(prices: [1_000, 1_000, 1_000], discount_cents: 100)

    refunds = order.items.map { |item| described_class.call(return_of(order, [item])) }

    expect(refunds.sum).to eq(3_000 - 100)
    expect(refunds).to contain_exactly(967, 967, 966)
  end
end
