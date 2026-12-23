class ApplicationController < ActionController::API
  include ActionController::Cookies

  before_action :authenticate_customer!

  rescue_from ActiveRecord::RecordNotFound, with: :not_found

  private

  def current_customer
    return @current_customer if defined?(@current_customer)

    @current_customer = Customer.find_by(id: session[:customer_id])
  end

  def authenticate_customer!
    head :unauthorized unless current_customer
  end

  def not_found
    render json: { error: "not_found" }, status: :not_found
  end

  def render_failure(result, status: :unprocessable_entity)
    render json: { error: result.error, message: result.message }, status: status
  end
end
