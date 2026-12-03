from datetime import datetime
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session, joinedload

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import (
    Inventory,
    MarketPriceComparison,
    Notification,
    Product,
    ProductRequest,
    Role,
    StockTransaction,
    User,
    Vendor,
    VendorProduct,
    VendorQuotation,
)
from ..schemas import (
    AskBossReorderPayload,
    IssueFromRequestPayload,
    ProductRequestCreate,
    RequestMessagePayload,
    RespondShortageReorderPayload,
)
from ..services.audit import log_audit
from ..services.comparison_engine import build_price_comparison
from ..services.notifications import (
    create_in_app_notification,
    send_email_notification,
    send_whatsapp_message,
)
from ..services.pdf_documents import generate_delivery_challan_pdf
from .inventory import execute_stock_movement

router = APIRouter(prefix="/api/requests", tags=["Product Requests & Sourcing Workflow"])


def _inspect_internal_stock(db: Session, product_id: Optional[int], query_name: str) -> tuple[Optional[Product], list[dict], int, int, int]:
    product: Optional[Product] = None
    if product_id:
        product = db.query(Product).filter(Product.id == product_id, Product.is_active == True).first()
    if not product and query_name:
        product = (
            db.query(Product)
            .filter(Product.is_active == True, Product.name.ilike(f"%{query_name.strip()}%"))
            .first()
        )
    if not product:
        return None, [], 0, 0, 0

    invs = (
        db.query(Inventory)
        .options(joinedload(Inventory.warehouse), joinedload(Inventory.storage_location))
        .filter(Inventory.product_id == product.id)
        .all()
    )
    locations = []
    avail = 0
    reserved = 0
    damaged = 0
    for inv in invs:
        avail += inv.available_qty
        reserved += inv.reserved_qty
        damaged += inv.damaged_qty
        locations.append(
            {
                "inventory_id": inv.id,
                "warehouse_id": inv.warehouse_id,
                "warehouse_code": inv.warehouse.code if inv.warehouse else "",
                "warehouse_name": inv.warehouse.name if inv.warehouse else "",
                "warehouse_type": inv.warehouse.warehouse_type if inv.warehouse else "",
                "storage_location_id": inv.storage_location_id,
                "zone": inv.storage_location.zone if inv.storage_location else "",
                "rack_number": inv.storage_location.rack_number if inv.storage_location else "",
                "bin_code": inv.storage_location.bin_code if inv.storage_location else "",
                "available_qty": inv.available_qty,
                "reserved_qty": inv.reserved_qty,
                "damaged_qty": inv.damaged_qty,
            }
        )
    return product, locations, avail, reserved, damaged


def _issued_qty_for_request(db: Session, request_id: int) -> int:
    rows = (
        db.query(StockTransaction.quantity)
        .filter(
            StockTransaction.reference_type == "product_request",
            StockTransaction.reference_id == request_id,
            StockTransaction.transaction_type == "issued",
        )
        .all()
    )
    return sum(int(r[0]) for r in rows)


def _assert_request_access(req: ProductRequest, user: User) -> None:
    role_name = user.role.name if user.role else ""
    if role_name == "boss":
        return
    if role_name == "admin":
        if req.assigned_manager_id == user.id or (req.assigned_manager_id is None and req.requested_by_id == user.id):
            return
    if role_name == "pending":
        if req.requested_by_id == user.id:
            return
    raise HTTPException(status_code=403, detail="Access denied to this request")


@router.get("")
def list_product_requests(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    role_name = current_user.role.name if current_user.role else ""
    query = db.query(ProductRequest).options(
        joinedload(ProductRequest.assigned_manager),
        joinedload(ProductRequest.requested_by),
    )
    if role_name == "admin":
        query = query.filter(
            (ProductRequest.assigned_manager_id == current_user.id)
            | ((ProductRequest.assigned_manager_id.is_(None)) & (ProductRequest.requested_by_id == current_user.id))
        )
    elif role_name == "pending":
        query = query.filter(ProductRequest.requested_by_id == current_user.id)
    elif role_name != "boss":
        return []

    reqs = query.order_by(ProductRequest.created_at.desc()).all()
    return [
        {
            "id": r.id,
            "request_code": r.request_code,
            "requester_name": r.requester_name,
            "assigned_manager_id": r.assigned_manager_id,
            "assigned_manager_name": r.assigned_manager.full_name if r.assigned_manager else None,
            "requested_by_name": r.requested_by.full_name if r.requested_by else "",
            "product_id": r.product_id,
            "requested_product_name": r.requested_product_name,
            "requested_specs": r.requested_specs,
            "requested_quantity": r.requested_quantity,
            "available_at_check": r.available_at_check,
            "shortage_quantity": 0 if r.status in ("fulfilled_internally", "cancelled") else r.shortage_quantity,
            "urgency": r.urgency,
            "reason": r.reason,
            "status": r.status,
            "created_at": r.created_at,
        }
        for r in reqs
    ]


@router.post("")
def create_product_request(
    payload: ProductRequestCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "boss", "pending")),
):
    role_name = current_user.role.name if current_user.role else ""
    is_boss_order = role_name == "boss"
    is_user_order = role_name == "pending"
    assigned_manager: Optional[User] = None
    if is_boss_order:
        if payload.assigned_manager_id:
            assigned_manager = (
                db.query(User)
                .join(User.role)
                .filter(User.id == payload.assigned_manager_id, Role.name == "admin", User.is_active == True)
                .first()
            )
            if not assigned_manager:
                raise HTTPException(status_code=400, detail="Selected Manager not found or inactive")
        else:
            active_managers = (
                db.query(User)
                .join(User.role)
                .filter(Role.name == "admin", User.is_active == True)
                .order_by(User.id.asc())
                .all()
            )
            if len(active_managers) == 1:
                assigned_manager = active_managers[0]
            elif len(active_managers) > 1:
                raise HTTPException(status_code=400, detail="Please select which Manager to send this order to")
            else:
                raise HTTPException(status_code=400, detail="No active Manager assigned yet. Assign a Manager first.")
    elif not is_user_order:
        assigned_manager = current_user

    product, locations, total_avail, total_res, total_dmg = _inspect_internal_stock(
        db, payload.product_id, payload.requested_product_name
    )
    shortage = max(0, payload.requested_quantity - total_avail)
    status_val = "checked" if shortage == 0 else "sourcing_required"

    req_code = f"REQ-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    pr_req = ProductRequest(
        request_code=req_code,
        requested_by_id=current_user.id,
        assigned_manager_id=assigned_manager.id if assigned_manager else None,
        requester_name=payload.requester_name,
        product_id=product.id if product else None,
        requested_product_name=product.name if product else payload.requested_product_name,
        requested_specs=payload.requested_specs,
        requested_quantity=payload.requested_quantity,
        available_at_check=total_avail,
        shortage_quantity=shortage,
        urgency=payload.urgency,
        reason=payload.reason,
        status=status_val,
    )
    db.add(pr_req)
    db.flush()

    if is_boss_order and assigned_manager:
        create_in_app_notification(
            db,
            user_id=assigned_manager.id,
            category="boss_goods_order",
            title=f"Boss Ordered Goods: {pr_req.requested_product_name}",
            message=(
                f"Boss ({current_user.full_name}) ordered {payload.requested_quantity} units for '{payload.requester_name}'. "
                + (
                    f"{total_avail} is in stock (ready to dispatch!)."
                    if shortage == 0
                    else f"{total_avail} is in stock, {shortage} is shortage — ask Boss to order {shortage} again."
                )
            ),
            entity_type="product_request",
            entity_id=pr_req.id,
        )
    else:
        create_in_app_notification(
            db,
            target_role="boss",
            category="product_request",
            title=f"New Product Request: {pr_req.requested_product_name}",
            message=(
                f"{current_user.full_name} logged {payload.requested_quantity} units for '{payload.requester_name}'. "
                + (
                    f"{total_avail} is in stock (ready to dispatch!)."
                    if shortage == 0
                    else f"{total_avail} is in stock, {shortage} is shortage."
                )
            ),
            entity_type="product_request",
            entity_id=pr_req.id,
        )
    log_audit(
        db,
        actor=current_user,
        action="product_request_created",
        entity_type="product_request",
        entity_id=pr_req.id,
        details={"available": total_avail, "shortage": shortage, "assigned_manager_id": pr_req.assigned_manager_id},
    )
    db.commit()
    db.refresh(pr_req)

    return {
        "request": {
            "id": pr_req.id,
            "request_code": pr_req.request_code,
            "product_id": pr_req.product_id,
            "assigned_manager_id": pr_req.assigned_manager_id,
            "assigned_manager_name": assigned_manager.full_name if assigned_manager else None,
            "requested_product_name": pr_req.requested_product_name,
            "requested_quantity": pr_req.requested_quantity,
            "available_at_check": total_avail,
            "shortage_quantity": shortage,
            "status": pr_req.status,
            "requester_name": pr_req.requester_name,
        },
        "internal_inventory": {
            "matched_product": {
                "id": product.id,
                "sku": product.sku,
                "name": product.name,
                "brand": product.brand,
                "unit_of_measure": product.unit_of_measure,
            }
            if product
            else None,
            "total_available": total_avail,
            "total_reserved": total_res,
            "total_damaged": total_dmg,
            "locations": locations,
        },
    }


@router.get("/{request_id}/sourcing")
def get_request_sourcing_view(
    request_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    req = db.query(ProductRequest).filter(ProductRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Product request not found")
    _assert_request_access(req, current_user)

    product, locations, total_avail, total_res, total_dmg = _inspect_internal_stock(
        db, req.product_id, req.requested_product_name
    )
    already_issued = _issued_qty_for_request(db, req.id)
    remaining_to_fulfill = max(0, req.requested_quantity - already_issued)
    if req.status in ("fulfilled_internally", "cancelled"):
        shortage = 0
    else:
        shortage = max(0, remaining_to_fulfill - total_avail)

    # Fetch registered vendors supplying this product (plus all active vendors)
    vendor_products = []
    if product:
        vendor_products = (
            db.query(VendorProduct)
            .options(joinedload(VendorProduct.vendor))
            .filter(VendorProduct.product_id == product.id)
            .all()
        )
    all_vendors = db.query(Vendor).filter(Vendor.is_active == True).order_by(Vendor.is_regular_vendor.desc()).all()

    # Fetch quotations matching either this request or this product
    q_query = db.query(VendorQuotation).options(joinedload(VendorQuotation.vendor))
    if product:
        q_query = q_query.filter(
            (VendorQuotation.product_request_id == req.id) | (VendorQuotation.product_id == product.id)
        )
    else:
        q_query = q_query.filter(VendorQuotation.product_request_id == req.id)
    quotations = q_query.order_by(VendorQuotation.created_at.desc()).all()

    # Fetch market comparison records
    m_query = db.query(MarketPriceComparison)
    if product:
        m_query = m_query.filter(
            (MarketPriceComparison.product_request_id == req.id) | (MarketPriceComparison.product_id == product.id)
        )
    else:
        m_query = m_query.filter(MarketPriceComparison.product_request_id == req.id)
    market_listings = m_query.order_by(MarketPriceComparison.captured_at.desc()).all()

    # Business Rule #3 & #4: Never recommend external purchase if sufficiently available internally!
    calc_qty = shortage if shortage > 0 else req.requested_quantity
    comparison = build_price_comparison(
        required_quantity=calc_qty,
        vendor_quotations=quotations,
        market_listings=market_listings,
    )

    return {
        "request": {
            "id": req.id,
            "request_code": req.request_code,
            "requester_name": req.requester_name,
            "product_id": product.id if product else req.product_id,
            "requested_product_name": req.requested_product_name,
            "requested_specs": req.requested_specs,
            "requested_quantity": req.requested_quantity,
            "urgency": req.urgency,
            "reason": req.reason,
            "status": req.status,
            "created_at": req.created_at,
        },
        "internal_inventory": {
            "total_available": total_avail,
            "total_reserved": total_res,
            "total_damaged": total_dmg,
            "already_issued": already_issued,
            "remaining_to_fulfill": remaining_to_fulfill,
            "shortage_quantity": shortage,
            "sufficient_stock": shortage == 0 and req.status not in ("fulfilled_internally", "cancelled") and total_avail >= remaining_to_fulfill,
            "locations": locations,
        },
        "registered_vendors": [
            {
                "vendor_id": vp.vendor_id,
                "company_name": vp.vendor.company_name,
                "contact_person": vp.vendor.contact_person,
                "phone": vp.vendor.phone,
                "email": vp.vendor.email,
                "is_regular_vendor": vp.vendor.is_regular_vendor,
                "rating": float(vp.vendor.rating),
                "lead_time_days": vp.lead_time_days,
                "last_purchase_price": float(vp.last_purchase_price) if vp.last_purchase_price else None,
                "last_purchased_at": vp.last_purchased_at,
            }
            for vp in vendor_products
            if vp.vendor and vp.vendor.is_active
        ],
        "all_vendors": [
            {
                "id": v.id,
                "company_name": v.company_name,
                "is_regular_vendor": v.is_regular_vendor,
                "phone": v.phone,
                "email": v.email,
                "avg_delivery_days": v.avg_delivery_days,
                "rating": float(v.rating),
            }
            for v in all_vendors
        ],
        "quotations": [
            {
                "id": q.id,
                "quotation_code": q.quotation_code,
                "vendor_id": q.vendor_id,
                "vendor_name": q.vendor.company_name if q.vendor else "",
                "is_regular_vendor": q.vendor.is_regular_vendor if q.vendor else False,
                "quoted_unit_price": float(q.quoted_unit_price),
                "previous_purchase_price": float(q.previous_purchase_price) if q.previous_purchase_price else None,
                "gst_rate": float(q.gst_rate),
                "shipping_charges": float(q.shipping_charges),
                "delivery_days": q.delivery_days,
                "availability_status": q.availability_status,
                "specifications": q.specifications,
            }
            for q in quotations
        ],
        "market_listings": [
            {
                "id": m.id,
                "platform_name": m.platform_name,
                "seller_name": m.seller_name,
                "product_name": m.product_name,
                "brand": m.brand,
                "specifications": m.specifications,
                "pack_size": m.pack_size,
                "unit_price": float(m.unit_price),
                "gst_rate": float(m.gst_rate),
                "shipping_charges": float(m.shipping_charges),
                "delivery_days": m.delivery_days,
                "product_url": m.product_url,
                "availability_status": m.availability_status,
                "data_source": m.data_source,
                "is_equivalent_spec": m.is_equivalent_spec,
                "spec_mismatch_note": m.spec_mismatch_note,
            }
            for m in market_listings
        ],
        "comparison_engine": comparison,
    }


@router.post("/{request_id}/issue")
def issue_stock_for_request(
    request_id: int,
    payload: IssueFromRequestPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    req = db.query(ProductRequest).filter(ProductRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Product request not found")
    _assert_request_access(req, current_user)
    if not req.product_id:
        raise HTTPException(status_code=400, detail="No internal product linked to this request")

    recipient = (payload.recipient_name or req.requester_name).strip()
    tx = execute_stock_movement(
        db,
        product_id=req.product_id,
        storage_location_id=payload.storage_location_id,
        transaction_type="issued",
        quantity=payload.quantity,
        performed_by=current_user,
        recipient_name=recipient,
        reason=payload.reason or f"Dispatched for {req.request_code} to {recipient}: {req.reason}",
        reference_type="product_request",
        reference_id=req.id,
    )

    db.flush()
    _, _, new_avail, _, _ = _inspect_internal_stock(db, req.product_id, req.requested_product_name)
    total_issued = _issued_qty_for_request(db, req.id)
    remaining_needed = max(0, req.requested_quantity - total_issued)
    req.available_at_check = new_avail
    req.shortage_quantity = max(0, remaining_needed - new_avail)
    if remaining_needed == 0:
        req.status = "fulfilled_internally"
    else:
        req.status = "sourcing_required"

    if payload.notify_boss:
        note_suffix = f" Message: {payload.message_to_boss.strip()}" if payload.message_to_boss else ""
        create_in_app_notification(
            db,
            target_role="boss",
            category="goods_dispatched",
            title=f"Goods Sent to {recipient}: {req.requested_product_name}",
            message=f"{current_user.full_name} dispatched {payload.quantity} units of {req.requested_product_name} to {recipient} (Txn {tx.transaction_code}).{note_suffix}",
            entity_type="product_request",
            entity_id=req.id,
        )

    if payload.ask_boss_reorder and req.shortage_quantity > 0:
        create_in_app_notification(
            db,
            target_role="boss",
            category="shortage_reorder_question",
            title=f"Order {req.shortage_quantity} more {req.requested_product_name}?",
            message=f"{payload.quantity} sent from stock, {req.shortage_quantity} is shortage (Order {req.request_code}). Can I order {req.shortage_quantity} again?",
            entity_type="product_request",
            entity_id=req.id,
        )

    log_audit(
        db,
        actor=current_user,
        action="goods_dispatched",
        entity_type="product_request",
        entity_id=req.id,
        details={"recipient": recipient, "quantity": payload.quantity, "message_to_boss": payload.message_to_boss},
    )
    db.commit()
    return {
        "status": "issued",
        "transaction_code": tx.transaction_code,
        "recipient_name": recipient,
        "notified_boss": payload.notify_boss,
        "request_status": req.status,
        "remaining_shortage": req.shortage_quantity,
    }


@router.post("/{request_id}/assign-manager")
def assign_manager_to_request(
    request_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    boss: User = Depends(require_roles("boss")),
):
    req = db.query(ProductRequest).filter(ProductRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Product request not found")
    mgr_id = payload.get("assigned_manager_id")
    mgr = (
        db.query(User)
        .join(User.role)
        .filter(User.id == mgr_id, Role.name == "admin", User.is_active == True)
        .first()
    )
    if not mgr:
        raise HTTPException(status_code=400, detail="Selected Manager not found or inactive")

    req.assigned_manager_id = mgr.id
    create_in_app_notification(
        db,
        user_id=mgr.id,
        category="boss_goods_order",
        title=f"Assigned Order {req.request_code}: {req.requested_product_name}",
        message=f"Boss assigned {req.requested_quantity} x {req.requested_product_name} (from {req.requester_name}) to you.",
        entity_type="product_request",
        entity_id=req.id,
    )
    log_audit(db, actor=boss, action="request_manager_assigned", entity_type="product_request", entity_id=req.id, details={"manager_id": mgr.id})
    db.commit()
    return {"status": "assigned", "assigned_manager_id": mgr.id, "assigned_manager_name": mgr.full_name}


@router.post("/{request_id}/message")
async def send_request_message(
    request_id: int,
    payload: RequestMessagePayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "boss", "pending")),
):
    req = db.query(ProductRequest).filter(ProductRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Product request not found")
    _assert_request_access(req, current_user)

    sender_label = "Boss" if current_user.role and current_user.role.name == "boss" else "Manager"
    if payload.recipient_role == "admin":
        mgr_id = req.assigned_manager_id or req.requested_by_id
        target_user = db.query(User).filter(User.id == mgr_id).first()
        notif = create_in_app_notification(
            db,
            user_id=target_user.id if target_user else None,
            category="direct_message",
            title=f"Message from {sender_label} ({req.request_code})",
            message=f"[{req.requested_product_name}] {payload.message.strip()}",
            entity_type="product_request",
            entity_id=req.id,
        )
    else:
        target_user = db.query(User).join(User.role).filter(User.role.has(name="boss")).first()
        notif = create_in_app_notification(
            db,
            target_role="boss",
            category="direct_message",
            title=f"Message from {sender_label} ({req.request_code})",
            message=f"[{req.requested_product_name}] {payload.message.strip()}",
            entity_type="product_request",
            entity_id=req.id,
        )

    external_result = None
    if payload.channel == "email" and target_user and target_user.email:
        external_result = send_email_notification(
            to_email=target_user.email,
            subject=f"SmartStock Message ({req.request_code}): {req.requested_product_name}",
            body_text=f"From {current_user.full_name}:\n\n{payload.message.strip()}",
        )
    elif payload.channel == "whatsapp" and target_user and target_user.phone:
        external_result = await send_whatsapp_message(
            to_phone=target_user.phone,
            message_text=f"SmartStock ({req.request_code} - {req.requested_product_name}): {payload.message.strip()}",
        )

    log_audit(
        db,
        actor=current_user,
        action="request_message_sent",
        entity_type="product_request",
        entity_id=req.id,
        details={"to_role": payload.recipient_role, "channel": payload.channel, "message": payload.message},
    )
    db.commit()
    return {"status": "sent", "notification_id": notif.id, "external_delivery": external_result}


@router.post("/{request_id}/ask-boss-reorder")
def ask_boss_shortage_reorder(
    request_id: int,
    payload: AskBossReorderPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    req = db.query(ProductRequest).filter(ProductRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Product request not found")
    _assert_request_access(req, current_user)
    if req.status in ("fulfilled_internally", "cancelled"):
        raise HTTPException(status_code=400, detail="This order is already fulfilled or cancelled")

    _, _, total_avail, _, _ = _inspect_internal_stock(db, req.product_id, req.requested_product_name)
    already_issued = _issued_qty_for_request(db, req.id)
    remaining_needed = max(0, req.requested_quantity - already_issued)
    in_stock = payload.in_stock_qty if payload.in_stock_qty is not None else total_avail
    shortage = (
        payload.shortage_qty
        if payload.shortage_qty is not None
        else max(0, remaining_needed - total_avail)
    )
    if shortage <= 0:
        raise HTTPException(status_code=400, detail="No shortage on this order to reorder")

    extra = f" Note: {payload.note.strip()}" if payload.note else ""
    stock_summary = (
        f"{already_issued} already sent, {in_stock} in stock, {shortage} is shortage."
        if already_issued > 0
        else f"{in_stock} is in stock, {shortage} is shortage."
    )
    notif = create_in_app_notification(
        db,
        target_role="boss",
        category="shortage_reorder_question",
        title=f"Order {shortage} more {req.requested_product_name}?",
        message=(
            f"Order {req.request_code} needed {req.requested_quantity} — "
            f"{stock_summary} Can I order {shortage} to buy?{extra}"
        ),
        entity_type="product_request",
        entity_id=req.id,
    )
    log_audit(
        db,
        actor=current_user,
        action="shortage_reorder_asked",
        entity_type="product_request",
        entity_id=req.id,
        details={"in_stock": in_stock, "shortage": shortage},
    )
    db.commit()
    return {"status": "asked_boss", "notification_id": notif.id, "in_stock": in_stock, "shortage": shortage}


@router.post("/{request_id}/respond-shortage-reorder")
def respond_shortage_reorder(
    request_id: int,
    payload: RespondShortageReorderPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("boss")),
):
    req = db.query(ProductRequest).filter(ProductRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Product request not found")

    reorder_qty = payload.reorder_qty if payload.reorder_qty and payload.reorder_qty > 0 else max(1, req.shortage_quantity)

    # Clear pending question notification(s) for Boss
    q = db.query(Notification).filter(
        Notification.category == "shortage_reorder_question",
        Notification.entity_type == "product_request",
        Notification.entity_id == req.id,
        Notification.is_read == False,
    )
    if payload.notification_id:
        q = db.query(Notification).filter(
            (Notification.id == payload.notification_id)
            | (
                (Notification.category == "shortage_reorder_question")
                & (Notification.entity_type == "product_request")
                & (Notification.entity_id == req.id)
            )
        )
    q.update({"is_read": True}, synchronize_session=False)

    target_mgr_id = req.assigned_manager_id or req.requested_by_id
    if payload.approved:
        req.shortage_quantity = reorder_qty
        req.status = "sourcing_required"
        create_in_app_notification(
            db,
            user_id=target_mgr_id,
            category="shortage_reorder_approved",
            title=f"Yes, Order {reorder_qty} {req.requested_product_name}",
            message=(
                f"Boss confirmed for {req.request_code}: Yes, order the {reorder_qty} shortage units now."
            ),
            entity_type="product_request",
            entity_id=req.id,
        )
    else:
        issued_before = (
            db.query(StockTransaction)
            .filter(
                StockTransaction.reference_type == "product_request",
                StockTransaction.reference_id == req.id,
                StockTransaction.transaction_type == "issued",
            )
            .count()
            > 0
        )
        req.status = "fulfilled_internally" if issued_before else "cancelled"
        create_in_app_notification(
            db,
            user_id=target_mgr_id,
            category="direct_message",
            title=f"Skip Reorder ({req.request_code})",
            message=f"Boss decided not to order the {reorder_qty} shortage units for {req.requested_product_name}.",
            entity_type="product_request",
            entity_id=req.id,
        )

    log_audit(
        db,
        actor=current_user,
        action="shortage_reorder_responded",
        entity_type="product_request",
        entity_id=req.id,
        details={"approved": payload.approved, "reorder_qty": reorder_qty},
    )
    db.commit()
    return {"status": "approved" if payload.approved else "declined", "reorder_qty": reorder_qty, "request_status": req.status}


@router.get("/{request_id}/challan-pdf")
def download_request_challan_pdf(
    request_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    req = db.query(ProductRequest).options(joinedload(ProductRequest.product)).filter(ProductRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Product request not found")
    _assert_request_access(req, current_user)

    tx = (
        db.query(StockTransaction)
        .options(joinedload(StockTransaction.warehouse), joinedload(StockTransaction.storage_location), joinedload(StockTransaction.performed_by))
        .filter(StockTransaction.reference_type == "product_request", StockTransaction.reference_id == req.id)
        .order_by(StockTransaction.created_at.desc())
        .first()
    )
    rack_loc = (
        f"{tx.storage_location.zone} / {tx.storage_location.rack_number} / {tx.storage_location.bin_code}"
        if tx and tx.storage_location
        else "Main Warehouse"
    )
    pdf_bytes = generate_delivery_challan_pdf(
        challan_no=f"DC-{req.request_code.replace('REQ-', '')}",
        reference_code=req.request_code,
        dispatched_at=(tx.created_at if tx else req.created_at) or datetime.now(),
        recipient_name=(tx.recipient_name if tx else req.requester_name) or req.requester_name,
        product_name=req.requested_product_name,
        sku=req.product.sku if req.product else "CUSTOM",
        quantity=tx.quantity if tx else req.requested_quantity,
        warehouse_name=tx.warehouse.name if tx and tx.warehouse else "Main Warehouse",
        rack_location=rack_loc,
        dispatched_by=tx.performed_by.full_name if tx and tx.performed_by else "Manager",
        reason=req.reason,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="Challan-{req.request_code}.pdf"'},
    )
