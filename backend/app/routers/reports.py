from collections import defaultdict
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session, joinedload

from ..auth import require_roles
from ..database import get_db
from ..models import (
    Inventory,
    Product,
    PurchaseOrder,
    PurchaseRequest,
    StockTransaction,
    User,
    VendorQuotation,
    Warehouse,
)
from ..services.reports import generate_csv_bytes, generate_excel_bytes, generate_pdf_bytes

router = APIRouter(prefix="/api/reports", tags=["Reports & Analytics"])


def _matches_filters(
    created_at: Optional[datetime],
    prod_id: Optional[int],
    text_blob: str,
    *,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    product_id: Optional[int] = None,
    q: Optional[str] = None,
) -> bool:
    if product_id and prod_id != product_id:
        return False
    if q and q.strip() and q.strip().lower() not in text_blob.lower():
        return False
    if created_at:
        d_str = created_at.strftime("%Y-%m-%d")
        if start_date and d_str < start_date:
            return False
        if end_date and d_str > end_date:
            return False
    elif start_date or end_date:
        return False
    return True


def _build_report_dataset(
    report_type: str,
    db: Session,
    *,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    product_id: Optional[int] = None,
    q: Optional[str] = None,
) -> tuple[str, list[str], list[list]]:
    if report_type in ("inventory", "low_stock"):
        products = db.query(Product).options(joinedload(Product.category), joinedload(Product.inventory_records)).filter(Product.is_active == True).all()
        headers = ["SKU", "Product Name", "Brand", "Category", "Available", "Reserved", "Damaged", "Min Level", "Std Cost (INR)", "Status"]
        rows = []
        for p in products:
            avail = sum(i.available_qty for i in p.inventory_records)
            if report_type == "low_stock" and avail > p.min_stock_level:
                continue
            if not _matches_filters(None, p.id, f"{p.sku} {p.name} {p.brand or ''}", product_id=product_id, q=q):
                continue
            res = sum(i.reserved_qty for i in p.inventory_records)
            dmg = sum(i.damaged_qty for i in p.inventory_records)
            status = "Out of Stock" if avail == 0 else ("Low Stock" if avail <= p.min_stock_level else "In Stock")
            rows.append([p.sku, p.name, p.brand or "-", p.category.name if p.category else "-", avail, res, dmg, p.min_stock_level, float(p.standard_cost), status])
        title = "Low & Out-of-Stock Report" if report_type == "low_stock" else "Inventory Stock Report"
        return title, headers, rows

    if report_type in ("stock_movements", "stock_inward", "stock_outward"):
        tx_q = (
            db.query(StockTransaction)
            .options(joinedload(StockTransaction.product), joinedload(StockTransaction.warehouse), joinedload(StockTransaction.performed_by))
            .order_by(StockTransaction.created_at.desc())
        )
        if report_type == "stock_inward":
            tx_q = tx_q.filter(StockTransaction.transaction_type.in_(["received", "returned"]))
        elif report_type == "stock_outward":
            tx_q = tx_q.filter(StockTransaction.transaction_type.in_(["issued", "borrowed", "damaged", "expired"]))
        txs = tx_q.all()
        headers = ["Txn Code", "Date/Time", "Ref #", "SKU", "Product", "Warehouse", "Type", "Qty", "Balance After", "User", "Party / Recipient", "Reason"]
        rows = []
        for t in txs:
            blob = f"{t.transaction_code} {t.reference_code or ''} {t.product.sku if t.product else ''} {t.product.name if t.product else ''} {t.counterparty_name or t.recipient_name or ''} {t.reason}"
            if not _matches_filters(t.created_at, t.product_id, blob, start_date=start_date, end_date=end_date, product_id=product_id, q=q):
                continue
            rows.append(
                [
                    t.transaction_code,
                    t.created_at.strftime("%Y-%m-%d %H:%M") if t.created_at else "",
                    t.reference_code or "-",
                    t.product.sku if t.product else "",
                    t.product.name if t.product else "",
                    t.warehouse.name if t.warehouse else "",
                    t.transaction_type,
                    t.quantity,
                    t.balance_after,
                    t.performed_by.full_name if t.performed_by else "",
                    t.counterparty_name or t.recipient_name or "-",
                    t.reason,
                ]
            )
        title = (
            "Stock Inward Report"
            if report_type == "stock_inward"
            else "Stock Outward Report"
            if report_type == "stock_outward"
            else "Stock Movement History Report"
        )
        return title, headers, rows

    if report_type == "vendor_comparison":
        quotes = db.query(VendorQuotation).options(joinedload(VendorQuotation.vendor)).all()
        headers = ["Quote Code", "Product", "Vendor", "Regular?", "Unit Price", "Prev Price", "GST %", "Shipping", "Lead Time (Days)", "Status"]
        rows = [
            [
                q.quotation_code,
                q.product_name,
                q.vendor.company_name if q.vendor else "",
                "Yes" if (q.vendor and q.vendor.is_regular_vendor) else "No",
                float(q.quoted_unit_price),
                float(q.previous_purchase_price) if q.previous_purchase_price else "-",
                float(q.gst_rate),
                float(q.shipping_charges),
                q.delivery_days,
                q.status,
            ]
            for q in quotes
        ]
        return "Vendor Price Comparison Report", headers, rows

    if report_type == "purchase_history":
        pos = db.query(PurchaseOrder).order_by(PurchaseOrder.created_at.desc()).all()
        headers = ["PO Code", "Date", "Supplier", "Product", "Ordered Qty", "Received Qty", "Total Amount (INR)", "PO Status", "Payment Status"]
        rows = [
            [
                po.po_code,
                po.created_at.strftime("%Y-%m-%d") if po.created_at else "",
                po.supplier_name,
                po.product_name,
                po.ordered_quantity,
                po.received_quantity,
                float(po.total_amount),
                po.status,
                po.payment_status,
            ]
            for po in pos
        ]
        return "Purchase History Report", headers, rows

    if report_type == "monthly_expenses":
        pos = db.query(PurchaseOrder).filter(PurchaseOrder.status != "cancelled").all()
        monthly = defaultdict(lambda: {"orders": 0, "spend": 0.0})
        for po in pos:
            key = po.created_at.strftime("%Y-%m") if po.created_at else "Unknown"
            monthly[key]["orders"] += 1
            monthly[key]["spend"] += float(po.total_amount)
        headers = ["Month", "Purchase Orders", "Total Procurement Expense (INR)"]
        rows = [[m, d["orders"], round(d["spend"], 2)] for m, d in sorted(monthly.items())]
        return "Monthly Procurement Expenses Report", headers, rows

    if report_type == "cost_savings":
        prs = db.query(PurchaseRequest).order_by(PurchaseRequest.created_at.desc()).all()
        headers = ["PR Code", "Title", "Recommended Supplier", "Regular Vendor Cost", "Estimated Cost", "Savings (INR)", "Savings %", "Status"]
        rows = [
            [
                pr.pr_code,
                pr.title,
                pr.selected_source_name or pr.recommended_source_name or "-",
                float(pr.regular_vendor_cost),
                float(pr.total_estimated_cost),
                float(pr.expected_savings),
                f"{float(pr.savings_percentage):.2f}%",
                pr.status,
            ]
            for pr in prs
        ]
        return "Procurement Cost Savings Report", headers, rows

    if report_type == "pending_approvals":
        prs = (
            db.query(PurchaseRequest)
            .filter(PurchaseRequest.status.in_(["pending_approval", "info_requested"]))
            .order_by(PurchaseRequest.created_at.desc())
            .all()
        )
        headers = ["PR Code", "Title", "Recommended Source", "Estimated Cost (INR)", "Expected Savings (INR)", "Status", "Submitted At"]
        rows = [
            [
                pr.pr_code,
                pr.title,
                pr.recommended_source_name or "-",
                float(pr.total_estimated_cost),
                float(pr.expected_savings),
                pr.status,
                pr.submitted_at.strftime("%Y-%m-%d %H:%M") if pr.submitted_at else "-",
            ]
            for pr in prs
        ]
        return "Pending Purchase Approvals Report", headers, rows

    if report_type == "warehouse_stock":
        invs = (
            db.query(Inventory)
            .options(joinedload(Inventory.warehouse), joinedload(Inventory.storage_location), joinedload(Inventory.product))
            .all()
        )
        headers = ["Warehouse", "Type", "Zone / Rack / Bin", "SKU", "Product", "Available", "Reserved", "Damaged"]
        rows = [
            [
                i.warehouse.name if i.warehouse else "",
                i.warehouse.warehouse_type if i.warehouse else "",
                f"{i.storage_location.zone} / {i.storage_location.rack_number} / {i.storage_location.bin_code}" if i.storage_location else "",
                i.product.sku if i.product else "",
                i.product.name if i.product else "",
                i.available_qty,
                i.reserved_qty,
                i.damaged_qty,
            ]
            for i in invs
        ]
        return "Warehouse-wise Stock Report", headers, rows

    raise HTTPException(status_code=400, detail=f"Unsupported report type: {report_type}")


@router.get("/preview/{report_type}")
def preview_report(
    report_type: str,
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    product_id: Optional[int] = Query(default=None),
    q: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "boss")),
):
    title, headers, rows = _build_report_dataset(
        report_type, db, start_date=start_date, end_date=end_date, product_id=product_id, q=q
    )
    return {"title": title, "headers": headers, "rows": rows}


@router.get("/download/{report_type}")
def download_report(
    report_type: str,
    file_format: str = Query(default="csv", pattern="^(csv|xlsx|pdf)$"),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    product_id: Optional[int] = Query(default=None),
    q: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    _user: User = Depends(require_roles("admin", "boss")),
):
    title, headers, rows = _build_report_dataset(
        report_type, db, start_date=start_date, end_date=end_date, product_id=product_id, q=q
    )
    filename_base = f"smartstock_{report_type}"

    if file_format == "csv":
        content = generate_csv_bytes(headers, rows)
        return Response(
            content=content,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{filename_base}.csv"'},
        )
    if file_format == "xlsx":
        content = generate_excel_bytes(title, headers, rows)
        return Response(
            content=content,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename_base}.xlsx"'},
        )
    content = generate_pdf_bytes(title, headers, rows)
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename_base}.pdf"'},
    )
