module Admin
  class SessionsController < BaseController
    skip_before_action :require_admin, only: :create

    def create
      admin = Admin.find_by(email: params.require(:email).strip.downcase)
      if admin&.authenticate(params.require(:password))
        reset_session
        session[:admin_id] = admin.id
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
end
