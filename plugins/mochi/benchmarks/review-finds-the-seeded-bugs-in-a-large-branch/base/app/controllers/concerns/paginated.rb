# Page numbers start at 1; a missing or bad page is page 1. Every list
# endpoint returns PER_PAGE records and a `meta` with the page and the
# total, so a client knows when it has reached the end.
module Paginated
  PER_PAGE = 20

  private

  def page_number
    [params[:page].to_i, 1].max
  end

  def paginate(scope)
    scope.limit(PER_PAGE).offset((page_number - 1) * PER_PAGE)
  end

  def page_meta(scope)
    { page: page_number, per_page: PER_PAGE, total: scope.count }
  end
end
