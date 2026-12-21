# A customer's request to send items of one order back. It moves
#
#   requested → approved → refunded
#   requested → rejected
#   requested → cancelled (by the customer)
#
# The refund is paid when the warehouse receives the parcel
# (Returns::RefundReturn), as store credit or to the card the order was paid
# with. docs/returns.md has the rules.
class ReturnRequest < ApplicationRecord
  STATUSES = %w[requested approved rejected refunded cancelled].freeze
  REASONS = %w[damaged wrong_item not_as_described changed_mind].freeze
  REFUND_METHODS = %w[original_payment store_credit].freeze
  # Reasons where the shop pays the shipping back too.
  SHOP_FAULT_REASONS = %w[damaged wrong_item].freeze

  belongs_to :customer
  belongs_to :order
  belongs_to :decided_by, class_name: "Admin", optional: true
  has_many :items, class_name: "ReturnItem", dependent: :destroy, inverse_of: :return_request, autosave: true
  has_one :store_credit, as: :source, dependent: :restrict_with_error

  validates :status, inclusion: { in: STATUSES }
  validates :reason, inclusion: { in: REASONS }
  validates :refund_method, inclusion: { in: REFUND_METHODS }
  validates :note, length: { maximum: 1_000 }
  validates :support_note, length: { maximum: 2_000 }
  validates :items, presence: true
  validates :rejection_reason, presence: true, if: :rejected?
  validate :order_belongs_to_customer
  validate :credit_orders_refund_as_credit, on: :create

  scope :recent_first, -> { order(created_at: :desc, id: :desc) }
  # Returns that hold items back from another return of the same order.
  HOLDING_STATUSES = %w[requested approved refunded].freeze
  OPEN_STATUSES = %w[requested approved].freeze
  scope :open_or_done, -> { where(status: HOLDING_STATUSES) }

  STATUSES.each do |name|
    define_method(:"#{name}?") { status == name }
  end

  def shop_fault?
    SHOP_FAULT_REASONS.include?(reason)
  end

  # The label is for the parcel the customer sends: only once approved, and
  # until the warehouse has it.
  def label_available?
    approved?
  end

  def item_count
    items.sum(&:quantity)
  end

  # What happened to the return so far, oldest first, for the customer's and
  # support's views: [{ event:, at: }].
  def timeline
    [
      ["requested", created_at],
      ["approved", approved_at],
      ["rejected", rejected_at],
      ["received", received_at],
      ["refunded", refunded_at],
      ["cancelled", cancelled_at],
    ].filter_map { |event, at| { event: event, at: at } if at }.sort_by { |entry| entry[:at] }
  end

  private

  def order_belongs_to_customer
    return if order.nil? || customer.nil?

    errors.add(:order, "is not this customer's") if order.customer_id != customer_id
  end

  # An order that was paid partly with store credit refunds as store credit
  # only: a card refund could pay back more than the card was charged.
  def credit_orders_refund_as_credit
    return if order.nil? || order.credit_cents.zero?

    errors.add(:refund_method, "must be store credit for an order paid with store credit") unless refund_method == "store_credit"
  end
end
