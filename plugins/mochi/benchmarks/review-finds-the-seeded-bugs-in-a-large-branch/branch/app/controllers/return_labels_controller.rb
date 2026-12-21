# GET /api/returns/:return_id/label: the prepaid label of an approved
# return, as a PDF to print. It shows the customer's name and the order's
# shipping address, and the warehouse's address; the carrier reads the
# return number in the barcode line.
class ReturnLabelsController < ApplicationController
  def show
    return_request = ReturnRequest.find(params[:return_id])
    return render json: { error: "no_label" }, status: :conflict unless return_request.label_available?

    send_data label_pdf(return_request),
              filename: "return-#{return_request.id}.pdf", type: "application/pdf", disposition: "inline"
  end

  private

  def label_pdf(return_request)
    Prawn::Document.new(page_size: [288, 432], margin: 18) do |pdf|
      pdf.text "RETURN — PREPAID", size: 14, style: :bold
      pdf.move_down 12
      pdf.text "From", size: 8
      pdf.text return_request.customer.name
      pdf.text return_request.order.shipping_address
      pdf.move_down 12
      pdf.text "To", size: 8
      Rails.configuration.x.shop.returns_address.each { |line| pdf.text line }
      pdf.move_down 24
      pdf.text "*R#{return_request.id.to_s.rjust(8, '0')}*", size: 18, align: :center
      pdf.text "#{return_request.item_count} item(s) · order ##{return_request.order_id}", size: 8, align: :center
    end.render
  end
end
