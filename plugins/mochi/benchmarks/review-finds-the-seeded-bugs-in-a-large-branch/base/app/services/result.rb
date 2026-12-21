# What a service returns. A failure carries an error code and a message for
# the response; a success carries the value.
class Result
  attr_reader :value, :error, :message

  def self.success(value = nil)
    new(success: true, value: value)
  end

  def self.failure(error, message = nil)
    new(success: false, error: error, message: message || error.to_s.humanize)
  end

  def initialize(success:, value: nil, error: nil, message: nil)
    @success = success
    @value = value
    @error = error
    @message = message
  end

  def success?
    @success
  end

  def failure?
    !@success
  end
end
