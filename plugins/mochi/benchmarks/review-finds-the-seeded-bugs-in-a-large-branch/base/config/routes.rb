Rails.application.routes.draw do
  scope :api, defaults: { format: :json } do
    resource :session, only: %i[create destroy]
    resources :orders, only: %i[index show create] do
      post :pay, on: :member
    end

    namespace :admin do
      resource :session, only: %i[create destroy]
      resources :orders, only: %i[index show] do
        post :cancel, on: :member
      end
    end
  end
end
