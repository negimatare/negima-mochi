require "rails_helper"

RSpec.describe "Returns" do
  let(:customer) { create(:customer) }
  let(:order) { create(:order, :delivered, customer: customer, quantity: 2) }
  let(:order_item) { order.items.first }

  before { sign_in(customer) }

  describe "POST /api/returns" do
    let(:body) do
      { order_id: order.id, reason: "damaged", refund_method: "store_credit", note: "The handle came off",
        items: [{ order_item_id: order_item.id, quantity: 1 }] }
    end

    it "opens a return for the customer's order" do
      post "/api/returns", params: body, as: :json

      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to include("status" => "requested", "reason" => "damaged", "label_url" => nil)
      expect(response.parsed_body["items"]).to contain_exactly(include("order_item_id" => order_item.id, "quantity" => 1))
    end

    it "is a 404 for another customer's order" do
      post "/api/returns", params: body.merge(order_id: create(:order, :delivered).id), as: :json

      expect(response).to have_http_status(:not_found)
      expect(ReturnRequest.count).to eq(0)
    end

    it "refuses a reason the shop does not offer" do
      post "/api/returns", params: body.merge(reason: "bored"), as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(response.parsed_body["message"]).to include("Reason is not included in the list")
    end

    it "explains why a return is refused" do
      order.update!(delivered_at: 40.days.ago)

      post "/api/returns", params: body, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(response.parsed_body).to eq("error" => "not_returnable", "message" => "This order can no longer be returned")
    end
  end

  describe "POST /api/returns/preview" do
    it "gives the refund without saving a return" do
      post "/api/returns/preview", params: { order_id: order.id, reason: "changed_mind", refund_method: "original_payment",
                                             items: [{ order_item_id: order_item.id, quantity: 2 }] }, as: :json

      expect(response.parsed_body).to eq("refund_cents" => 3_600, "shipping_cents" => 0,
                                         "lines" => [{ "order_item_id" => order_item.id, "refund_cents" => 3_600 }])
      expect(ReturnRequest.count).to eq(0)
    end

    it "gives the same reason as a real request would" do
      post "/api/returns/preview", params: { order_id: order.id, reason: "changed_mind", refund_method: "original_payment",
                                             items: [{ order_item_id: order_item.id, quantity: 3 }] }, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(response.parsed_body["message"]).to include("is more than the 2 left to return")
    end
  end

  describe "GET /api/returns" do
    it "filters the customer's returns by status" do
      approved = create(:return_request, :approved, order: order)
      create(:return_request, status: "rejected", rejection_reason: "Worn", order: create(:order, :delivered, customer: customer))
      create(:return_request, :approved)

      get "/api/returns", params: { status: "approved" }

      expect(response.parsed_body["returns"].pluck("id")).to eq([approved.id])
      expect(response.parsed_body["meta"]).to include("page" => 1, "total" => 1)
    end

    it "pages a filtered list from page 1" do
      orders = create_list(:order, 21, :delivered, customer: customer, quantity: 1)
      orders.each_with_index { |item, at| create(:return_request, order: item, created_at: at.minutes.ago) }

      get "/api/returns", params: { status: "requested", page: 2 }

      expect(response.parsed_body["returns"].size).to eq(1)
      expect(response.parsed_body["meta"]).to include("page" => 2, "per_page" => 20, "total" => 21)
    end
  end

  describe "GET /api/returns/:id" do
    it "shows the customer's own return" do
      return_request = create(:return_request, order: order)

      get "/api/returns/#{return_request.id}"

      expect(response.parsed_body).to include("id" => return_request.id, "order_id" => order.id)
    end

    it "is a 404 for another customer's return" do
      get "/api/returns/#{create(:return_request).id}"

      expect(response).to have_http_status(:not_found)
    end
  end

  describe "POST /api/returns/:id/cancel" do
    it "cancels a requested return" do
      return_request = create(:return_request, order: order)

      post "/api/returns/#{return_request.id}/cancel"

      expect(response).to have_http_status(:ok)
      expect(return_request.reload.status).to eq("cancelled")
    end

    it "is a 404 for another customer's return" do
      return_request = create(:return_request)

      post "/api/returns/#{return_request.id}/cancel"

      expect(response).to have_http_status(:not_found)
      expect(return_request.reload.status).to eq("requested")
    end

    it "refuses once the shop has approved it" do
      return_request = create(:return_request, :approved, order: order)

      post "/api/returns/#{return_request.id}/cancel"

      expect(response).to have_http_status(:conflict)
      expect(return_request.reload.status).to eq("approved")
    end
  end

  describe "GET /api/returns/:id/label" do
    it "sends the label of an approved return" do
      return_request = create(:return_request, :approved, order: order)

      get "/api/returns/#{return_request.id}/label"

      expect(response).to have_http_status(:ok)
      expect(response.media_type).to eq("application/pdf")
      expect(response.body).to start_with("%PDF")
    end

    it "has no label before approval" do
      get "/api/returns/#{create(:return_request, order: order).id}/label"

      expect(response).to have_http_status(:conflict)
    end
  end
end
