class CreateStoreCredits < ActiveRecord::Migration[7.1]
  def change
    create_table :store_credits do |t|
      t.references :customer, null: false, foreign_key: true
      t.references :source, polymorphic: true, null: false
      t.integer :amount_cents, null: false
      t.integer :remaining_cents, null: false
      t.datetime :expires_at, null: false
      t.timestamps
    end
    add_index :store_credits, %i[customer_id expires_at]
    add_check_constraint :store_credits, "remaining_cents >= 0 AND remaining_cents <= amount_cents",
                         name: "store_credits_remaining_within_amount"

    create_table :credit_ledger_entries do |t|
      t.references :store_credit, null: false, foreign_key: true
      t.references :order, foreign_key: true
      t.string :kind, null: false
      t.integer :amount_cents, null: false
      t.integer :balance_after_cents, null: false
      t.timestamps
    end

    # Credit spent on an order. Existing orders used none.
    add_column :orders, :credit_cents, :integer, null: false, default: 0
  end
end
