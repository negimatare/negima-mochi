module Returns
  # Support's decision on a requested return. Approving lets the customer
  # print the label and send the parcel; nothing is paid until RefundReturn
  # runs on arrival. Rejecting needs the reason the customer will see.
  class DecideReturn
    DECISIONS = %i[approve reject].freeze

    def self.call(...)
      new(...).call
    end

    def initialize(return_request:, admin:, decision:, reason: nil)
      @return_request = return_request
      @admin = admin
      @decision = decision.to_sym
      @reason = reason
    end

    def call
      return Result.failure(:unknown_decision, "Approve or reject") unless DECISIONS.include?(@decision)
      return Result.failure(:no_reason, "Say why the return is rejected") if @decision == :reject && @reason.blank?

      decided = @return_request.with_lock do
        next false unless @return_request.requested?

        @return_request.update!(changes_for_decision.merge(decided_by: @admin))
      end
      return Result.failure(:not_requested, "Only a requested return can be decided") unless decided

      Result.success(@return_request)
    end

    private

    def changes_for_decision
      case @decision
      when :approve then { status: "approved", approved_at: Time.current }
      when :reject then { status: "rejected", rejection_reason: @reason.strip, rejected_at: Time.current }
      end
    end
  end
end
