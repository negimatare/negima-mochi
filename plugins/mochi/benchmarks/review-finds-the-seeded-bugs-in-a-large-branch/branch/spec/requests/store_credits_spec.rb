require "rails_helper"

RSpec.describe "Store credit" do
  let(:customer) { create(:customer) }
  let(:order) { create(:order, customer: customer, status: "pending", charge_id: nil, paid_at: nil, quantity: 2, shipping_cents: 499) }

  before { sign_in(customer) }

  it "shows the balance and each credit" do
    create(:store_credit, customer: customer, amount_cents: 1_500)
    create(:store_credit, :expired, customer: customer)

    get "/api/store_credit"

    expect(response.parsed_body["balance_cents"]).to eq(1_500)
    expect(response.parsed_body["credits"]).to contain_exactly(include("remaining_cents" => 1_500))
  end

  describe "GET /api/store_credit/ledger" do
    it "lists the customer's credit movements, newest first" do
      credit = create(:store_credit, customer: customer, amount_cents: 2_000)
      travel 1.minute do
        Credits::RedeemCredit.call(customer: customer, order: order, amount_cents: 500)
      end
      create(:store_credit)

      get "/api/store_credit/ledger"

      expect(response.parsed_body["entries"].map { |entry| entry.values_at("kind", "amount_cents", "balance_after_cents") })
        .to eq([["redeem", -500, 1_500], ["issue", 2_000, 2_000]])
      expect(response.parsed_body["entries"].pluck("store_credit_id").uniq).to eq([credit.id])
      expect(response.parsed_body["meta"]).to include("total" => 2)
    end
  end

  describe "POST /api/orders/:order_id/apply_credit" do
    it "applies the amount asked for" do
      create(:store_credit, customer: customer, amount_cents: 2_000)

      post "/api/orders/#{order.id}/apply_credit", params: { credit_cents: 1_200 }, as: :json

      expect(response.parsed_body["applied_cents"]).to eq(1_200)
      expect(response.parsed_body["order"]).to include("credit_cents" => 1_200, "total_cents" => 3_600 + 499 - 1_200)
      expect(customer.credit_balance_cents).to eq(800)
    end

    it "applies no more than the balance" do
      create(:store_credit, customer: customer, amount_cents: 1_000)

      post "/api/orders/#{order.id}/apply_credit", params: { credit_cents: 3_000 }, as: :json

      expect(response.parsed_body["applied_cents"]).to eq(1_000)
    end

    it "applies no more than the order's total" do
      create(:store_credit, customer: customer, amount_cents: 9_000)

      post "/api/orders/#{order.id}/apply_credit", params: { credit_cents: 9_000 }, as: :json

      expect(response.parsed_body["applied_cents"]).to eq(3_600 + 499)
      expect(response.parsed_body["order"]["total_cents"]).to eq(0)
    end

    it "applies nothing for a negative amount" do
      credit = create(:store_credit, customer: customer, amount_cents: 1_000)

      post "/api/orders/#{order.id}/apply_credit", params: { credit_cents: -500 }, as: :json

      expect(response.parsed_body["applied_cents"]).to eq(0)
      expect(credit.reload.remaining_cents).to eq(1_000)
    end

    it "lets credit pay the whole order, with no card charge" do
      create(:store_credit, customer: customer, amount_cents: 9_000)
      post "/api/orders/#{order.id}/apply_credit", params: { credit_cents: 9_000 }, as: :json

      post "/api/orders/#{order.id}/pay", params: { token: "tok_unused" }, as: :json

      expect(response.parsed_body).to include("status" => "paid", "total_cents" => 0)
      expect(order.reload.charge_id).to be_nil
      expect(PaymentGateway.client.charges.map { |charge| charge[:order_id] }).not_to include(order.id)
    end

    it "refuses an order that is already paid" do
      create(:store_credit, customer: customer)
      order.update!(status: "paid")

      post "/api/orders/#{order.id}/apply_credit", params: { credit_cents: 500 }, as: :json

      expect(response).to have_http_status(:conflict)
      expect(order.reload.credit_cents).to eq(0)
    end

    it "is a 404 for another customer's order" do
      post "/api/orders/#{create(:order, status: "pending").id}/apply_credit", params: { credit_cents: 500 }, as: :json

      expect(response).to have_http_status(:not_found)
    end
  end

  describe "when support cancels an order paid partly with credit" do
    it "gives the credit back as a new credit" do
      create(:store_credit, customer: customer, amount_cents: 1_000)
      post "/api/orders/#{order.id}/apply_credit", params: { credit_cents: 1_000 }, as: :json
      sign_in_admin(create(:admin))

      post "/api/admin/orders/#{order.id}/cancel"

      expect(order.reload.status).to eq("cancelled")
      returned = customer.store_credits.find_by(source: order)
      expect(returned).to have_attributes(amount_cents: 1_000, remaining_cents: 1_000)
      expect(customer.credit_balance_cents).to eq(1_000)
    end
  end
end
