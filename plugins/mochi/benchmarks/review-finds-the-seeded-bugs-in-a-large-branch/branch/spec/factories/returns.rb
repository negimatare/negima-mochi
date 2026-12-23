FactoryBot.define do
  factory :order_item do
    order
    product
    quantity { 1 }
    unit_price_cents { product.price_cents }
  end

  factory :return_item do
    return_request
    order_item
    quantity { 1 }
  end

  factory :return_request do
    transient do
      order_item_quantity { 1 }
    end

    order { association :order, :delivered }
    customer { order.customer }
    status { "requested" }
    reason { "changed_mind" }
    refund_method { "original_payment" }

    after(:build) do |return_request, context|
      next if return_request.items.any?

      order_item = return_request.order.items.first
      return_request.items.build(order_item: order_item, quantity: context.order_item_quantity)
    end

    trait :approved do
      status { "approved" }
      approved_at { 1.day.ago }
      decided_by factory: :admin
    end

    trait :store_credit do
      refund_method { "store_credit" }
    end
  end

  factory :store_credit do
    customer
    source { association :return_request, customer: customer, order: association(:order, :delivered, customer: customer) }
    amount_cents { 2_000 }
    remaining_cents { amount_cents }
    expires_at { 6.months.from_now }

    after(:create) do |credit|
      credit.ledger_entries.create!(kind: "issue", amount_cents: credit.amount_cents, balance_after_cents: credit.amount_cents)
    end

    trait :expired do
      expires_at { 1.day.ago }
    end
  end
end
