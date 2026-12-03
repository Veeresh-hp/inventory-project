from collections import defaultdict
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from ..auth import get_current_user
from ..database import get_db
from ..models import (
    Category,
    Inventory,
    MarketPriceComparison,
    Product,
    ProductRequest,
    PurchaseOrder,
    PurchaseRequest,
    StockTransaction,
    User,
    Vendor,
    VendorQuotation,
    Warehouse,
)
from ..services.comparison_engine import build_price_comparison

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/summary")
def get_dashboard_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    role_name = current_user.role.name if current_user.role else ""
    products = db.query(Product).options(joinedload(Product.category), joinedload(Product.inventory_records)).filter(Product.is_active == True).all()
    total_products = len(products)
    total_available_stock = 0
    low_stock_count = 0
    out_of_stock_count = 0

    category_dist: dict[str, dict] = {}
    for p in products:
        avail = sum(inv.available_qty for inv in p.inventory_records)
        total_available_stock += avail
        if avail == 0:
            out_of_stock_count += 1
        elif avail <= p.min_stock_level:
            low_stock_count += 1

        cat_name = p.category.name if p.category else "Uncategorized"
        if cat_name not in category_dist:
            category_dist[cat_name] = {"category": cat_name, "products": 0, "stock_qty": 0}
        category_dist[cat_name]["products"] += 1
        category_dist[cat_name]["stock_qty"] += avail

    total_warehouses = db.query(Warehouse).filter(Warehouse.is_active == True).count()
    total_vendors = db.query(Vendor).filter(Vendor.is_active == True).count()
    total_categories = db.query(Category).count()

    pr_query = db.query(PurchaseRequest)
    po_query = db.query(PurchaseOrder).filter(PurchaseOrder.status != "cancelled")
    if role_name == "admin":
        pr_query = pr_query.filter(PurchaseRequest.requested_by_id == current_user.id)
        po_query = po_query.filter(PurchaseOrder.created_by_id == current_user.id)
    elif role_name == "pending":
        pr_query = pr_query.filter(PurchaseRequest.id == -1)
        po_query = po_query.filter(PurchaseOrder.id == -1)

    prs = pr_query.all()
    pending_prs = sum(1 for pr in prs if pr.status in ("pending_approval", "info_requested"))
    approved_prs = sum(1 for pr in prs if pr.status in ("approved", "po_created"))
    rejected_prs = sum(1 for pr in prs if pr.status == "rejected")
    draft_prs = sum(1 for pr in prs if pr.status == "draft")

    pos = po_query.all()
    total_procurement_expenses = round(sum(float(po.total_amount) for po in pos), 2)

    estimated_savings = round(
        sum(
            float(pr.expected_savings)
            for pr in prs
            if pr.status in ("pending_approval", "approved", "po_created") and float(pr.expected_savings) > 0
        ),
        2,
    )

    # Monthly purchasing expenses
    monthly_map: dict[str, dict] = defaultdict(lambda: {"month": "", "expenses": 0.0, "orders": 0})
    for po in pos:
        dt = po.created_at or datetime.now(timezone.utc)
        key = dt.strftime("%Y-%m")
        label = dt.strftime("%b %Y")
        monthly_map[key]["month"] = label
        monthly_map[key]["expenses"] = round(monthly_map[key]["expenses"] + float(po.total_amount), 2)
        monthly_map[key]["orders"] += 1
    monthly_expenses = [monthly_map[k] for k in sorted(monthly_map.keys())]

    # Stock movement summary by day/type
    txs = db.query(StockTransaction).order_by(StockTransaction.created_at.asc()).all()
    total_stock_inward = sum(t.quantity for t in txs if t.transaction_type in ("received", "returned"))
    total_stock_outward = sum(
        t.quantity for t in txs if t.transaction_type in ("issued", "borrowed", "damaged", "expired")
    )
    movement_map: dict[str, dict] = defaultdict(lambda: {"date": "", "received": 0, "issued": 0, "damaged": 0})
    for tx in txs:
        dt = tx.created_at or datetime.now(timezone.utc)
        key = dt.strftime("%Y-%m-%d")
        movement_map[key]["date"] = dt.strftime("%d %b")
        if tx.transaction_type in ("received", "returned"):
            movement_map[key]["received"] += tx.quantity
        elif tx.transaction_type in ("issued", "borrowed"):
            movement_map[key]["issued"] += tx.quantity
        elif tx.transaction_type in ("damaged", "expired"):
            movement_map[key]["damaged"] += tx.quantity
    stock_movements_chart = [movement_map[k] for k in sorted(movement_map.keys())][-14:]

    # Vendor-wise purchasing
    vendor_spend: dict[str, float] = defaultdict(float)
    for po in pos:
        vendor_spend[po.supplier_name] += float(po.total_amount)
    vendor_purchasing_chart = [
        {"vendor": name, "total_spend": round(val, 2)}
        for name, val in sorted(vendor_spend.items(), key=lambda x: -x[1])[:8]
    ]

    approval_status_chart = [
        {"status": "Pending", "count": pending_prs},
        {"status": "Approved / PO", "count": approved_prs},
        {"status": "Rejected", "count": rejected_prs},
        {"status": "Draft", "count": draft_prs},
    ]

    req_query = db.query(ProductRequest).options(joinedload(ProductRequest.assigned_manager))
    if role_name == "admin":
        req_query = req_query.filter(
            (ProductRequest.assigned_manager_id == current_user.id)
            | ((ProductRequest.assigned_manager_id.is_(None)) & (ProductRequest.requested_by_id == current_user.id))
        )
    elif role_name == "pending":
        req_query = req_query.filter(ProductRequest.requested_by_id == current_user.id)
    recent_requests = (
        req_query
        .order_by(ProductRequest.created_at.desc())
        .limit(5)
        .all()
    )

    # Product vs E-Commerce & 2 Vendors Comparison Datasets
    all_quotes = db.query(VendorQuotation).options(joinedload(VendorQuotation.vendor)).all()
    all_market = db.query(MarketPriceComparison).all()
    quotes_by_prod: dict[int, list] = defaultdict(list)
    market_by_prod: dict[int, list] = defaultdict(list)
    for q in all_quotes:
        if q.product_id:
            quotes_by_prod[q.product_id].append(q)
    for m in all_market:
        if m.product_id:
            market_by_prod[m.product_id].append(m)

    product_comparisons = []
    for p in products:
        v_qs = quotes_by_prod.get(p.id, [])
        m_ls = market_by_prod.get(p.id, [])
        if not v_qs and not m_ls:
            continue
        bench_qty = p.reorder_quantity or 50
        comp = build_price_comparison(
            required_quantity=bench_qty,
            vendor_quotations=v_qs,
            market_listings=m_ls,
        )
        avail = sum(inv.available_qty for inv in p.inventory_records)
        product_comparisons.append(
            {
                "product_id": p.id,
                "sku": p.sku,
                "product_name": p.name,
                "benchmark_qty": bench_qty,
                "available_stock": avail,
                "best_value_source": comp["best_value_option"]["source_name"] if comp["best_value_option"] else None,
                "max_savings": comp["best_value_option"]["savings_vs_regular"] if comp["best_value_option"] else 0,
                "max_savings_pct": comp["best_value_option"]["savings_pct_vs_regular"] if comp["best_value_option"] else 0,
                "options": [
                    {
                        "option_id": o["option_id"],
                        "source_name": o["source_name"],
                        "channel": "Vendor" if o["source_type"] == "vendor_quotation" else "E-Commerce",
                        "unit_price": o["unit_price"],
                        "base_subtotal": o["base_subtotal"],
                        "taxes_and_shipping": round(o["gst_amount"] + o["shipping_charges"], 2),
                        "total_landed_cost": o["total_landed_cost"],
                        "delivery_days": o["delivery_days"],
                        "is_best_value": o["is_best_value"],
                        "is_regular_vendor": o["is_regular_vendor"],
                    }
                    for o in comp["options"]
                ],
            }
        )

    return {
        "kpis": {
            "total_products": total_products,
            "total_available_stock": total_available_stock,
            "low_stock_products": low_stock_count,
            "out_of_stock_products": out_of_stock_count,
            "total_warehouses": total_warehouses,
            "total_vendors": total_vendors,
            "total_categories": total_categories,
            "total_stock_inward": total_stock_inward,
            "total_stock_outward": total_stock_outward,
            "pending_purchase_requests": pending_prs,
            "approved_purchase_requests": approved_prs,
            "rejected_purchase_requests": rejected_prs,
            "total_procurement_expenses": total_procurement_expenses,
            "estimated_savings": estimated_savings,
        },
        "charts": {
            "monthly_expenses": monthly_expenses,
            "stock_movements": stock_movements_chart,
            "vendor_purchasing": vendor_purchasing_chart,
            "category_distribution": list(category_dist.values()),
            "approval_status": approval_status_chart,
            "product_comparisons": product_comparisons,
        },
        "low_stock_list": [
            {
                "id": p.id,
                "sku": p.sku,
                "name": p.name,
                "available": sum(inv.available_qty for inv in p.inventory_records),
                "min_stock_level": p.min_stock_level,
            }
            for p in products
            if sum(inv.available_qty for inv in p.inventory_records) <= p.min_stock_level
        ][:8],
        "recent_products": [
            {
                "id": p.id,
                "sku": p.sku,
                "name": p.name,
                "category_name": p.category.name if p.category else "",
                "selling_price": float(p.selling_price),
                "available": sum(inv.available_qty for inv in p.inventory_records),
            }
            for p in sorted(products, key=lambda x: x.id, reverse=True)[:5]
        ],
        "recent_product_requests": [
            {
                "id": r.id,
                "request_code": r.request_code,
                "product_name": r.requested_product_name,
                "quantity": r.requested_quantity,
                "shortage": 0 if r.status in ("fulfilled_internally", "cancelled") else r.shortage_quantity,
                "status": r.status,
                "requester_name": r.requester_name,
                "assigned_manager_id": r.assigned_manager_id,
                "assigned_manager_name": r.assigned_manager.full_name if r.assigned_manager else None,
            }
            for r in recent_requests
        ],
    }


@router.get("/search")
def global_search(
    q: str = Query(min_length=1),
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    term = f"%{q.strip()}%"
    products = (
        db.query(Product)
        .filter(Product.is_active == True, (Product.name.ilike(term) | Product.sku.ilike(term) | Product.brand.ilike(term)))
        .limit(8)
        .all()
    )
    vendors = (
        db.query(Vendor)
        .filter(Vendor.is_active == True, (Vendor.company_name.ilike(term) | Vendor.contact_person.ilike(term)))
        .limit(6)
        .all()
    )
    prs = (
        db.query(PurchaseRequest)
        .filter(PurchaseRequest.pr_code.ilike(term) | PurchaseRequest.title.ilike(term))
        .limit(6)
        .all()
    )
    return {
        "products": [{"id": p.id, "sku": p.sku, "name": p.name, "brand": p.brand} for p in products],
        "vendors": [{"id": v.id, "vendor_code": v.vendor_code, "company_name": v.company_name} for v in vendors],
        "purchase_requests": [{"id": pr.id, "pr_code": pr.pr_code, "title": pr.title, "status": pr.status} for pr in prs],
    }
