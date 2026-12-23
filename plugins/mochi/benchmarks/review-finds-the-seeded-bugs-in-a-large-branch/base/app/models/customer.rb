class Customer < ApplicationRecord
  has_secure_password

  has_many :orders, dependent: :restrict_with_error

  validates :email, presence: true, uniqueness: { case_sensitive: false }
  validates :name, presence: true

  normalizes :email, with: ->(email) { email.strip.downcase }

  # The postal address that orders ship to by default.
  def shipping_address
    [address_line1, address_line2, postcode, city].compact_blank.join(", ")
  end
end
