require "rails_helper"

RSpec.describe Credits::RedeemCredit do
  let(:customer) { create(:customer) }
  let(:order) { create(:order, customer: customer, status: "pending", charge_id: nil, paid_at: nil, quantity: 3) }

  def call(amount_cents)
    described_class.call(customer: customer, order: order, amount_cents: amount_cents)
  end

  it "spends the credit that expires first" do
    later = create(:store_credit, customer: customer, amount_cents: 3_000, expires_at: 6.months.from_now)
    sooner = create(:store_credit, customer: customer, amount_cents: 1_000, expires_at: 1.month.from_now)

    result = call(2_500)

    expect(result.value).to eq(2_500)
    expect(sooner.reload.remaining_cents).to eq(0)
    expect(later.reload.remaining_cents).to eq(1_500)
    expect(order.reload.credit_cents).to eq(2_500)
  end

  it "writes a ledger entry for each credit it takes from" do
    first = create(:store_credit, customer: customer, amount_cents: 1_000, expires_at: 1.month.from_now)
    second = create(:store_credit, customer: customer, amount_cents: 3_000, expires_at: 2.months.from_now)

    call(1_800)

    expect(first.ledger_entries.where(kind: "redeem").pluck(:amount_cents, :balance_after_cents)).to eq([[-1_000, 0]])
    expect(second.ledger_entries.where(kind: "redeem").pluck(:amount_cents, :balance_after_cents)).to eq([[-800, 2_200]])
    expect(CreditLedgerEntry.where(kind: "redeem").pluck(:order_id).uniq).to eq([order.id])
  end

  it "does not touch expired credit" do
    expired_credit = create(:store_credit, :expired, customer: customer, amount_cents: 2_000)
    create(:store_credit, customer: customer, amount_cents: 1_000)

    expect { call(1_000) }.not_to change { expired_credit.remaining_cents }
  end

  it "does nothing for a zero amount" do
    credit = create(:store_credit, customer: customer)

    expect(call(0).value).to eq(0)
    expect(credit.reload.remaining_cents).to eq(2_000)
    expect(CreditLedgerEntry.where(kind: "redeem")).to be_empty
  end

  it "adds to credit already on the order" do
    create(:store_credit, customer: customer, amount_cents: 3_000)

    call(1_000)
    call(500)

    expect(order.reload.credit_cents).to eq(1_500)
  end
end
