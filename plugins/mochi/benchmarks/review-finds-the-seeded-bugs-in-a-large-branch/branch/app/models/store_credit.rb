# Credit a customer can spend on later orders. Each credit has its own
# expiry date; the balance is the sum of the credits that have not expired.
# remaining_cents only goes down (redeem, expire), and every change has a
# ledger entry with the balance after it.
class StoreCredit < ApplicationRecord
  belongs_to :customer
  belongs_to :source, polymorphic: true
  has_many :ledger_entries, class_name: "CreditLedgerEntry", dependent: :restrict_with_error

  validates :amount_cents, numericality: { only_integer: true, greater_than: 0 }
  validates :remaining_cents, numericality: { only_integer: true, greater_than_or_equal_to: 0 }
  validates :expires_at, presence: true
  validate :remaining_within_amount

  scope :active, ->(now = Time.current) { where("remaining_cents > 0").where("expires_at > ?", now) }
  scope :expired_with_balance, ->(now = Time.current) { where("remaining_cents > 0").where("expires_at <= ?", now) }
  scope :soonest_expiry_first, -> { order(:expires_at, :id) }

  def expired?(now = Time.current)
    expires_at <= now
  end

  def spent?
    remaining_cents.zero?
  end

  private

  def remaining_within_amount
    return if remaining_cents.nil? || amount_cents.nil?

    errors.add(:remaining_cents, "can't be more than the amount") if remaining_cents > amount_cents
  end
end
