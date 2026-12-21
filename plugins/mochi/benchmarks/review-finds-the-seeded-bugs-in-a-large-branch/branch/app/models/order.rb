class Order < ApplicationRecord
  # pending → paid → shipped → delivered; cancelled from pending or paid.
  STATUSES = %w[pending paid shipped delivered cancelled].freeze

  belongs_to :customer
  has_many :items, class_name: "OrderItem", dependent: :destroy
  has_many :return_requests, dependent: :restrict_with_error

  validates :status, inclusion: { in: STATUSES }
  validates :shipping_address, presence: true
  # An order always has at least one paid item: the subtotal is never zero.
  # Free gifts are added by support as a separate shipment, not as an order
  # (docs/orders.md, "Totals"). Code that divides by the subtotal relies on it.
  validates :subtotal_cents, numericality: { only_integer: true, greater_than: 0 }
  validates :discount_cents, numericality: { only_integer: true, greater_than_or_equal_to: 0 }
  validates :credit_cents, numericality: { only_integer: true, greater_than_or_equal_to: 0 }
  validates :return_window_days, numericality: { only_integer: true, greater_than_or_equal_to: 0 }
  validate :discount_within_subtotal
  validate :credit_within_total

  before_create :set_return_window

  scope :recent_first, -> { order(created_at: :desc, id: :desc) }

  STATUSES.each do |name|
    define_method(:"#{name}?") { status == name }
  end

  # What is left to pay after the coupon and any store credit.
  def total_cents
    subtotal_cents - discount_cents - credit_cents + shipping_cents
  end

  def returnable_until
    delivered_at && delivered_at + return_window_days.days
  end

  def returnable?(at: Time.current)
    delivered? && returnable_until.present? && at <= returnable_until && items.any? { |item| item.returnable_quantity.positive? }
  end

  def recalculate_totals
    self.subtotal_cents = items.sum { |item| item.unit_price_cents * item.quantity }
  end

  def mark_delivered!(at: Time.current)
    update!(status: "delivered", delivered_at: at)
  end

  private

  def set_return_window
    self.return_window_days = Rails.configuration.x.shop.return_window_days
  end

  def credit_within_total
    return if credit_cents.blank? || subtotal_cents.blank? || discount_cents.blank?

    errors.add(:credit_cents, "can't be more than the order's total") if credit_cents > subtotal_cents - discount_cents + shipping_cents.to_i
  end

  def discount_within_subtotal
    return if subtotal_cents.blank? || discount_cents.blank?

    errors.add(:discount_cents, "can't be more than the subtotal") if discount_cents > subtotal_cents
  end
end
