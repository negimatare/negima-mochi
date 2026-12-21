class OrderItem < ApplicationRecord
  belongs_to :order
  belongs_to :product
  has_many :return_items, dependent: :restrict_with_error

  validates :quantity, numericality: { only_integer: true, greater_than: 0 }
  validates :unit_price_cents, numericality: { only_integer: true, greater_than: 0 }

  delegate :name, :sku, to: :product

  def total_cents
    unit_price_cents * quantity
  end

  # How many of this item are already on their way back or refunded, not
  # counting the given return (the one being saved).
  def returned_quantity(excluding: nil)
    scope = return_items.joins(:return_request).merge(ReturnRequest.open_or_done)
    scope = scope.where.not(return_request_id: excluding.id) if excluding&.persisted?
    scope.sum(:quantity)
  end

  def returnable_quantity(excluding: nil)
    quantity - returned_quantity(excluding: excluding)
  end
end
