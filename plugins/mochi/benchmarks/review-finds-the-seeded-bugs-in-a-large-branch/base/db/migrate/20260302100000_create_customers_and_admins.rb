class CreateCustomersAndAdmins < ActiveRecord::Migration[7.1]
  def change
    create_table :customers do |t|
      t.string :email, null: false
      t.string :name, null: false
      t.string :password_digest, null: false
      t.string :address_line1
      t.string :address_line2
      t.string :postcode
      t.string :city
      t.timestamps
    end
    add_index :customers, "lower(email)", unique: true

    create_table :admins do |t|
      t.string :email, null: false
      t.string :password_digest, null: false
      t.timestamps
    end
    add_index :admins, "lower(email)", unique: true
  end
end
