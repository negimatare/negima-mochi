require "spec_helper"
ENV["RAILS_ENV"] ||= "test"
require_relative "../config/environment"
abort("The Rails environment is running in production mode!") if Rails.env.production?
require "rspec/rails"

ActiveRecord::Migration.maintain_test_schema!

RSpec.configure do |config|
  config.fixture_paths = [Rails.root.join("spec/fixtures")]
  config.use_transactional_fixtures = true
  config.infer_spec_type_from_file_location!
  config.filter_rails_from_backtrace!
  config.include FactoryBot::Syntax::Methods
  config.include ActiveSupport::Testing::TimeHelpers
end

# Signs a customer in for request specs.
module SignInHelpers
  def sign_in(customer)
    post "/api/session", params: { email: customer.email, password: "correct horse" }
  end

  def sign_in_admin(admin)
    post "/api/admin/session", params: { email: admin.email, password: "correct horse" }
  end
end

RSpec.configure { |config| config.include SignInHelpers, type: :request }

Shoulda::Matchers.configure do |config|
  config.integrate do |with|
    with.test_framework :rspec
    with.library :rails
  end
end
