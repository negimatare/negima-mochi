require "rails_helper"

RSpec.describe StoreCredit do
  let(:customer) { create(:customer) }

  it "keeps the remaining amount within the amount" do
    credit = build(:store_credit, amount_cents: 1_000, remaining_cents: 1_200)

    expect(credit).not_to be_valid
    expect(credit.errors[:remaining_cents]).to include("can't be more than the amount")
  end

  describe ".active" do
    it "has credit with a balance that has not expired" do
      live = create(:store_credit, customer: customer)
      create(:store_credit, :expired, customer: customer)
      create(:store_credit, customer: customer, remaining_cents: 0)

      expect(StoreCredit.active).to contain_exactly(live)
    end
  end

  describe ".expired_with_balance" do
    it "has expired credit that still has a balance" do
      expired = create(:store_credit, :expired, customer: customer)
      create(:store_credit, :expired, customer: customer, remaining_cents: 0)
      create(:store_credit, customer: customer)

      expect(StoreCredit.expired_with_balance).to contain_exactly(expired)
    end
  end

  describe ".soonest_expiry_first" do
    it "orders by expiry, then by age" do
      later = create(:store_credit, customer: customer, expires_at: 3.months.from_now)
      sooner = create(:store_credit, customer: customer, expires_at: 1.month.from_now)
      same_day = create(:store_credit, customer: customer, expires_at: sooner.expires_at)

      expect(StoreCredit.soonest_expiry_first).to eq([sooner, same_day, later])
    end
  end

  describe "Customer#credit_balance_cents" do
    it "adds up the active credits only" do
      create(:store_credit, customer: customer, amount_cents: 1_500)
      create(:store_credit, customer: customer, amount_cents: 2_000, remaining_cents: 250)
      create(:store_credit, :expired, customer: customer, amount_cents: 9_000)

      expect(customer.credit_balance_cents).to eq(1_750)
    end
  end
end

RSpec.describe CreditLedgerEntry do
  let(:credit) { create(:store_credit) }

  it "refuses a positive redeem" do
    entry = credit.ledger_entries.build(kind: "redeem", amount_cents: 100, balance_after_cents: 1_900, order: create(:order))

    expect(entry).not_to be_valid
    expect(entry.errors[:amount_cents]).to include("has the wrong sign for redeem")
  end

  it "cannot be changed once written" do
    entry = credit.ledger_entries.first

    expect { entry.update!(amount_cents: 1) }.to raise_error(ActiveRecord::ReadOnlyRecord)
  end
end
