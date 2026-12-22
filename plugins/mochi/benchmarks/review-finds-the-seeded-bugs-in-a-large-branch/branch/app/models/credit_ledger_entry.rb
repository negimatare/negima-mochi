# One movement of a store credit. Issue entries are positive; redeem and
# expire entries are negative. Entries are never changed or deleted.
class CreditLedgerEntry < ApplicationRecord
  KINDS = %w[issue redeem expire].freeze

  belongs_to :store_credit
  belongs_to :order, optional: true

  validates :kind, inclusion: { in: KINDS }
  validates :amount_cents, numericality: { only_integer: true, other_than: 0 }
  validates :balance_after_cents, numericality: { only_integer: true, greater_than_or_equal_to: 0 }
  validates :order, presence: true, if: -> { kind == "redeem" }
  validate :sign_matches_kind

  def readonly?
    persisted?
  end

  private

  def sign_matches_kind
    return if amount_cents.nil?

    positive = kind == "issue"
    errors.add(:amount_cents, "has the wrong sign for #{kind}") if positive != amount_cents.positive?
  end
end
