Rails.application.routes.draw do
  scope :api, defaults: { format: :json } do
    resource :session, only: %i[create destroy]
    resources :orders, only: %i[index show create] do
      post :pay, on: :member
    end
    post "orders/:order_id/apply_credit", to: "store_credits#apply", as: :apply_order_credit
    resources :returns, only: %i[index show create] do
      post :preview, on: :collection
      post :cancel, on: :member
      resource :label, only: :show, controller: "return_labels"
    end
    resource :store_credit, only: :show do
      get :ledger
    end

    namespace :admin do
      resource :session, only: %i[create destroy]
      resources :orders, only: %i[index show] do
        post :cancel, on: :member
      end
      resources :returns, only: %i[index show] do
        get :export, on: :collection, defaults: { format: :csv }
        member do
          post :approve
          post :reject
          post :receive
          patch :note
        end
      end
    end
  end
end
