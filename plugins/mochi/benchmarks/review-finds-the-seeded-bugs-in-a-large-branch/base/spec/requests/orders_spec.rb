require "rails_helper"

RSpec.describe "Orders" do
  let(:customer) { create(:customer) }

  before { sign_in(customer) }

  describe "GET /api/orders" do
    it "lists the customer's own orders, newest first" do
      older = create(:order, customer: customer, created_at: 2.days.ago)
      newer = create(:order, customer: customer, created_at: 1.day.ago)
      create(:order)

      get "/api/orders"

      expect(response.parsed_body["orders"].pluck("id")).to eq([newer.id, older.id])
      expect(response.parsed_body["meta"]).to include("page" => 1, "total" => 2)
    end

    it "starts at page 1 for a missing or bad page" do
      create(:order, customer: customer)

      get "/api/orders", params: { page: "0" }

      expect(response.parsed_body["meta"]["page"]).to eq(1)
      expect(response.parsed_body["orders"].size).to eq(1)
    end
  end

  describe "GET /api/orders/:id" do
    it "does not show another customer's order" do
      get "/api/orders/#{create(:order).id}"

      expect(response).to have_http_status(:not_found)
    end
  end
end
