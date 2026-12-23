class SessionsController < ApplicationController
  skip_before_action :authenticate_customer!, only: :create

  def create
    customer = Customer.find_by(email: params.require(:email).strip.downcase)
    if customer&.authenticate(params.require(:password))
      reset_session
      session[:customer_id] = customer.id
      head :no_content
    else
      render json: { error: "invalid_credentials" }, status: :unauthorized
    end
  end

  def destroy
    reset_session
    head :no_content
  end
end
