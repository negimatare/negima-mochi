# The card processor's API. In development and test it is replaced by
# PaymentGateway::Fake (config/initializers/payment_gateway.rb).
class PaymentGateway
  class Error < StandardError; end

  def self.client
    @client ||= new(api_key: ENV.fetch("PAYMENT_API_KEY"))
  end

  def initialize(api_key:)
    @api_key = api_key
  end

  # Charges the order's total. Returns the processor's charge ID.
  def charge(order:, token:)
    response = post("/charges", amount: order.total_cents, currency: "usd", source: token, reference: order.id)
    response.fetch("id")
  end

  # Refunds part or all of a charge. Returns the processor's refund ID. The
  # reference is an idempotency key: a second refund with a reference the
  # processor has seen returns the first refund and moves no money.
  def refund(charge_id:, amount_cents:, reference:)
    response = post("/refunds", charge: charge_id, amount: amount_cents, reference: reference)
    response.fetch("id")
  end

  private

  def post(path, body)
    response = Net::HTTP.post(URI("https://api.payments.example#{path}"), body.to_json,
                              "Authorization" => "Bearer #{@api_key}", "Content-Type" => "application/json")
    raise Error, "#{path} failed with #{response.code}" unless response.is_a?(Net::HTTPSuccess)

    JSON.parse(response.body)
  end
end
