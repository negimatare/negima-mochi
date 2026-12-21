class CreateOrders < ActiveRecord::Migration[7.1]
  def change
    create_table :orders do |t|
      t.references :customer, null: false, foreign_key: true
      t.string :status, null: false, default: "pending"
      t.string :shipping_address, null: false
      t.integer :subtotal_cents, null: false
      t.integer :discount_cents, null: false, default: 0
      t.integer :shipping_cents, null: false, default: 0
      t.string :charge_id
      t.datetime :paid_at
      t.datetime :delivered_at
      t.datetime :cancelled_at
      t.timestamps
    end
    add_index :orders, %i[customer_id created_at]

    create_table :order_items do |t|
      t.references :order, null: false, foreign_key: true
      t.references :product, null: false, foreign_key: true
      t.integer :quantity, null: false
      t.integer :unit_price_cents, null: false
      t.timestamps
    end
  end
end
