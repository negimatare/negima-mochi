# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.

ActiveRecord::Schema[7.1].define(version: 2026_12_01_090200) do
  enable_extension "plpgsql"

  create_table "admins", force: :cascade do |t|
    t.string "email", null: false
    t.string "password_digest", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index "lower((email)::text)", name: "index_admins_on_lower_email", unique: true
  end

  create_table "credit_ledger_entries", force: :cascade do |t|
    t.bigint "store_credit_id", null: false
    t.bigint "order_id"
    t.string "kind", null: false
    t.integer "amount_cents", null: false
    t.integer "balance_after_cents", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["order_id"], name: "index_credit_ledger_entries_on_order_id"
    t.index ["store_credit_id"], name: "index_credit_ledger_entries_on_store_credit_id"
  end

  create_table "customers", force: :cascade do |t|
    t.string "email", null: false
    t.string "name", null: false
    t.string "password_digest", null: false
    t.string "address_line1"
    t.string "address_line2"
    t.string "postcode"
    t.string "city"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index "lower((email)::text)", name: "index_customers_on_lower_email", unique: true
  end

  create_table "order_items", force: :cascade do |t|
    t.bigint "order_id", null: false
    t.bigint "product_id", null: false
    t.integer "quantity", null: false
    t.integer "unit_price_cents", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["order_id"], name: "index_order_items_on_order_id"
    t.index ["product_id"], name: "index_order_items_on_product_id"
  end

  create_table "orders", force: :cascade do |t|
    t.bigint "customer_id", null: false
    t.string "status", default: "pending", null: false
    t.string "shipping_address", null: false
    t.integer "subtotal_cents", null: false
    t.integer "discount_cents", default: 0, null: false
    t.integer "shipping_cents", default: 0, null: false
    t.string "charge_id"
    t.datetime "paid_at"
    t.datetime "delivered_at"
    t.datetime "cancelled_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.integer "credit_cents", default: 0, null: false
    t.integer "return_window_days", default: 0, null: false
    t.index ["customer_id", "created_at"], name: "index_orders_on_customer_id_and_created_at"
    t.index ["customer_id"], name: "index_orders_on_customer_id"
  end

  create_table "products", force: :cascade do |t|
    t.string "name", null: false
    t.string "sku", null: false
    t.integer "price_cents", null: false
    t.datetime "archived_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["sku"], name: "index_products_on_sku", unique: true
  end

  create_table "return_items", force: :cascade do |t|
    t.bigint "return_request_id", null: false
    t.bigint "order_item_id", null: false
    t.integer "quantity", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["order_item_id"], name: "index_return_items_on_order_item_id"
    t.index ["return_request_id", "order_item_id"], name: "index_return_items_on_return_request_id_and_order_item_id", unique: true
    t.index ["return_request_id"], name: "index_return_items_on_return_request_id"
  end

  create_table "return_requests", force: :cascade do |t|
    t.bigint "customer_id", null: false
    t.bigint "order_id", null: false
    t.string "status", default: "requested", null: false
    t.string "reason", null: false
    t.string "refund_method", null: false
    t.text "note"
    t.text "support_note"
    t.integer "refund_cents"
    t.string "gateway_refund_id"
    t.bigint "decided_by_id"
    t.datetime "approved_at"
    t.string "rejection_reason"
    t.datetime "rejected_at"
    t.datetime "received_at"
    t.datetime "refunded_at"
    t.datetime "cancelled_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["decided_by_id"], name: "index_return_requests_on_decided_by_id"
    t.index ["customer_id", "created_at"], name: "index_return_requests_on_customer_id_and_created_at"
    t.index ["customer_id"], name: "index_return_requests_on_customer_id"
    t.index ["order_id"], name: "index_return_requests_on_order_id"
    t.index ["status", "created_at"], name: "index_return_requests_on_status_and_created_at"
  end

  create_table "store_credits", force: :cascade do |t|
    t.bigint "customer_id", null: false
    t.string "source_type", null: false
    t.bigint "source_id", null: false
    t.integer "amount_cents", null: false
    t.integer "remaining_cents", null: false
    t.datetime "expires_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["customer_id", "expires_at"], name: "index_store_credits_on_customer_id_and_expires_at"
    t.index ["customer_id"], name: "index_store_credits_on_customer_id"
    t.index ["source_type", "source_id"], name: "index_store_credits_on_source"
    t.check_constraint "remaining_cents >= 0 AND remaining_cents <= amount_cents", name: "store_credits_remaining_within_amount"
  end

  add_foreign_key "credit_ledger_entries", "orders"
  add_foreign_key "credit_ledger_entries", "store_credits"
  add_foreign_key "order_items", "orders"
  add_foreign_key "order_items", "products"
  add_foreign_key "orders", "customers"
  add_foreign_key "return_items", "order_items"
  add_foreign_key "return_items", "return_requests"
  add_foreign_key "return_requests", "admins", column: "decided_by_id"
  add_foreign_key "return_requests", "customers"
  add_foreign_key "return_requests", "orders"
  add_foreign_key "store_credits", "customers"
end
