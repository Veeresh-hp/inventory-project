import io
from datetime import datetime
from typing import Optional

from reportlab.graphics.barcode import code128, qr
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def _header_style():
    styles = getSampleStyleSheet()
    return styles


def generate_gst_invoice_pdf(
    *,
    invoice_number: str,
    created_at: datetime,
    customer_name: str,
    customer_phone: Optional[str],
    customer_gst: Optional[str],
    sku: str,
    product_name: str,
    quantity: int,
    unit_price: float,
    gst_rate: float,
    gst_amount: float,
    total_amount: float,
    payment_status: str,
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=36)
    styles = _header_style()

    subtotal = round(unit_price * quantity, 2)
    cgst = round(gst_amount / 2, 2)
    sgst = round(gst_amount - cgst, 2)

    elements = [
        Paragraph("<b>SMARTSTOCK ERP — TAX INVOICE (GST)</b>", styles["Title"]),
        Spacer(1, 6),
        Paragraph(f"<b>Invoice No:</b> {invoice_number} &nbsp;&nbsp;|&nbsp;&nbsp; <b>Date:</b> {created_at.strftime('%d %b %Y, %H:%M')}", styles["Normal"]),
        Paragraph(f"<b>Payment Status:</b> {payment_status.upper()}", styles["Normal"]),
        Spacer(1, 12),
        Paragraph("<b>Billed To:</b>", styles["Heading4"]),
        Paragraph(f"Customer: {customer_name}", styles["Normal"]),
        Paragraph(f"Phone: {customer_phone or '—'} &nbsp;&nbsp;|&nbsp;&nbsp; Customer GSTIN: {customer_gst or 'Unregistered'}", styles["Normal"]),
        Spacer(1, 16),
    ]

    table_data = [
        ["SKU", "Description", "Qty", "Rate (INR)", "Taxable (INR)", f"GST ({gst_rate}%)", "Total (INR)"],
        [sku, product_name, str(quantity), f"{unit_price:,.2f}", f"{subtotal:,.2f}", f"{gst_amount:,.2f}", f"{total_amount:,.2f}"],
    ]
    tbl = Table(table_data, colWidths=[70, 175, 40, 65, 75, 65, 75])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F766E")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("ALIGN", (2, 1), (-1, 1), "RIGHT"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    elements.append(tbl)
    elements.append(Spacer(1, 14))

    summary_data = [
        ["Taxable Subtotal", f"INR {subtotal:,.2f}"],
        [f"CGST ({gst_rate/2:.1f}%)", f"INR {cgst:,.2f}"],
        [f"SGST ({gst_rate/2:.1f}%)", f"INR {sgst:,.2f}"],
        ["Grand Total", f"INR {total_amount:,.2f}"],
    ]
    sum_tbl = Table(summary_data, colWidths=[180, 140], hAlign="RIGHT")
    sum_tbl.setStyle(
        TableStyle(
            [
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#F0FDFA")),
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    elements.append(sum_tbl)
    elements.append(Spacer(1, 24))
    elements.append(Paragraph("Authorized Signatory — SmartStock ERP", styles["Normal"]))
    doc.build(elements)
    return buf.getvalue()


def generate_po_pdf(
    *,
    po_code: str,
    pr_code: str,
    created_at: datetime,
    supplier_name: str,
    product_name: str,
    ordered_quantity: int,
    unit_price: float,
    gst_amount: float,
    shipping_charges: float,
    total_amount: float,
    expected_delivery_date: Optional[str],
    approver_name: Optional[str],
    notes: Optional[str],
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=36)
    styles = _header_style()

    elements = [
        Paragraph("<b>SMARTSTOCK ERP — PURCHASE ORDER</b>", styles["Title"]),
        Spacer(1, 6),
        Paragraph(f"<b>PO Number:</b> {po_code} &nbsp;&nbsp;|&nbsp;&nbsp; <b>Approved PR:</b> {pr_code}", styles["Normal"]),
        Paragraph(f"<b>Issue Date:</b> {created_at.strftime('%d %b %Y')} &nbsp;&nbsp;|&nbsp;&nbsp; <b>Expected Delivery:</b> {expected_delivery_date or '—'}", styles["Normal"]),
        Spacer(1, 12),
        Paragraph(f"<b>Supplier / Store:</b> {supplier_name}", styles["Normal"]),
        Paragraph(f"<b>Authorized By (Boss):</b> {approver_name or 'Management Approved'}", styles["Normal"]),
        Spacer(1, 16),
    ]

    table_data = [
        ["Item Description", "Qty", "Unit Price (INR)", "GST (INR)", "Shipping (INR)", "Total (INR)"],
        [product_name, str(ordered_quantity), f"{unit_price:,.2f}", f"{gst_amount:,.2f}", f"{shipping_charges:,.2f}", f"{total_amount:,.2f}"],
    ]
    tbl = Table(table_data, colWidths=[190, 45, 80, 70, 75, 85])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("ALIGN", (1, 1), (-1, 1), "RIGHT"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    elements.append(tbl)
    if notes:
        elements.append(Spacer(1, 12))
        elements.append(Paragraph(f"<b>Notes:</b> {notes}", styles["Normal"]))
    elements.append(Spacer(1, 28))
    elements.append(Paragraph("Authorized Procurement Signature &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Boss Approval Verified", styles["Normal"]))
    doc.build(elements)
    return buf.getvalue()


def generate_delivery_challan_pdf(
    *,
    challan_no: str,
    reference_code: str,
    dispatched_at: datetime,
    recipient_name: str,
    product_name: str,
    sku: str,
    quantity: int,
    warehouse_name: str,
    rack_location: str,
    dispatched_by: str,
    reason: str,
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=36)
    styles = _header_style()

    elements = [
        Paragraph("<b>SMARTSTOCK ERP — DELIVERY CHALLAN / HANDOVER SLIP</b>", styles["Title"]),
        Spacer(1, 6),
        Paragraph(f"<b>Challan No:</b> {challan_no} &nbsp;&nbsp;|&nbsp;&nbsp; <b>Ref:</b> {reference_code}", styles["Normal"]),
        Paragraph(f"<b>Date & Time:</b> {dispatched_at.strftime('%d %b %Y, %H:%M')}", styles["Normal"]),
        Spacer(1, 12),
        Paragraph(f"<b>Delivered / Allocated To:</b> {recipient_name}", styles["Normal"]),
        Paragraph(f"<b>Source Warehouse:</b> {warehouse_name} ({rack_location})", styles["Normal"]),
        Paragraph(f"<b>Dispatched By:</b> {dispatched_by}", styles["Normal"]),
        Spacer(1, 16),
    ]

    table_data = [
        ["SKU", "Product Name", "Quantity Dispatched", "Remarks"],
        [sku, product_name, str(quantity), reason[:55]],
    ]
    tbl = Table(table_data, colWidths=[85, 195, 100, 140])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F766E")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("ALIGN", (2, 1), (2, 1), "CENTER"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    elements.append(tbl)
    elements.append(Spacer(1, 40))
    elements.append(Paragraph("Dispatched By (Signature): ___________________ &nbsp;&nbsp;&nbsp; Received By (Signature): ___________________", styles["Normal"]))
    doc.build(elements)
    return buf.getvalue()


def generate_product_label_pdf(
    *,
    sku: str,
    product_name: str,
    selling_price: float,
    rack_hint: str,
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=36)
    styles = _header_style()

    barcode_widget = code128.Code128(sku, barHeight=36, barWidth=1.4, humanReadable=True)
    qr_widget = qr.QrCodeWidget(f"SKU:{sku}|NAME:{product_name}|PRICE:{selling_price}")
    bounds = qr_widget.getBounds()
    w = bounds[2] - bounds[0]
    h = bounds[3] - bounds[1]
    qr_draw = Drawing(85, 85, transform=[85.0 / w, 0, 0, 85.0 / h, 0, 0])
    qr_draw.add(qr_widget)

    label_table = Table(
        [
            [Paragraph(f"<b>{product_name}</b><br/>SKU: <b>{sku}</b> | MRP/Sell: <b>INR {selling_price:,.2f}</b><br/>Rack: {rack_hint}", styles["Normal"]), qr_draw],
            [barcode_widget, ""],
        ],
        colWidths=[320, 110],
    )
    label_table.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 1.2, colors.HexColor("#0F172A")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("SPAN", (0, 1), (1, 1)),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                ("TOPPADDING", (0, 0), (-1, -1), 10),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
            ]
        )
    )
    doc.build([Paragraph("<b>Printable Product Barcode & QR Label</b>", styles["Heading3"]), Spacer(1, 10), label_table])
    return buf.getvalue()


def generate_rack_label_pdf(
    *,
    warehouse_code: str,
    warehouse_name: str,
    zone: str,
    rack_number: str,
    bin_code: str,
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=36)
    styles = _header_style()

    payload = f"WH:{warehouse_code}|ZONE:{zone}|RACK:{rack_number}|BIN:{bin_code}"
    qr_widget = qr.QrCodeWidget(payload)
    bounds = qr_widget.getBounds()
    w = bounds[2] - bounds[0]
    h = bounds[3] - bounds[1]
    qr_draw = Drawing(100, 100, transform=[100.0 / w, 0, 0, 100.0 / h, 0, 0])
    qr_draw.add(qr_widget)

    tbl = Table(
        [
            [
                Paragraph(
                    f"<b>{warehouse_name} ({warehouse_code})</b><br/><br/>"
                    f"Zone: <b>{zone}</b><br/>"
                    f"Rack: <b>{rack_number}</b><br/>"
                    f"Bin: <b>{bin_code}</b>",
                    styles["Normal"],
                ),
                qr_draw,
            ]
        ],
        colWidths=[280, 130],
    )
    tbl.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 1.4, colors.HexColor("#0F766E")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 14),
                ("RIGHTPADDING", (0, 0), (-1, -1), 14),
                ("TOPPADDING", (0, 0), (-1, -1), 12),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 12),
            ]
        )
    )
    doc.build([Paragraph("<b>Printable Warehouse Rack QR Label</b>", styles["Heading3"]), Spacer(1, 10), tbl])
    return buf.getvalue()
