require "rails_helper"

RSpec.describe "Admin returns" do
  let(:admin) { create(:admin) }
  let(:return_request) { create(:return_request, order_item_quantity: 2) }

  it "is admin-only" do
    sign_in(return_request.customer)

    get "/api/admin/returns/#{return_request.id}"

    expect(response).to have_http_status(:forbidden)
  end

  context "when signed in as an admin" do
    before { sign_in_admin(admin) }

    it "lists every customer's returns, filtered by status" do
      requested = return_request
      create(:return_request, :approved)

      get "/api/admin/returns", params: { status: "requested" }

      expect(response.parsed_body["returns"].pluck("id")).to eq([requested.id])
      expect(response.parsed_body["returns"].first["customer"]).to include("email" => requested.customer.email)
    end

    it "finds returns by order number or by part of the customer's email" do
      other = create(:return_request, order: create(:order, :delivered, customer: create(:customer, email: "sam.lee@example.test")))

      get "/api/admin/returns", params: { q: "##{return_request.order_id}" }
      by_order = response.parsed_body["returns"].pluck("id")
      get "/api/admin/returns", params: { q: "SAM.LEE" }
      by_email = response.parsed_body["returns"].pluck("id")

      expect(by_order).to eq([return_request.id])
      expect(by_email).to eq([other.id])
    end

    it "exports the refunded returns of a period as CSV" do
      return_request.update!(status: "refunded", refund_cents: 3_600, refunded_at: Time.zone.parse("2026-12-10 09:30"))
      create(:return_request, status: "refunded", refund_cents: 900, refunded_at: Time.zone.parse("2026-11-30 23:00"))

      get "/api/admin/returns/export.csv", params: { from: "2026-12-01", to: "2026-12-31" }

      rows = CSV.parse(response.body)
      expect(response.media_type).to eq("text/csv")
      expect(rows.first).to eq(Admin::ReturnsController::CSV_HEADERS)
      expect(rows.drop(1)).to eq([[return_request.id.to_s, return_request.order_id.to_s, return_request.customer.email,
                                   "2026-12-10T09:30:00Z", "Card", "36.00"]])
    end

    it "refuses a bad export date" do
      get "/api/admin/returns/export.csv", params: { from: "December", to: "2026-12-31" }

      expect(response).to have_http_status(:bad_request)
    end

    it "approves a requested return" do
      post "/api/admin/returns/#{return_request.id}/approve"

      expect(response.parsed_body).to include("status" => "approved", "label_url" => "/api/returns/#{return_request.id}/label")
      expect(return_request.reload.decided_by).to eq(admin)
    end

    it "rejects with a reason" do
      post "/api/admin/returns/#{return_request.id}/reject", params: { reason: "Worn and washed" }

      expect(response.parsed_body).to include("status" => "rejected", "rejection_reason" => "Worn and washed")
    end

    it "refunds when the parcel is received" do
      return_request.update!(status: "approved")

      post "/api/admin/returns/#{return_request.id}/receive"

      expect(response.parsed_body).to include("status" => "refunded")
      expect(response.parsed_body["refund_cents"]).to be_positive
    end

    it "keeps support's note, out of the customer's view" do
      patch "/api/admin/returns/#{return_request.id}/note", params: { support_note: "Called the customer, parcel lost" }

      expect(response.parsed_body).to include("support_note" => "Called the customer, parcel lost")
      expect(ReturnRequestSerializer.new(return_request.reload).as_json).not_to have_key(:support_note)
      expect(return_request.support_note).to eq("Called the customer, parcel lost")
    end

    it "explains a refused step" do
      post "/api/admin/returns/#{return_request.id}/receive"

      expect(response).to have_http_status(:unprocessable_entity)
      expect(response.parsed_body["error"]).to eq("not_approved")
    end
  end
end
