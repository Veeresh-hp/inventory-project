from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session, joinedload

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import (
    ApprovalHistory,
    Category,
    GoodsReceipt,
    Inventory,
    Payment,
    Product,
    ProductRequest,
    PurchaseOrder,
    PurchaseRequest,
    PurchaseRequestItem,
    StorageLocation,
    User,
    Vendor,
    VendorProduct,
)
from ..schemas import (
    ApprovalDecisionPayload,
    DirectStockBuyCreate,
    GoodsReceiptCreate,
    PaymentCreate,
    PRDispatchPayload,
    PurchaseOrderCreate,
    PurchaseRequestCreate,
)
from ..services.audit import log_audit
from ..services.notifications import (
    create_in_app_notification,
    send_email_notification,
    send_whatsapp_message,
)
from ..services.pdf_documents import generate_po_pdf
from .inventory import execute_stock_movement

router = APIRouter(prefix="/api/purchases", tags=["Purchase Requests, Approvals, POs & GRN"])


def _calc_total(unit_price: Decimal, quantity: int, gst_rate: Decimal, shipping: Decimal) -> tuple[Decimal, Decimal]:
    subtotal = unit_price * Decimal(str(quantity))
    gst = (subtotal * gst_rate / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total = (subtotal + gst + shipping).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return gst, total


def _serialize_pr(pr: PurchaseRequest) -> dict:
    return {
        "id": pr.id,
        "pr_code": pr.pr_code,
        "product_request_id": pr.product_request_id,
        "requested_by": pr.requested_by.full_name if pr.requested_by else "",
        "approver": pr.approver.full_name if pr.approver else None,
        "title": pr.title,
        "reason": pr.reason,
        "internal_stock_snapshot": pr.internal_stock_snapshot or {},
        "comparison_summary": pr.comparison_summary or {},
        "regular_vendor_id": pr.regular_vendor_id,
        "recommended_vendor_id": pr.recommended_vendor_id,
        "recommended_source_name": pr.recommended_source_name,
        "selected_vendor_id": pr.selected_vendor_id,
        "selected_source_name": pr.selected_source_name,
        "total_estimated_cost": float(pr.total_estimated_cost),
        "regular_vendor_cost": float(pr.regular_vendor_cost),
        "expected_savings": float(pr.expected_savings),
        "savings_percentage": float(pr.savings_percentage),
        "delivery_info": pr.delivery_info,
        "product_links": pr.product_links or [],
        "attachments": pr.attachments or [],
        "status": pr.status,
        "boss_comments": pr.boss_comments,
        "submitted_at": pr.submitted_at,
        "decided_at": pr.decided_at,
        "created_at": pr.created_at,
        "items": [
            {
                "id": it.id,
                "product_id": it.product_id,
                "product_name": it.product_name,
                "specifications": it.specifications,
                "quantity": it.quantity,
                "unit_price": float(it.unit_price),
                "gst_rate": float(it.gst_rate),
                "shipping_charges": float(it.shipping_charges),
                "total_cost": float(it.total_cost),
            }
            for it in pr.items
        ],
        "history": [
            {
                "id": h.id,
                "action": h.action,
                "actor_name": h.actor.full_name if h.actor else "",
                "selected_vendor_name": h.selected_vendor_name,
                "comments": h.comments,
                "created_at": h.created_at,
            }
            for h in pr.history
        ],
    }


@router.get("/requests")
def list_purchase_requests(
    status: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    role_name = current_user.role.name if current_user.role else ""
    query = db.query(PurchaseRequest).options(
        joinedload(PurchaseRequest.items),
        joinedload(PurchaseRequest.history).joinedload(ApprovalHistory.actor),
        joinedload(PurchaseRequest.requested_by),
        joinedload(PurchaseRequest.approver),
    )
    if role_name == "admin":
        query = query.filter(PurchaseRequest.requested_by_id == current_user.id)
    elif role_name != "boss":
        return []
    if status:
        query = query.filter(PurchaseRequest.status == status)
    prs = query.order_by(PurchaseRequest.created_at.desc()).all()
    return [_serialize_pr(pr) for pr in prs]


@router.post("/requests")
def create_purchase_request(
    payload: PurchaseRequestCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    # Business Rule #1 & #3: Check internal stock if product_id is linked
    stock_snapshot = {}
    if payload.product_id:
        invs = db.query(Inventory).filter(Inventory.product_id == payload.product_id).all()
        total_avail = sum(i.available_qty for i in invs)
        stock_snapshot = {"product_id": payload.product_id, "available_at_pr_creation": total_avail}

    _, total_cost = _calc_total(payload.unit_price, payload.quantity, payload.gst_rate, payload.shipping_charges)
    reg_cost = payload.regular_vendor_cost if payload.regular_vendor_cost > 0 else total_cost
    savings = max(Decimal("0.00"), reg_cost - total_cost)
    savings_pct = (
        ((savings / reg_cost) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if reg_cost > 0
        else Decimal("0.00")
    )

    pr_code = f"PR-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    initial_status = "pending_approval" if payload.submit_immediately else "draft"

    pr = PurchaseRequest(
        pr_code=pr_code,
        product_request_id=payload.product_request_id,
        requested_by_id=current_user.id,
        title=payload.title,
        reason=payload.reason,
        internal_stock_snapshot=stock_snapshot,
        comparison_summary=payload.comparison_summary or {},
        regular_vendor_id=payload.regular_vendor_id,
        recommended_vendor_id=payload.recommended_vendor_id,
        recommended_source_name=payload.recommended_source_name,
        total_estimated_cost=total_cost,
        regular_vendor_cost=reg_cost,
        expected_savings=savings,
        savings_percentage=savings_pct,
        delivery_info=payload.delivery_info,
        product_links=payload.product_links,
        attachments=payload.attachments,
        status=initial_status,
        submitted_at=datetime.now(timezone.utc) if payload.submit_immediately else None,
    )
    db.add(pr)
    db.flush()

    db.add(
        PurchaseRequestItem(
            purchase_request_id=pr.id,
            product_id=payload.product_id,
            product_name=payload.product_name,
            specifications=payload.specifications,
            quantity=payload.quantity,
            unit_price=payload.unit_price,
            gst_rate=payload.gst_rate,
            shipping_charges=payload.shipping_charges,
            total_cost=total_cost,
        )
    )
    db.add(
        ApprovalHistory(
            purchase_request_id=pr.id,
            actor_id=current_user.id,
            action="submitted" if payload.submit_immediately else "saved_draft",
            selected_vendor_name=payload.recommended_source_name,
            comments=payload.reason,
        )
    )

    if payload.product_request_id:
        prod_req = db.query(ProductRequest).filter(ProductRequest.id == payload.product_request_id).first()
        if prod_req:
            prod_req.status = "pr_created"

    if payload.submit_immediately:
        create_in_app_notification(
            db,
            target_role="boss",
            category="approval_request",
            title=f"Approval Requested: {pr_code}",
            message=f"{payload.title} — Est. ₹{total_cost} (Savings: ₹{savings} / {savings_pct}%). Submitted by {current_user.full_name}.",
            entity_type="purchase_request",
            entity_id=pr.id,
        )

    log_audit(db, actor=current_user, action="purchase_request_created", entity_type="purchase_request", entity_id=pr.id)
    db.commit()

    created = (
        db.query(PurchaseRequest)
        .options(
            joinedload(PurchaseRequest.items),
            joinedload(PurchaseRequest.history).joinedload(ApprovalHistory.actor),
            joinedload(PurchaseRequest.requested_by),
            joinedload(PurchaseRequest.approver),
        )
        .filter(PurchaseRequest.id == pr.id)
        .first()
    )
    return _serialize_pr(created)


@router.post("/requests/{pr_id}/submit")
def submit_purchase_request(
    pr_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    pr = db.query(PurchaseRequest).filter(PurchaseRequest.id == pr_id).first()
    if not pr:
        raise HTTPException(status_code=404, detail="Purchase request not found")
    if pr.requested_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="This purchase request belongs to another manager")
    if pr.status not in ("draft", "info_requested"):
        raise HTTPException(status_code=400, detail=f"Cannot submit PR from status '{pr.status}'")

    pr.status = "pending_approval"
    pr.submitted_at = datetime.now(timezone.utc)
    db.add(
        ApprovalHistory(
            purchase_request_id=pr.id,
            actor_id=current_user.id,
            action="submitted",
            selected_vendor_name=pr.recommended_source_name,
            comments="Submitted for executive approval.",
        )
    )
    create_in_app_notification(
        db,
        target_role="boss",
        category="approval_request",
        title=f"Approval Requested: {pr.pr_code}",
        message=f"{pr.title} — Total Est. ₹{pr.total_estimated_cost}.",
        entity_type="purchase_request",
        entity_id=pr.id,
    )
    log_audit(db, actor=current_user, action="purchase_request_submitted", entity_type="purchase_request", entity_id=pr.id)
    db.commit()
    return {"status": "pending_approval", "pr_code": pr.pr_code}


@router.post("/requests/{pr_id}/dispatch")
async def dispatch_pr_to_boss(
    pr_id: int,
    payload: PRDispatchPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    pr = db.query(PurchaseRequest).filter(PurchaseRequest.id == pr_id).first()
    if not pr:
        raise HTTPException(status_code=404, detail="Purchase request not found")
    if pr.requested_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="This purchase request belongs to another manager")

    boss = db.query(User).join(User.role).filter(User.role.has(name="boss")).first()
    target_email = payload.recipient or (boss.email if boss else "boss@smartstock.erp")
    target_phone = payload.recipient or (boss.phone if boss and boss.phone else "+919810099887")

    summary_text = (
        f"SmartStock ERP Purchase Approval Request: {pr.pr_code}\n"
        f"Title: {pr.title}\n"
        f"Recommended Supplier: {pr.recommended_source_name}\n"
        f"Estimated Cost: ₹{pr.total_estimated_cost}\n"
        f"Expected Savings vs Regular Vendor: ₹{pr.expected_savings} ({pr.savings_percentage}%)\n"
        f"Reason: {pr.reason}\n"
        f"Please log into SmartStock ERP to Approve, Reject, or Request Info."
    )

    if payload.channel == "email":
        res = send_email_notification(
            to_email=target_email,
            subject=f"Purchase Approval Needed: {pr.pr_code} — {pr.title}",
            body_text=summary_text,
        )
    else:
        res = await send_whatsapp_message(to_phone=target_phone, message_text=summary_text)

    log_audit(db, actor=current_user, action="pr_notification_dispatched", entity_type="purchase_request", entity_id=pr.id, details=res)
    db.commit()
    return res


@router.post("/requests/{pr_id}/decide")
def decide_purchase_request(
    pr_id: int,
    payload: ApprovalDecisionPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("boss")),
):
    """Only Boss / Approver role can approve, reject, request info, or change vendor."""
    pr = db.query(PurchaseRequest).filter(PurchaseRequest.id == pr_id).first()
    if not pr:
        raise HTTPException(status_code=404, detail="Purchase request not found")
    if pr.status not in ("pending_approval", "info_requested"):
        raise HTTPException(status_code=400, detail=f"PR in status '{pr.status}' cannot be decided")

    if payload.action == "rejected" and not (payload.comments and payload.comments.strip()):
        raise HTTPException(status_code=400, detail="Please provide a rejection reason in comments")

    if payload.selected_vendor_id:
        pr.selected_vendor_id = payload.selected_vendor_id
    if payload.selected_source_name:
        pr.selected_source_name = payload.selected_source_name
    if payload.override_total_cost is not None:
        pr.total_estimated_cost = payload.override_total_cost

    if payload.action == "vendor_changed":
        pr.status = "pending_approval"
    else:
        pr.status = payload.action
        pr.approver_id = current_user.id
        pr.decided_at = datetime.now(timezone.utc)

    if payload.comments:
        pr.boss_comments = payload.comments

    if payload.action == "approved" and not pr.selected_source_name:
        pr.selected_vendor_id = pr.recommended_vendor_id
        pr.selected_source_name = pr.recommended_source_name

    db.add(
        ApprovalHistory(
            purchase_request_id=pr.id,
            actor_id=current_user.id,
            action=payload.action,
            selected_vendor_name=pr.selected_source_name or pr.recommended_source_name,
            comments=payload.comments,
        )
    )
    create_in_app_notification(
        db,
        user_id=pr.requested_by_id,
        category="approval_decision",
        title=f"PR {pr.pr_code} {payload.action.replace('_', ' ').title()}",
        message=f"{current_user.full_name} marked {pr.pr_code} as '{payload.action}'. {payload.comments or ''}".strip(),
        entity_type="purchase_request",
        entity_id=pr.id,
    )
    log_audit(
        db,
        actor=current_user,
        action=f"pr_{payload.action}",
        entity_type="purchase_request",
        entity_id=pr.id,
        details={"comments": payload.comments, "selected_source": pr.selected_source_name},
    )
    db.commit()
    return {"status": pr.status, "pr_code": pr.pr_code}


# --- Purchase Orders (Only created AFTER explicit Boss approval) ---
@router.get("/orders")
def list_purchase_orders(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    role_name = current_user.role.name if current_user.role else ""
    query = db.query(PurchaseOrder).options(
        joinedload(PurchaseOrder.receipts),
        joinedload(PurchaseOrder.payments),
    )
    if role_name == "admin":
        query = query.filter(PurchaseOrder.created_by_id == current_user.id)
    elif role_name != "boss":
        return []
    pos = query.order_by(PurchaseOrder.created_at.desc()).all()
    return [
        {
            "id": po.id,
            "po_code": po.po_code,
            "purchase_request_id": po.purchase_request_id,
            "vendor_id": po.vendor_id,
            "supplier_name": po.supplier_name,
            "product_id": po.product_id,
            "product_name": po.product_name,
            "ordered_quantity": po.ordered_quantity,
            "received_quantity": po.received_quantity,
            "unit_price": float(po.unit_price),
            "gst_amount": float(po.gst_amount),
            "shipping_charges": float(po.shipping_charges),
            "total_amount": float(po.total_amount),
            "expected_delivery_date": po.expected_delivery_date,
            "status": po.status,
            "payment_status": po.payment_status,
            "notes": po.notes,
            "created_at": po.created_at,
            "receipts": [
                {
                    "id": r.id,
                    "grn_code": r.grn_code,
                    "received_quantity": r.received_quantity,
                    "damaged_quantity": r.damaged_quantity,
                    "received_at": r.received_at,
                    "verification_notes": r.verification_notes,
                }
                for r in po.receipts
            ],
            "payments": [
                {
                    "id": pay.id,
                    "payment_code": pay.payment_code,
                    "amount": float(pay.amount),
                    "payment_method": pay.payment_method,
                    "transaction_reference": pay.transaction_reference,
                    "paid_at": pay.paid_at,
                }
                for pay in po.payments
            ],
        }
        for po in pos
    ]


@router.post("/orders")
def create_purchase_order(
    payload: PurchaseOrderCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    pr = (
        db.query(PurchaseRequest)
        .options(joinedload(PurchaseRequest.items))
        .filter(PurchaseRequest.id == payload.purchase_request_id)
        .first()
    )
    if not pr:
        raise HTTPException(status_code=404, detail="Purchase request not found")
    if pr.requested_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="This purchase request belongs to another manager")
    if pr.status != "approved":
        raise HTTPException(
            status_code=400,
            detail="Business Rule Violation: Purchase Orders can only be generated after explicit Boss approval.",
        )
    if not pr.items:
        raise HTTPException(status_code=400, detail="Purchase request has no line items")

    item = pr.items[0]
    gst_amt, total_amt = _calc_total(item.unit_price, item.quantity, item.gst_rate, item.shipping_charges)

    po_code = f"PO-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    po = PurchaseOrder(
        po_code=po_code,
        purchase_request_id=pr.id,
        vendor_id=pr.selected_vendor_id or pr.recommended_vendor_id,
        supplier_name=pr.selected_source_name or pr.recommended_source_name or "Selected Supplier",
        product_id=item.product_id,
        product_name=item.product_name,
        ordered_quantity=item.quantity,
        received_quantity=0,
        unit_price=item.unit_price,
        gst_amount=gst_amt,
        shipping_charges=item.shipping_charges,
        total_amount=pr.total_estimated_cost if pr.total_estimated_cost > 0 else total_amt,
        expected_delivery_date=payload.expected_delivery_date or (date.today() + timedelta(days=3)),
        status="ordered",
        payment_status="unpaid",
        created_by_id=current_user.id,
        notes=payload.notes,
    )
    db.add(po)
    pr.status = "po_created"

    if pr.product_request_id:
        req = db.query(ProductRequest).filter(ProductRequest.id == pr.product_request_id).first()
        if req:
            req.status = "completed"

    db.flush()
    create_in_app_notification(
        db,
        target_role="admin",
        category="po_update",
        title=f"Incoming PO Created: {po_code}",
        message=f"PO for {item.quantity} x {item.product_name} from {po.supplier_name}. Verify on physical arrival.",
        entity_type="purchase_order",
        entity_id=po.id,
    )
    log_audit(db, actor=current_user, action="purchase_order_created", entity_type="purchase_order", entity_id=po.id)
    db.commit()
    db.refresh(po)
    return po


def _apply_goods_receipt(
    db: Session,
    *,
    po: PurchaseOrder,
    warehouse_id: int,
    storage_location_id: int,
    received_quantity: int,
    damaged_quantity: int,
    verification_notes: Optional[str],
    current_user: User,
) -> str:
    """Apply physical receipt to a PO: auto-create SKU if new, add stock, update vendor pricing."""
    grn_code = f"GRN-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    grn = GoodsReceipt(
        grn_code=grn_code,
        purchase_order_id=po.id,
        warehouse_id=warehouse_id,
        storage_location_id=storage_location_id,
        received_quantity=received_quantity,
        damaged_quantity=damaged_quantity,
        verified_by_id=current_user.id,
        verification_notes=verification_notes,
    )
    db.add(grn)

    po.received_quantity += received_quantity
    po.status = "received" if po.received_quantity >= po.ordered_quantity else "partially_received"

    if not po.product_id and received_quantity > 0:
        existing_prod = (
            db.query(Product)
            .filter(Product.name.ilike(po.product_name.strip()))
            .first()
        )
        if existing_prod:
            po.product_id = existing_prod.id
        else:
            default_cat = db.query(Category).first()
            if default_cat:
                new_sku = f"PROD-{uuid.uuid4().hex[:6].upper()}"
                suggested_sell = (Decimal(str(po.unit_price)) * Decimal("1.20")).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )
                new_prod = Product(
                    sku=new_sku,
                    name=po.product_name.strip(),
                    category_id=default_cat.id,
                    unit_of_measure="pcs",
                    pack_size=1,
                    standard_cost=po.unit_price,
                    selling_price=suggested_sell,
                    product_purpose="for_sale",
                    guidance_status="pending_guidance",
                    gst_rate=Decimal("18.00"),
                    min_stock_level=5,
                    reorder_quantity=10,
                    description=f"Auto-registered from verified Goods Receipt {grn_code} ({po.po_code})",
                )
                db.add(new_prod)
                db.flush()
                po.product_id = new_prod.id

                create_in_app_notification(
                    db,
                    target_role="boss",
                    category="product_guidance",
                    title=f"New Product Received: {new_prod.name}",
                    message=f"{received_quantity} units received via {po.po_code}. Cost ₹{po.unit_price}, suggested sell ₹{suggested_sell}. Please review guidance.",
                    entity_type="product",
                    entity_id=new_prod.id,
                )

    if po.product_id and received_quantity > 0:
        execute_stock_movement(
            db,
            product_id=po.product_id,
            storage_location_id=storage_location_id,
            transaction_type="received",
            quantity=received_quantity,
            performed_by=current_user,
            counterparty_name=po.supplier_name,
            reference_code=grn_code,
            reason=f"Verified Goods Receipt {grn_code} against {po.po_code}",
            reference_type="goods_receipt",
            reference_id=po.id,
        )

    if po.vendor_id and po.product_id:
        vp = (
            db.query(VendorProduct)
            .filter(VendorProduct.vendor_id == po.vendor_id, VendorProduct.product_id == po.product_id)
            .first()
        )
        if vp:
            vp.last_purchase_price = po.unit_price
            vp.last_purchased_at = datetime.now(timezone.utc)
        else:
            db.add(
                VendorProduct(
                    vendor_id=po.vendor_id,
                    product_id=po.product_id,
                    last_purchase_price=po.unit_price,
                    last_purchased_at=datetime.now(timezone.utc),
                )
            )

    create_in_app_notification(
        db,
        user_id=current_user.id,
        category="goods_received",
        title=f"Goods Received & Verified: {po.po_code}",
        message=f"{grn_code}: {received_quantity} accepted ({damaged_quantity} damaged) for {po.product_name}. Inventory updated.",
        entity_type="purchase_order",
        entity_id=po.id,
    )
    log_audit(db, actor=current_user, action="goods_received", entity_type="goods_receipt", entity_id=po.id, details={"grn_code": grn_code})
    return grn_code


@router.post("/direct-buy")
def manager_direct_buy_stock(
    payload: DirectStockBuyCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    """Allow Managers to buy new or restock items directly (creating a PO, optionally receiving stock immediately)."""
    gst_amt, total_amt = _calc_total(
        payload.unit_price, payload.quantity, payload.gst_rate, payload.shipping_charges
    )
    pr_code = f"PR-DIR-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    pr = PurchaseRequest(
        pr_code=pr_code,
        product_request_id=payload.product_request_id,
        requested_by_id=current_user.id,
        title=f"Direct Purchase: {payload.quantity} x {payload.product_name.strip()}",
        reason=payload.notes or "Direct manager stock purchase",
        internal_stock_snapshot={},
        comparison_summary={},
        recommended_vendor_id=payload.vendor_id,
        recommended_source_name=payload.supplier_name.strip(),
        selected_vendor_id=payload.vendor_id,
        selected_source_name=payload.supplier_name.strip(),
        total_estimated_cost=total_amt,
        regular_vendor_cost=total_amt,
        expected_savings=Decimal("0.00"),
        savings_percentage=Decimal("0.00"),
        status="po_created",
        submitted_at=datetime.now(timezone.utc),
        decided_at=datetime.now(timezone.utc),
    )
    db.add(pr)
    db.flush()

    db.add(
        PurchaseRequestItem(
            purchase_request_id=pr.id,
            product_id=payload.product_id,
            product_name=payload.product_name.strip(),
            quantity=payload.quantity,
            unit_price=payload.unit_price,
            gst_rate=payload.gst_rate,
            shipping_charges=payload.shipping_charges,
            total_cost=total_amt,
        )
    )
    db.add(
        ApprovalHistory(
            purchase_request_id=pr.id,
            actor_id=current_user.id,
            action="direct_purchase",
            selected_vendor_name=payload.supplier_name.strip(),
            comments=payload.notes or "Purchased directly by Manager",
        )
    )

    po_code = f"PO-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    po = PurchaseOrder(
        po_code=po_code,
        purchase_request_id=pr.id,
        vendor_id=payload.vendor_id,
        supplier_name=payload.supplier_name.strip(),
        product_id=payload.product_id,
        product_name=payload.product_name.strip(),
        ordered_quantity=payload.quantity,
        received_quantity=0,
        unit_price=payload.unit_price,
        gst_amount=gst_amt,
        shipping_charges=payload.shipping_charges,
        total_amount=total_amt,
        expected_delivery_date=payload.expected_delivery_date or (date.today() if payload.receive_immediately else date.today() + timedelta(days=3)),
        status="ordered",
        payment_status="unpaid",
        created_by_id=current_user.id,
        notes=payload.notes or "Direct stock purchase",
    )
    db.add(po)
    if payload.product_request_id:
        req = db.query(ProductRequest).filter(ProductRequest.id == payload.product_request_id).first()
        if req:
            req.status = "completed"
    db.flush()

    grn_code = None
    if payload.receive_immediately:
        loc = None
        if payload.storage_location_id:
            loc = db.query(StorageLocation).filter(StorageLocation.id == payload.storage_location_id).first()
        if not loc:
            loc = db.query(StorageLocation).filter(StorageLocation.is_active == True).first()
        if not loc:
            raise HTTPException(status_code=400, detail="No active warehouse storage bin found to receive stock")
        grn_code = _apply_goods_receipt(
            db,
            po=po,
            warehouse_id=payload.warehouse_id or loc.warehouse_id,
            storage_location_id=loc.id,
            received_quantity=payload.quantity,
            damaged_quantity=0,
            verification_notes=payload.notes or f"Immediate stock-in via direct purchase {po_code}",
            current_user=current_user,
        )

    create_in_app_notification(
        db,
        target_role="boss",
        category="po_update",
        title=f"Manager Purchased Stock: {po_code}",
        message=f"{current_user.full_name} ordered {payload.quantity} x {payload.product_name.strip()} from {po.supplier_name} (Total ₹{total_amt}).",
        entity_type="purchase_order",
        entity_id=po.id,
    )
    log_audit(
        db,
        actor=current_user,
        action="direct_stock_purchase",
        entity_type="purchase_order",
        entity_id=po.id,
        details={"po_code": po_code, "received_immediately": payload.receive_immediately},
    )
    db.commit()
    db.refresh(po)
    return {
        "id": po.id,
        "po_code": po.po_code,
        "status": po.status,
        "product_id": po.product_id,
        "grn_code": grn_code,
        "total_amount": float(po.total_amount),
    }


@router.post("/orders/{po_id}/receive")
def record_goods_receipt(
    po_id: int,
    payload: GoodsReceiptCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    """Business Rule #11: Update inventory ONLY after goods are physically received and verified."""
    po = db.query(PurchaseOrder).filter(PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    if po.created_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="This purchase order belongs to another manager")
    if po.status == "received":
        raise HTTPException(status_code=400, detail="Purchase order is already fully received")

    grn_code = _apply_goods_receipt(
        db,
        po=po,
        warehouse_id=payload.warehouse_id,
        storage_location_id=payload.storage_location_id,
        received_quantity=payload.received_quantity,
        damaged_quantity=payload.damaged_quantity,
        verification_notes=payload.verification_notes,
        current_user=current_user,
    )
    db.commit()
    return {"status": po.status, "grn_code": grn_code, "received_quantity": po.received_quantity}


@router.post("/orders/{po_id}/payments")
def record_payment(
    po_id: int,
    payload: PaymentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    """Business Rule #10: Never automatically send payments — only record authorized manual/verified payments."""
    po = db.query(PurchaseOrder).options(joinedload(PurchaseOrder.payments)).filter(PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    if po.created_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="This purchase order belongs to another manager")

    paid_so_far = sum(Decimal(str(p.amount)) for p in po.payments)
    new_total_paid = paid_so_far + payload.amount

    pay_code = f"PAY-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    payment = Payment(
        payment_code=pay_code,
        purchase_order_id=po.id,
        vendor_id=po.vendor_id,
        amount=payload.amount,
        payment_method=payload.payment_method,
        transaction_reference=payload.transaction_reference,
        paid_by_id=current_user.id,
        notes=payload.notes,
    )
    db.add(payment)

    if new_total_paid >= po.total_amount:
        po.payment_status = "paid"
    elif new_total_paid > 0:
        po.payment_status = "partial"

    log_audit(db, actor=current_user, action="payment_recorded", entity_type="payment", entity_id=po.id, details={"amount": float(payload.amount), "method": payload.payment_method})
    db.commit()
    return {"payment_code": pay_code, "payment_status": po.payment_status, "total_paid": float(new_total_paid)}


@router.get("/orders/{po_id}/po-pdf")
def download_po_pdf(
    po_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    po = (
        db.query(PurchaseOrder)
        .options(joinedload(PurchaseOrder.purchase_request).joinedload(PurchaseRequest.approver))
        .filter(PurchaseOrder.id == po_id)
        .first()
    )
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    if current_user.role and current_user.role.name == "admin" and po.created_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="This purchase order belongs to another manager")

    pr_code = po.purchase_request.pr_code if po.purchase_request else "-"
    approver_name = (
        po.purchase_request.approver.full_name
        if po.purchase_request and po.purchase_request.approver
        else "Boss Approved"
    )
    pdf_bytes = generate_po_pdf(
        po_code=po.po_code,
        pr_code=pr_code,
        created_at=po.created_at or datetime.now(),
        supplier_name=po.supplier_name,
        product_name=po.product_name,
        ordered_quantity=po.ordered_quantity,
        unit_price=float(po.unit_price),
        gst_amount=float(po.gst_amount),
        shipping_charges=float(po.shipping_charges),
        total_amount=float(po.total_amount),
        expected_delivery_date=str(po.expected_delivery_date) if po.expected_delivery_date else None,
        approver_name=approver_name,
        notes=po.notes,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{po.po_code}.pdf"'},
    )
