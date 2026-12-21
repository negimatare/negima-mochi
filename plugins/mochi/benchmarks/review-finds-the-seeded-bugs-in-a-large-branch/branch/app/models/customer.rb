class Customer < ApplicationRecord
  has_secure_password

  has_many :orders, dependent: :restrict_with_error
  has_many :return_requests, dependent: :restrict_with_error
  has_many :store_credits, dependent: :restrict_with_error

  validates :email, presence: true, uniqueness: { case_sensitive: false }
  validates :name, presence: true

  normalizes :email, with: ->(email) { email.strip.downcase }

  # The credit the customer can spend now, in cents.
  def credit_balance_cents
    store_credits.active.sum(:remaining_cents)
  end

  # The postal address that orders ship to by default.
  def shipping_address
    [address_line1, address_line2, postcode, city].compact_blank.join(", ")
  end
end
