# Every back-office controller inherits from this one. Admins sign in
# separately from customers, and see every customer's records: the admin
# controllers find records unscoped on purpose.
module Admin
  class BaseController < ActionController::API
    include ActionController::Cookies

    before_action :require_admin

    rescue_from ActiveRecord::RecordNotFound do
      render json: { error: "not_found" }, status: :not_found
    end

    private

    def current_admin
      return @current_admin if defined?(@current_admin)

      @current_admin = Admin.find_by(id: session[:admin_id])
    end

    def require_admin
      head :forbidden unless current_admin
    end
  end
end
