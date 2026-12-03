from datetime import datetime
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Payment, PurchaseOrder, User, Vendor, VendorProduct, VendorQuotation
from ..schemas import RFQDispatchPayload, VendorCreate, VendorQuotationCreate, VendorUpdate
from ..services.audit import log_audit
from ..services.notifications import (
    create_in_app_notification,
    send_email_notification,
    send_whatsapp_message,
)

router = APIRouter(prefix="/api/vendors", tags=["Vendors & Quotations"])


@router.get("")
def list_vendors(
    q: Optional[str] = Query(default=None),
    regular_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    query = db.query(Vendor).filter(Vendor.is_active == True)
    if regular_only:
        query = query.filter(Vendor.is_regular_vendor == True)
    if q and q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            Vendor.company_name.ilike(term) | Vendor.contact_person.ilike(term) | Vendor.city.ilike(term)
        )
    vendors = query.order_by(Vendor.is_regular_vendor.desc(), Vendor.rating.desc()).all()
    return [
        {
            "id": v.id,
            "vendor_code": v.vendor_code,
            "company_name": v.company_name,
            "contact_person": v.contact_person,
            "email": v.email,
            "phone": v.phone,
            "whatsapp_number": v.whatsapp_number,
            "address": v.address,
            "city": v.city,
            "gst_number": v.gst_number,
            "vendor_categories": v.vendor_categories or [],
            "is_regular_vendor": v.is_regular_vendor,
            "rating": float(v.rating),
            "avg_delivery_days": v.avg_delivery_days,
            "on_time_delivery_pct": float(v.on_time_delivery_pct),
            "payment_terms": v.payment_terms,
            "notes": v.notes,
            "is_active": v.is_active,
        }
        for v in vendors
    ]


@router.get("/{vendor_id}/history")
def get_vendor_history(
    vendor_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    vendor = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    quotations = (
        db.query(VendorQuotation)
        .filter(VendorQuotation.vendor_id == vendor_id)
        .order_by(VendorQuotation.created_at.desc())
        .all()
    )
    purchase_orders = (
        db.query(PurchaseOrder)
        .filter(PurchaseOrder.vendor_id == vendor_id)
        .order_by(PurchaseOrder.created_at.desc())
        .all()
    )
    payments = (
        db.query(Payment)
        .filter(Payment.vendor_id == vendor_id)
        .order_by(Payment.paid_at.desc())
        .all()
    )
    supplied = (
        db.query(VendorProduct)
        .options(joinedload(VendorProduct.product))
        .filter(VendorProduct.vendor_id == vendor_id)
        .all()
    )

    return {
        "vendor": {
            "id": vendor.id,
            "vendor_code": vendor.vendor_code,
            "company_name": vendor.company_name,
            "contact_person": vendor.contact_person,
            "email": vendor.email,
            "phone": vendor.phone,
            "gst_number": vendor.gst_number,
            "rating": float(vendor.rating),
            "on_time_delivery_pct": float(vendor.on_time_delivery_pct),
        },
        "products_supplied": [
            {
                "product_id": vp.product_id,
                "product_name": vp.product.name if vp.product else "",
                "sku": vp.product.sku if vp.product else "",
                "vendor_sku": vp.vendor_sku,
                "last_purchase_price": float(vp.last_purchase_price) if vp.last_purchase_price else None,
                "lead_time_days": vp.lead_time_days,
                "is_preferred": vp.is_preferred,
            }
            for vp in supplied
        ],
        "quotations": [
            {
                "id": q.id,
                "quotation_code": q.quotation_code,
                "product_name": q.product_name,
                "quoted_unit_price": float(q.quoted_unit_price),
                "gst_rate": float(q.gst_rate),
                "shipping_charges": float(q.shipping_charges),
                "delivery_days": q.delivery_days,
                "status": q.status,
                "created_at": q.created_at,
            }
            for q in quotations
        ],
        "purchase_orders": [
            {
                "id": po.id,
                "po_code": po.po_code,
                "product_name": po.product_name,
                "ordered_quantity": po.ordered_quantity,
                "total_amount": float(po.total_amount),
                "status": po.status,
                "payment_status": po.payment_status,
                "created_at": po.created_at,
            }
            for po in purchase_orders
        ],
        "payments": [
            {
                "id": p.id,
                "payment_code": p.payment_code,
                "amount": float(p.amount),
                "payment_method": p.payment_method,
                "transaction_reference": p.transaction_reference,
                "paid_at": p.paid_at,
            }
            for p in payments
        ],
    }


@router.post("")
def create_vendor(
    payload: VendorCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    if db.query(Vendor).filter(Vendor.vendor_code == payload.vendor_code.strip().upper()).first():
        raise HTTPException(status_code=400, detail="Vendor code already exists")
    v = Vendor(
        vendor_code=payload.vendor_code.strip().upper(),
        company_name=payload.company_name.strip(),
        contact_person=payload.contact_person.strip(),
        email=payload.email,
        phone=payload.phone,
        whatsapp_number=payload.whatsapp_number,
        address=payload.address,
        city=payload.city,
        gst_number=payload.gst_number,
        vendor_categories=payload.vendor_categories,
        is_regular_vendor=payload.is_regular_vendor,
        rating=payload.rating,
        avg_delivery_days=payload.avg_delivery_days,
        on_time_delivery_pct=payload.on_time_delivery_pct,
        payment_terms=payload.payment_terms,
        notes=payload.notes,
    )
    db.add(v)
    db.flush()
    log_audit(db, actor=current_user, action="vendor_created", entity_type="vendor", entity_id=v.id)
    db.commit()
    db.refresh(v)
    return v


@router.patch("/{vendor_id}")
def update_vendor(
    vendor_id: int,
    payload: VendorUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    v = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Vendor not found")
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(v, field, val)
    log_audit(db, actor=current_user, action="vendor_updated", entity_type="vendor", entity_id=v.id)
    db.commit()
    db.refresh(v)
    return v


@router.get("/quotations/all")
def list_quotations(
    product_id: Optional[int] = Query(default=None),
    product_request_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    query = db.query(VendorQuotation).options(joinedload(VendorQuotation.vendor))
    if product_id:
        query = query.filter(VendorQuotation.product_id == product_id)
    if product_request_id:
        query = query.filter(VendorQuotation.product_request_id == product_request_id)
    quotes = query.order_by(VendorQuotation.created_at.desc()).all()
    return [
        {
            "id": q.id,
            "quotation_code": q.quotation_code,
            "vendor_id": q.vendor_id,
            "vendor_name": q.vendor.company_name if q.vendor else "",
            "is_regular_vendor": q.vendor.is_regular_vendor if q.vendor else False,
            "vendor_phone": q.vendor.phone if q.vendor else "",
            "vendor_email": q.vendor.email if q.vendor else "",
            "product_id": q.product_id,
            "product_request_id": q.product_request_id,
            "product_name": q.product_name,
            "brand": q.brand,
            "specifications": q.specifications,
            "pack_size": q.pack_size,
            "quoted_unit_price": float(q.quoted_unit_price),
            "previous_purchase_price": float(q.previous_purchase_price) if q.previous_purchase_price else None,
            "gst_rate": float(q.gst_rate),
            "shipping_charges": float(q.shipping_charges),
            "delivery_days": q.delivery_days,
            "availability_status": q.availability_status,
            "valid_until": q.valid_until,
            "notes": q.notes,
            "status": q.status,
            "created_at": q.created_at,
        }
        for q in quotes
    ]


@router.post("/quotations")
def create_quotation(
    payload: VendorQuotationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    vendor = db.query(Vendor).filter(Vendor.id == payload.vendor_id).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    prev_price = payload.previous_purchase_price
    if prev_price is None and payload.product_id:
        vp = (
            db.query(VendorProduct)
            .filter(VendorProduct.vendor_id == payload.vendor_id, VendorProduct.product_id == payload.product_id)
            .first()
        )
        if vp and vp.last_purchase_price is not None:
            prev_price = vp.last_purchase_price

    q_code = f"QT-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    quote = VendorQuotation(
        quotation_code=q_code,
        vendor_id=payload.vendor_id,
        product_id=payload.product_id,
        product_request_id=payload.product_request_id,
        product_name=payload.product_name,
        brand=payload.brand,
        specifications=payload.specifications,
        pack_size=payload.pack_size,
        quoted_unit_price=payload.quoted_unit_price,
        previous_purchase_price=prev_price,
        gst_rate=payload.gst_rate,
        shipping_charges=payload.shipping_charges,
        delivery_days=payload.delivery_days,
        availability_status=payload.availability_status,
        valid_until=payload.valid_until,
        notes=payload.notes,
        created_by_id=current_user.id,
    )
    db.add(quote)
    db.flush()

    create_in_app_notification(
        db,
        target_role="admin",
        category="quotation",
        title=f"New Vendor Quotation: {vendor.company_name}",
        message=f"{q_code} for {payload.product_name} at ₹{payload.quoted_unit_price}/unit (+{payload.gst_rate}% GST).",
        entity_type="vendor_quotation",
        entity_id=quote.id,
    )
    log_audit(db, actor=current_user, action="quotation_recorded", entity_type="vendor_quotation", entity_id=quote.id)
    db.commit()
    db.refresh(quote)
    return quote


@router.post("/rfq")
async def send_rfq_to_vendors(
    payload: RFQDispatchPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    vendors = db.query(Vendor).filter(Vendor.id.in_(payload.vendor_ids)).all()
    if not vendors:
        raise HTTPException(status_code=404, detail="No matching vendors found")

    dispatch_results = []
    for v in vendors:
        msg = (
            f"Request for Quotation (RFQ) from SmartStock ERP\n"
            f"Product: {payload.product_name}\n"
            f"Required Quantity: {payload.quantity}\n"
            f"Specifications: {payload.specifications or 'Standard specification'}\n"
            f"Please share unit price, GST %, shipping charges, and delivery lead time.\n"
            f"Requested by: {current_user.full_name} ({current_user.email})"
        )
        if payload.channel in ("email", "both") and v.email:
            dispatch_results.append(
                {
                    "vendor": v.company_name,
                    "result": send_email_notification(
                        to_email=v.email,
                        subject=f"RFQ: {payload.product_name} (Qty: {payload.quantity})",
                        body_text=msg,
                    ),
                }
            )
        if payload.channel in ("whatsapp", "both") and (v.whatsapp_number or v.phone):
            dispatch_results.append(
                {
                    "vendor": v.company_name,
                    "result": await send_whatsapp_message(
                        to_phone=v.whatsapp_number or v.phone,
                        message_text=msg,
                    ),
                }
            )

    log_audit(
        db,
        actor=current_user,
        action="rfq_dispatched",
        entity_type="vendor_rfq",
        details={"vendor_ids": payload.vendor_ids, "product_name": payload.product_name},
    )
    db.commit()
    return {"status": "processed", "dispatches": dispatch_results}
