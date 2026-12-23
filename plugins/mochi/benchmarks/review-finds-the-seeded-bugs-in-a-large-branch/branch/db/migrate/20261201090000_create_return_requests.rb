class CreateReturnRequests < ActiveRecord::Migration[7.1]
  def change
    create_table :return_requests do |t|
      t.references :customer, null: false, foreign_key: true
      t.references :order, null: false, foreign_key: true
      t.string :status, null: false, default: "requested"
      t.string :reason, null: false
      t.string :refund_method, null: false
      t.text :note
      t.text :support_note
      t.integer :refund_cents
      t.string :gateway_refund_id
      t.references :decided_by, foreign_key: { to_table: :admins }
      t.datetime :approved_at
      t.string :rejection_reason
      t.datetime :rejected_at
      t.datetime :received_at
      t.datetime :refunded_at
      t.datetime :cancelled_at
      t.timestamps
    end
    add_index :return_requests, %i[customer_id created_at]
    add_index :return_requests, %i[status created_at]

    create_table :return_items do |t|
      t.references :return_request, null: false, foreign_key: true
      t.references :order_item, null: false, foreign_key: true
      t.integer :quantity, null: false
      t.timestamps
    end
    add_index :return_items, %i[return_request_id order_item_id], unique: true
  end
end
