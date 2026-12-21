require "rails_helper"

RSpec.describe Credits::ExpireCredits do
  let(:customer) { create(:customer) }

  it "zeroes expired credit and records what was left" do
    credit = create(:store_credit, :expired, customer: customer, amount_cents: 2_000, remaining_cents: 700)

    result = described_class.call

    expect(result.value).to eq(credits: 1, cents: 700)
    expect(credit.reload.remaining_cents).to eq(0)
    expect(credit.ledger_entries.where(kind: "expire").pluck(:amount_cents, :balance_after_cents)).to eq([[-700, 0]])
  end

  it "leaves credit that is still valid" do
    credit = create(:store_credit, customer: customer)

    expect(described_class.call.value).to eq(credits: 0, cents: 0)
    expect(credit.reload.remaining_cents).to eq(2_000)
  end

  it "expires nothing new on a second run" do
    create(:store_credit, :expired, customer: customer)

    described_class.call
    second = described_class.call

    expect(second.value).to eq(credits: 0, cents: 0)
    expect(CreditLedgerEntry.where(kind: "expire").count).to eq(1)
  end

  it "expires at the given time" do
    credit = create(:store_credit, customer: customer, expires_at: Time.zone.parse("2026-12-31 23:59"))

    described_class.call(now: Time.zone.parse("2027-01-01 00:00"))

    expect(credit.reload.remaining_cents).to eq(0)
  end
end
