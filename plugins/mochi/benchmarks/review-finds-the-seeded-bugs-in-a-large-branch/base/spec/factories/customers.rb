FactoryBot.define do
  factory :customer do
    sequence(:email) { |n| "customer#{n}@example.test" }
    name { "Robin Shopper" }
    password { "correct horse" }
    address_line1 { "12 Elm Street" }
    postcode { "10115" }
    city { "Springfield" }
  end

  factory :admin do
    sequence(:email) { |n| "admin#{n}@corner-shop.example" }
    password { "correct horse" }
  end
end
