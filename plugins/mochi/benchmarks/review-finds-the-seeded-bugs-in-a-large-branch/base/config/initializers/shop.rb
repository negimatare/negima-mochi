# The shop's settings from config/shop.yml, as Rails.configuration.x.shop.
Rails.application.configure do
  config.x.shop = ActiveSupport::OrderedOptions.new.merge!(config_for(:shop).symbolize_keys)
end
