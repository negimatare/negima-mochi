# One line of a return: how many of an order item go back.
class ReturnItem < ApplicationRecord
  belongs_to :return_request, inverse_of: :items
  belongs_to :order_item

  validates :quantity, numericality: { only_integer: true, greater_than: 0 }
  validates :order_item_id, uniqueness: { scope: :return_request_id }
  validate :within_returnable_quantity
  validate :item_of_the_returned_order

  delegate :name, :unit_price_cents, to: :order_item

  private

  # Counts what other open or refunded returns already took back, so two
  # returns of one order never send back more than was bought. Returns of the
  # same order lock the order first (Returns::CreateReturn), so this read
  # is not racing another save.
  def within_returnable_quantity
    return if order_item.nil? || quantity.nil?

    available = order_item.returnable_quantity(excluding: return_request)
    errors.add(:quantity, "is more than the #{available} left to return") if quantity > available
  end

  def item_of_the_returned_order
    return if order_item.nil? || return_request.nil?

    errors.add(:order_item, "is not part of this order") if order_item.order_id != return_request.order_id
  end
end
