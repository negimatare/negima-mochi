class Product < ApplicationRecord
  has_many :order_items, dependent: :restrict_with_error

  validates :name, :sku, presence: true
  validates :sku, uniqueness: true
  validates :price_cents, numericality: { only_integer: true, greater_than: 0 }

  scope :available, -> { where(archived_at: nil) }
end
