class AddReturnWindowDaysToOrders < ActiveRecord::Migration[7.1]
  def change
    # How long after delivery an order can be returned. New orders get the
    # shop's window when they are placed (Order#set_return_window).
    add_column :orders, :return_window_days, :integer, null: false, default: 0
  end
end
