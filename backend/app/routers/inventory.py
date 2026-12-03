from datetime import datetime, timezone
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
    Inventory,
    Product,
    PurchaseRequest,
    PurchaseRequestItem,
    StockTransaction,
    StorageLocation,
    User,
    Warehouse,
)
from ..schemas import CategoryCreate, ProductCreate, ProductGuidancePayload, ProductUpdate, StockMovementCreate
from ..services.audit import log_audit
from ..services.notifications import create_in_app_notification
from ..services.pdf_documents import generate_delivery_challan_pdf, generate_product_label_pdf

router = APIRouter(prefix="/api/inventory", tags=["Inventory & Products"])


def _serialize_product(p: Product) -> dict:
    locations = []
    total_avail = 0
    total_res = 0
    total_dmg = 0
    total_borrowed = 0

    for inv in p.inventory_records:
        total_avail += inv.available_qty
        total_res += inv.reserved_qty
        total_dmg += inv.damaged_qty
        total_borrowed += inv.borrowed_qty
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
                "borrowed_qty": inv.borrowed_qty,
            }
        )

    stock_status = "in_stock"
    if total_avail == 0:
        stock_status = "out_of_stock"
    elif total_avail <= p.min_stock_level:
        stock_status = "low_stock"

    return {
        "id": p.id,
        "sku": p.sku,
        "name": p.name,
        "brand": p.brand,
        "category_id": p.category_id,
        "category_name": p.category.name if p.category else "",
        "image_url": p.image_url,
        "description": p.description,
        "specifications": p.specifications or {},
        "unit_of_measure": p.unit_of_measure,
        "pack_size": p.pack_size,
        "standard_cost": float(p.standard_cost),
        "selling_price": float(p.selling_price),
        "product_purpose": p.product_purpose,
        "guidance_status": p.guidance_status,
        "boss_guidance": p.boss_guidance,
        "gst_rate": float(p.gst_rate),
        "min_stock_level": p.min_stock_level,
        "reorder_quantity": p.reorder_quantity,
        "is_active": p.is_active,
        "total_available": total_avail,
        "total_reserved": total_res,
        "total_damaged": total_dmg,
        "total_borrowed": total_borrowed,
        "stock_status": stock_status,
        "locations": locations,
    }


@router.get("/categories")
def list_categories(db: Session = Depends(get_db), _user: User = Depends(get_current_user)):
    return db.query(Category).order_by(Category.name.asc()).all()


def _derive_cat_code(name: str, explicit_code: Optional[str]) -> str:
    if explicit_code and explicit_code.strip():
        return explicit_code.strip().upper()[:30]
    cleaned = "".join(ch for ch in name.upper() if ch.isalnum())
    return (cleaned[:10] or "CAT").ljust(3, "X")


@router.post("/categories")
def create_category(
    payload: CategoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "boss")),
):
    code = _derive_cat_code(payload.name, payload.code)
    if db.query(Category).filter((Category.name == payload.name.strip()) | (Category.code == code)).first():
        raise HTTPException(status_code=400, detail="Category name or code already exists")
    cat = Category(name=payload.name.strip(), code=code, description=payload.description)
    db.add(cat)
    db.flush()
    log_audit(db, actor=current_user, action="category_created", entity_type="category", entity_id=cat.id)
    db.commit()
    db.refresh(cat)
    return cat


@router.patch("/categories/{cat_id}")
def update_category(
    cat_id: int,
    payload: CategoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "boss")),
):
    cat = db.query(Category).filter(Category.id == cat_id).first()
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")
    code = _derive_cat_code(payload.name, payload.code) if payload.code is not None else cat.code
    dup = (
        db.query(Category)
        .filter(Category.id != cat_id, (Category.name == payload.name.strip()) | (Category.code == code))
        .first()
    )
    if dup:
        raise HTTPException(status_code=400, detail="Another category already uses that name or code")
    cat.name = payload.name.strip()
    cat.code = code
    cat.description = payload.description
    log_audit(db, actor=current_user, action="category_updated", entity_type="category", entity_id=cat.id)
    db.commit()
    db.refresh(cat)
    return cat


@router.delete("/categories/{cat_id}")
def delete_category(
    cat_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "boss")),
):
    cat = db.query(Category).filter(Category.id == cat_id).first()
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")
    in_use = db.query(Product).filter(Product.category_id == cat_id, Product.is_active == True).count()
    if in_use > 0:
        raise HTTPException(status_code=400, detail=f"Cannot delete category: {in_use} active product(s) belong to it")
    db.delete(cat)
    log_audit(db, actor=current_user, action="category_deleted", entity_type="category", entity_id=cat_id)
    db.commit()
    return {"status": "deleted", "category_id": cat_id}


@router.get("/products")
def list_products(
    q: Optional[str] = Query(default=None),
    category_id: Optional[int] = Query(default=None),
    stock_status: Optional[str] = Query(default=None),
    include_inactive: bool = Query(default=False),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    query = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.inventory_records).joinedload(Inventory.warehouse),
        joinedload(Product.inventory_records).joinedload(Inventory.storage_location),
    )
    if not include_inactive:
        query = query.filter(Product.is_active == True)
    if category_id:
        query = query.filter(Product.category_id == category_id)
    if q and q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            Product.name.ilike(term) | Product.sku.ilike(term) | Product.brand.ilike(term) | Product.description.ilike(term)
        )

    items = [_serialize_product(p) for p in query.order_by(Product.name.asc()).all()]
    if stock_status:
        items = [i for i in items if i["stock_status"] == stock_status]
    return items


@router.post("/products")
def create_product(
    payload: ProductCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    if db.query(Product).filter(Product.sku == payload.sku.strip().upper()).first():
        raise HTTPException(status_code=400, detail="SKU already exists")
    prod = Product(
        sku=payload.sku.strip().upper(),
        name=payload.name.strip(),
        brand=payload.brand,
        category_id=payload.category_id,
        image_url=payload.image_url,
        description=payload.description,
        specifications=payload.specifications,
        unit_of_measure=payload.unit_of_measure,
        pack_size=payload.pack_size,
        standard_cost=payload.standard_cost,
        selling_price=payload.selling_price,
        product_purpose=payload.product_purpose,
        guidance_status="pending_guidance",
        gst_rate=payload.gst_rate,
        min_stock_level=payload.min_stock_level,
        reorder_quantity=payload.reorder_quantity,
    )
    db.add(prod)
    db.flush()

    if payload.initial_stock_qty > 0:
        loc_id = payload.storage_location_id
        if not loc_id:
            first_loc = db.query(StorageLocation).first()
            loc_id = first_loc.id if first_loc else None
        if loc_id:
            execute_stock_movement(
                db,
                product_id=prod.id,
                storage_location_id=loc_id,
                transaction_type="received",
                quantity=payload.initial_stock_qty,
                performed_by=current_user,
                reason="Initial stock added on product creation",
                reference_type="manual",
            )

    create_in_app_notification(
        db,
        target_role="boss",
        category="product_guidance",
        title=f"New Product Added for Guidance: {prod.name}",
        message=f"Manager added {prod.name} (Cost ₹{prod.standard_cost}, Selling ₹{prod.selling_price}). Please review and share guidance.",
        entity_type="product",
        entity_id=prod.id,
    )
    log_audit(db, actor=current_user, action="product_created", entity_type="product", entity_id=prod.id, details={"sku": prod.sku})
    db.commit()

    created = (
        db.query(Product)
        .options(
            joinedload(Product.category),
            joinedload(Product.inventory_records).joinedload(Inventory.warehouse),
            joinedload(Product.inventory_records).joinedload(Inventory.storage_location),
        )
        .filter(Product.id == prod.id)
        .first()
    )
    return _serialize_product(created)


@router.patch("/products/{product_id}")
def update_product(
    product_id: int,
    payload: ProductUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    prod = db.query(Product).filter(Product.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(prod, field, val)
    log_audit(db, actor=current_user, action="product_updated", entity_type="product", entity_id=prod.id)
    db.commit()
    refreshed = (
        db.query(Product)
        .options(
            joinedload(Product.category),
            joinedload(Product.inventory_records).joinedload(Inventory.warehouse),
            joinedload(Product.inventory_records).joinedload(Inventory.storage_location),
        )
        .filter(Product.id == prod.id)
        .first()
    )
    return _serialize_product(refreshed)


@router.post("/products/{product_id}/guidance")
def set_product_boss_guidance(
    product_id: int,
    payload: ProductGuidancePayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("boss")),
):
    """Boss reviews a product added by Manager and provides selling/pricing guidance."""
    prod = db.query(Product).filter(Product.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")

    prod.guidance_status = payload.guidance_status
    prod.boss_guidance = payload.boss_guidance
    if payload.suggested_selling_price is not None:
        prod.selling_price = payload.suggested_selling_price

    create_in_app_notification(
        db,
        target_role="admin",
        category="product_guidance",
        title=f"Boss Guidance on {prod.name}",
        message=f"Status: {payload.guidance_status.replace('_', ' ')} — {payload.boss_guidance}",
        entity_type="product",
        entity_id=prod.id,
    )
    log_audit(
        db,
        actor=current_user,
        action="product_boss_guidance",
        entity_type="product",
        entity_id=prod.id,
        details={"guidance_status": payload.guidance_status, "guidance": payload.boss_guidance},
    )
    db.commit()
    refreshed = (
        db.query(Product)
        .options(
            joinedload(Product.category),
            joinedload(Product.inventory_records).joinedload(Inventory.warehouse),
            joinedload(Product.inventory_records).joinedload(Inventory.storage_location),
        )
        .filter(Product.id == prod.id)
        .first()
    )
    return _serialize_product(refreshed)


@router.delete("/products/{product_id}")
def deactivate_product(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    prod = db.query(Product).filter(Product.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    prod.is_active = False
    log_audit(db, actor=current_user, action="product_deactivated", entity_type="product", entity_id=prod.id)
    db.commit()
    return {"status": "deactivated", "product_id": product_id}


def execute_stock_movement(
    db: Session,
    *,
    product_id: int,
    storage_location_id: int,
    transaction_type: str,
    quantity: int,
    performed_by: User,
    reason: str,
    recipient_name: Optional[str] = None,
    counterparty_name: Optional[str] = None,
    reference_type: str = "manual",
    reference_id: Optional[int] = None,
    reference_code: Optional[str] = None,
) -> StockTransaction:
    if reference_code and reference_code.strip():
        clean_ref = reference_code.strip()
        dup = (
            db.query(StockTransaction)
            .filter(
                StockTransaction.product_id == product_id,
                StockTransaction.transaction_type == transaction_type,
                StockTransaction.reference_code == clean_ref,
            )
            .first()
        )
        if dup:
            raise HTTPException(
                status_code=400,
                detail=f"Duplicate transaction blocked: Reference '{clean_ref}' already recorded for this product ({dup.transaction_code}).",
            )
    else:
        clean_ref = None
    product = db.query(Product).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    location = db.query(StorageLocation).filter(StorageLocation.id == storage_location_id).first()
    if not location:
        raise HTTPException(status_code=404, detail="Storage location not found")

    inv = (
        db.query(Inventory)
        .filter(Inventory.product_id == product_id, Inventory.storage_location_id == storage_location_id)
        .with_for_update()
        .first()
    )
    if not inv:
        inv = Inventory(
            product_id=product_id,
            warehouse_id=location.warehouse_id,
            storage_location_id=storage_location_id,
            available_qty=0,
            reserved_qty=0,
            damaged_qty=0,
            borrowed_qty=0,
        )
        db.add(inv)
        db.flush()

    if transaction_type == "received":
        inv.available_qty += quantity
    elif transaction_type == "issued":
        if inv.available_qty < quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient available stock at selected location ({inv.available_qty} available, {quantity} requested).",
            )
        inv.available_qty -= quantity
    elif transaction_type == "borrowed":
        if inv.available_qty < quantity:
            raise HTTPException(status_code=400, detail="Insufficient available stock to lend/borrow.")
        inv.available_qty -= quantity
        inv.borrowed_qty += quantity
    elif transaction_type == "returned":
        inv.available_qty += quantity
        inv.borrowed_qty = max(0, inv.borrowed_qty - quantity)
    elif transaction_type in ("damaged", "expired"):
        if inv.available_qty < quantity:
            raise HTTPException(status_code=400, detail="Damaged/expired quantity exceeds available stock at location.")
        inv.available_qty -= quantity
        inv.damaged_qty += quantity
    elif transaction_type == "adjustment":
        inv.available_qty = quantity

    inv.last_counted_at = datetime.now(timezone.utc)

    txn_code = f"TXN-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    tx = StockTransaction(
        transaction_code=txn_code,
        product_id=product_id,
        warehouse_id=location.warehouse_id,
        storage_location_id=storage_location_id,
        transaction_type=transaction_type,
        quantity=quantity,
        balance_after=inv.available_qty,
        reference_type=reference_type,
        reference_id=reference_id,
        reference_code=clean_ref,
        performed_by_id=performed_by.id,
        recipient_name=recipient_name,
        counterparty_name=counterparty_name or recipient_name,
        reason=reason,
    )
    db.add(tx)
    db.flush()

    # Check total stock across all warehouses for low/out-of-stock notifications
    total_avail = sum(
        r.available_qty for r in db.query(Inventory).filter(Inventory.product_id == product_id).all()
    )
    if total_avail == 0:
        create_in_app_notification(
            db,
            target_role="admin",
            category="out_of_stock",
            title=f"Out of Stock: {product.name}",
            message=f"{product.sku} is now out of stock (0 units) across all storage locations.",
            entity_type="product",
            entity_id=product.id,
        )
    elif total_avail <= product.min_stock_level:
        create_in_app_notification(
            db,
            target_role="admin",
            category="low_stock",
            title=f"Low Stock Alert: {product.name}",
            message=f"{product.sku} dropped to {total_avail} {product.unit_of_measure} (min threshold: {product.min_stock_level}).",
            entity_type="product",
            entity_id=product.id,
        )

    # Automated Reorder Rule: if stock dropped at/below min level on deduction, auto-draft a PR if none open
    if transaction_type in ("issued", "borrowed", "damaged", "expired") and total_avail <= product.min_stock_level:
        has_open_pr = (
            db.query(PurchaseRequest)
            .join(PurchaseRequest.items)
            .filter(
                PurchaseRequestItem.product_id == product.id,
                PurchaseRequest.status.in_(["draft", "pending_approval", "info_requested", "approved"]),
            )
            .first()
        )
        if not has_open_pr and product.reorder_quantity > 0:
            qty = product.reorder_quantity
            unit_c = Decimal(str(product.standard_cost or Decimal("0.00")))
            gst_r = Decimal(str(product.gst_rate or Decimal("18.00")))
            subtotal = unit_c * Decimal(str(qty))
            est_total = (subtotal + subtotal * gst_r / Decimal("100")).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            auto_pr_code = f"PR-AUTO-{uuid.uuid4().hex[:5].upper()}"
            auto_pr = PurchaseRequest(
                pr_code=auto_pr_code,
                requested_by_id=performed_by.id,
                title=f"Auto-Reorder: {product.name} ({qty} {product.unit_of_measure})",
                reason=f"Automated Reorder Rule triggered: stock ({total_avail}) <= min level ({product.min_stock_level}).",
                internal_stock_snapshot={"available": total_avail, "min_stock_level": product.min_stock_level},
                recommended_source_name="Pending Price Comparison",
                total_estimated_cost=est_total,
                regular_vendor_cost=est_total,
                expected_savings=Decimal("0.00"),
                savings_percentage=Decimal("0.00"),
                status="draft",
            )
            db.add(auto_pr)
            db.flush()
            db.add(
                PurchaseRequestItem(
                    purchase_request_id=auto_pr.id,
                    product_id=product.id,
                    product_name=product.name,
                    specifications=product.description,
                    quantity=qty,
                    unit_price=unit_c,
                    gst_rate=gst_r,
                    shipping_charges=Decimal("0.00"),
                    total_cost=est_total,
                )
            )
            db.add(
                ApprovalHistory(
                    purchase_request_id=auto_pr.id,
                    actor_id=performed_by.id,
                    action="saved_draft",
                    comments=f"Auto-generated draft reorder for {qty} units (stock dropped to {total_avail}).",
                )
            )
            create_in_app_notification(
                db,
                target_role="admin",
                category="auto_reorder",
                title=f"Auto-Reorder Draft Ready: {auto_pr_code}",
                message=f"Stock for {product.name} fell to {total_avail}. Draft PR {auto_pr_code} ({qty} units) created for your review.",
                entity_type="purchase_request",
                entity_id=auto_pr.id,
            )

    log_audit(
        db,
        actor=performed_by,
        action=f"stock_{transaction_type}",
        entity_type="stock_transaction",
        entity_id=tx.id,
        details={"product_id": product_id, "quantity": quantity, "location_id": storage_location_id},
    )
    return tx


@router.post("/movements")
def record_stock_movement(
    payload: StockMovementCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    tx = execute_stock_movement(
        db,
        product_id=payload.product_id,
        storage_location_id=payload.storage_location_id,
        transaction_type=payload.transaction_type,
        quantity=payload.quantity,
        performed_by=current_user,
        reason=payload.reason,
        recipient_name=payload.recipient_name,
        counterparty_name=payload.counterparty_name or payload.recipient_name,
        reference_type=payload.reference_type or "manual",
        reference_id=payload.reference_id,
        reference_code=payload.reference_code,
    )
    db.commit()
    return {"status": "recorded", "transaction_code": tx.transaction_code, "balance_after": tx.balance_after}


@router.get("/transactions")
def list_stock_transactions(
    product_id: Optional[int] = Query(default=None),
    transaction_type: Optional[str] = Query(default=None),
    limit: int = Query(default=100, le=500),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    query = db.query(StockTransaction).options(
        joinedload(StockTransaction.product),
        joinedload(StockTransaction.warehouse),
        joinedload(StockTransaction.storage_location),
        joinedload(StockTransaction.performed_by),
    )
    if product_id:
        query = query.filter(StockTransaction.product_id == product_id)
    if transaction_type:
        if transaction_type == "inward":
            query = query.filter(StockTransaction.transaction_type.in_(["received", "returned"]))
        elif transaction_type == "outward":
            query = query.filter(StockTransaction.transaction_type.in_(["issued", "borrowed", "damaged", "expired"]))
        else:
            query = query.filter(StockTransaction.transaction_type == transaction_type)
    txs = query.order_by(StockTransaction.created_at.desc()).limit(limit).all()
    return [
        {
            "id": t.id,
            "transaction_code": t.transaction_code,
            "product_id": t.product_id,
            "product_name": t.product.name if t.product else "",
            "sku": t.product.sku if t.product else "",
            "warehouse_name": t.warehouse.name if t.warehouse else "",
            "location": (
                f"{t.storage_location.zone} / {t.storage_location.rack_number} / {t.storage_location.bin_code}"
                if t.storage_location
                else ""
            ),
            "transaction_type": t.transaction_type,
            "quantity": t.quantity,
            "balance_after": t.balance_after,
            "performed_by": t.performed_by.full_name if t.performed_by else "",
            "recipient_name": t.recipient_name,
            "counterparty_name": t.counterparty_name or t.recipient_name,
            "reference_code": t.reference_code,
            "reason": t.reason,
            "created_at": t.created_at,
        }
        for t in txs
    ]


@router.get("/products/{product_id}/label-pdf")
def download_product_label_pdf(
    product_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    prod = (
        db.query(Product)
        .options(joinedload(Product.inventory_records).joinedload(Inventory.storage_location))
        .filter(Product.id == product_id)
        .first()
    )
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    rack_hint = "Unassigned"
    if prod.inventory_records and prod.inventory_records[0].storage_location:
        loc = prod.inventory_records[0].storage_location
        rack_hint = f"{loc.zone} / {loc.rack_number} / {loc.bin_code}"
    pdf_bytes = generate_product_label_pdf(
        sku=prod.sku,
        product_name=prod.name,
        selling_price=float(prod.selling_price or prod.standard_cost),
        rack_hint=rack_hint,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{prod.sku}_label.pdf"'},
    )


@router.get("/transactions/{tx_id}/challan-pdf")
def download_transaction_challan_pdf(
    tx_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    tx = (
        db.query(StockTransaction)
        .options(
            joinedload(StockTransaction.product),
            joinedload(StockTransaction.warehouse),
            joinedload(StockTransaction.storage_location),
            joinedload(StockTransaction.performed_by),
        )
        .filter(StockTransaction.id == tx_id)
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    rack_loc = (
        f"{tx.storage_location.zone} / {tx.storage_location.rack_number} / {tx.storage_location.bin_code}"
        if tx.storage_location
        else "Main"
    )
    pdf_bytes = generate_delivery_challan_pdf(
        challan_no=f"DC-{tx.id:05d}",
        reference_code=tx.transaction_code,
        dispatched_at=tx.created_at or datetime.now(),
        recipient_name=tx.recipient_name or "Internal Allocation",
        product_name=tx.product.name if tx.product else "Item",
        sku=tx.product.sku if tx.product else "SKU",
        quantity=tx.quantity,
        warehouse_name=tx.warehouse.name if tx.warehouse else "Warehouse",
        rack_location=rack_loc,
        dispatched_by=tx.performed_by.full_name if tx.performed_by else "Manager",
        reason=tx.reason,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="DC-{tx.transaction_code}.pdf"'},
    )
