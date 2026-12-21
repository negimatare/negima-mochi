require "rails_helper"

RSpec.describe Returns::DecideReturn do
  let(:admin) { create(:admin) }
  let(:return_request) { create(:return_request) }

  it "approves a requested return and records who did" do
    result = described_class.call(return_request: return_request, admin: admin, decision: :approve)

    expect(result).to be_success
    expect(return_request.reload).to have_attributes(status: "approved", decided_by: admin)
    expect(return_request.approved_at).to be_present
  end

  it "rejects with the reason the customer will read" do
    result = described_class.call(return_request: return_request, admin: admin, decision: "reject", reason: "  Worn  ")

    expect(result).to be_success
    expect(return_request.reload).to have_attributes(status: "rejected", rejection_reason: "Worn", decided_by: admin)
  end

  it "needs a reason to reject" do
    result = described_class.call(return_request: return_request, admin: admin, decision: :reject, reason: " ")

    expect(result.error).to eq(:no_reason)
    expect(return_request.reload.status).to eq("requested")
  end

  it "decides only once" do
    described_class.call(return_request: return_request, admin: admin, decision: :approve)

    second = described_class.call(return_request: return_request, admin: create(:admin), decision: :reject, reason: "Late")

    expect(second.error).to eq(:not_requested)
    expect(return_request.reload).to have_attributes(status: "approved", decided_by: admin)
  end

  it "cannot decide a return the customer cancelled" do
    return_request.update!(status: "cancelled", cancelled_at: Time.current)

    expect(described_class.call(return_request: return_request, admin: admin, decision: :approve).error).to eq(:not_requested)
  end

  it "refuses an unknown decision" do
    expect(described_class.call(return_request: return_request, admin: admin, decision: :escalate).error).to eq(:unknown_decision)
  end
end
