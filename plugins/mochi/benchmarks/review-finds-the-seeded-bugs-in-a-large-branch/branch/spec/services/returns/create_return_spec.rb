require "rails_helper"

RSpec.describe Returns::CreateReturn do
  let(:customer) { create(:customer) }
  let(:order) { create(:order, :delivered, customer: customer, item_count: 2, quantity: 2) }
  let(:first_item) { order.items.first }
  let(:second_item) { order.items.second }

  def call(items:, refund_method: "original_payment", reason: "changed_mind")
    described_class.call(customer: customer, order: order, reason: reason, refund_method: refund_method, items: items)
  end

  it "opens a requested return with the chosen items" do
    result = call(items: [{ order_item_id: first_item.id, quantity: 1 }, { order_item_id: second_item.id, quantity: 2 }])

    expect(result).to be_success
    expect(result.value).to be_persisted
    expect(result.value).to have_attributes(status: "requested", reason: "changed_mind", customer: customer)
    expect(result.value.items.map { |item| [item.order_item_id, item.quantity] })
      .to contain_exactly([first_item.id, 1], [second_item.id, 2])
  end

  it "keeps the customer's note, and no note for a blank one" do
    with_note = described_class.call(customer: customer, order: order, reason: "damaged", refund_method: "store_credit",
                                     items: [{ order_item_id: first_item.id, quantity: 1 }], note: "Cracked in transit")
    blank = described_class.call(customer: customer, order: order, reason: "damaged", refund_method: "store_credit",
                                 items: [{ order_item_id: second_item.id, quantity: 1 }], note: "   ")

    expect(with_note.value.note).to eq("Cracked in transit")
    expect(blank.value.note).to be_nil
  end

  describe "#preview" do
    it "gives the refund line by line without saving" do
      result = described_class.new(customer: customer, order: order, reason: "changed_mind", refund_method: "original_payment",
                                   items: [{ order_item_id: first_item.id, quantity: 2 }]).preview

      expect(result.value).to eq(lines: [{ order_item_id: first_item.id, refund_cents: 3_600 }], shipping_cents: 0, total_cents: 3_600)
      expect(ReturnRequest.count).to eq(0)
    end

    it "refuses what #call would refuse" do
      order.update!(delivered_at: 31.days.ago)

      result = described_class.new(customer: customer, order: order, reason: "changed_mind", refund_method: "original_payment",
                                   items: [{ order_item_id: first_item.id, quantity: 1 }]).preview

      expect(result.error).to eq(:not_returnable)
    end
  end

  it "refuses an order past its return window" do
    order.update!(delivered_at: 31.days.ago)

    result = call(items: [{ order_item_id: first_item.id, quantity: 1 }])

    expect(result).to be_failure
    expect(result.error).to eq(:not_returnable)
    expect(ReturnRequest.count).to eq(0)
  end

  it "refuses an order that has not been delivered" do
    order.update!(status: "shipped", delivered_at: nil)

    expect(call(items: [{ order_item_id: first_item.id, quantity: 1 }]).error).to eq(:not_returnable)
  end

  it "refuses an empty return" do
    expect(call(items: []).error).to eq(:no_items)
  end

  it "refuses the same item twice" do
    result = call(items: [{ order_item_id: first_item.id, quantity: 1 }, { order_item_id: first_item.id, quantity: 1 }])

    expect(result.error).to eq(:duplicate_items)
  end

  it "refuses an item of another order" do
    other = create(:order, :delivered, customer: customer)

    result = call(items: [{ order_item_id: other.items.first.id, quantity: 1 }])

    expect(result.error).to eq(:unknown_item)
    expect(ReturnRequest.count).to eq(0)
  end

  it "refuses more than is left to return" do
    call(items: [{ order_item_id: first_item.id, quantity: 2 }])

    result = call(items: [{ order_item_id: first_item.id, quantity: 1 }])

    expect(result).to be_failure
    expect(result.error).to eq(:invalid)
    expect(result.message).to include("is more than the 0 left to return")
  end

  it "asks for store credit on an order paid with credit" do
    order.update!(credit_cents: 500)

    expect(call(items: [{ order_item_id: first_item.id, quantity: 1 }]).error).to eq(:invalid)
    expect(call(items: [{ order_item_id: first_item.id, quantity: 1 }], refund_method: "store_credit")).to be_success
  end
end
