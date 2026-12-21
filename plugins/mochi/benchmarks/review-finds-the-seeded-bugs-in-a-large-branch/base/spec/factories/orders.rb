FactoryBot.define do
  factory :product do
    sequence(:name) { |n| "Stoneware mug #{n}" }
    sequence(:sku) { |n| "MUG-#{n}" }
    price_cents { 1_800 }
  end

  factory :order do
    customer
    status { "paid" }
    shipping_address { "12 Elm Street, 10115, Springfield" }
    subtotal_cents { 3_600 }
    discount_cents { 0 }
    shipping_cents { 499 }
    charge_id { "ch_#{SecureRandom.hex(6)}" }
    paid_at { 3.days.ago }

    transient do
      item_count { 1 }
      quantity { 2 }
    end

    after(:build) do |order, context|
      next if order.items.any?

      context.item_count.times do
        product = build(:product)
        order.items.build(product: product, quantity: context.quantity, unit_price_cents: product.price_cents)
      end
      order.recalculate_totals
    end

    trait :delivered do
      status { "delivered" }
      delivered_at { 2.days.ago }
    end
  end
end
