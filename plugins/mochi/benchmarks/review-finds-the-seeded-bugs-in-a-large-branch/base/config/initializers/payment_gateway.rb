# Development and test never call the card processor.
unless Rails.env.production?
  require Rails.root.join("lib/payment_gateway/fake")
  PaymentGateway.instance_variable_set(:@client, PaymentGateway::Fake.new)
end
