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
  # counting the given return (the one being saved). The order lists preload
  # the return items with their requests; a save, which names the return it
  # excludes, always reads the database under the order's lock.
  def returned_quantity(excluding: nil)
    if excluding.nil? && return_items.loaded?
      return return_items.sum { |item| ReturnRequest::HOLDING_STATUSES.include?(item.return_request.status) ? item.quantity : 0 }
    end

    scope = return_items.joins(:return_request).merge(ReturnRequest.open_or_done)
    scope = scope.where.not(return_request_id: excluding.id) if excluding&.persisted?
    scope.sum(:quantity)
  end

  def returnable_quantity(excluding: nil)
    quantity - returned_quantity(excluding: excluding)
  end
end
