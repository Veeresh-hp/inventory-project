from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
import uuid

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session, joinedload

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Product, SalesOrder, User
from ..schemas import SalesOrderCreate
from ..services.audit import log_audit
from ..services.pdf_documents import generate_gst_invoice_pdf
from .inventory import execute_stock_movement

router = APIRouter(prefix="/api/sales", tags=["Sales Orders & GST Invoices"])


@router.get("")
def list_sales_orders(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    role_name = current_user.role.name if current_user.role else ""
    query = db.query(SalesOrder).options(joinedload(SalesOrder.product), joinedload(SalesOrder.created_by))
    if role_name == "admin":
        query = query.filter(SalesOrder.created_by_id == current_user.id)
    elif role_name != "boss":
        return []
    orders = query.order_by(SalesOrder.created_at.desc()).all()
    return [
        {
            "id": s.id,
            "invoice_number": s.invoice_number,
            "customer_name": s.customer_name,
            "customer_phone": s.customer_phone,
            "customer_gst": s.customer_gst,
            "product_id": s.product_id,
            "sku": s.product.sku if s.product else "",
            "product_name": s.product_name,
            "quantity": s.quantity,
            "unit_price": float(s.unit_price),
            "subtotal": round(float(s.unit_price) * s.quantity, 2),
            "gst_rate": float(s.gst_rate),
            "gst_amount": float(s.gst_amount),
            "total_amount": float(s.total_amount),
            "payment_status": s.payment_status,
            "created_by": s.created_by.full_name if s.created_by else "",
            "created_at": s.created_at,
        }
        for s in orders
    ]


@router.post("")
def create_sales_order(
    payload: SalesOrderCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    product = db.query(Product).filter(Product.id == payload.product_id, Product.is_active == True).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    inv_num = f"INV-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    subtotal = Decimal(str(payload.unit_price)) * Decimal(str(payload.quantity))
    gst_amt = (subtotal * Decimal(str(payload.gst_rate)) / Decimal("100")).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    total_amt = (subtotal + gst_amt).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    execute_stock_movement(
        db,
        product_id=product.id,
        storage_location_id=payload.storage_location_id,
        transaction_type="issued",
        quantity=payload.quantity,
        performed_by=current_user,
        recipient_name=payload.customer_name,
        reason=f"Sold via GST Invoice {inv_num}",
        reference_type="sales_order",
    )

    sale = SalesOrder(
        invoice_number=inv_num,
        customer_name=payload.customer_name.strip(),
        customer_phone=payload.customer_phone,
        customer_gst=payload.customer_gst,
        product_id=product.id,
        product_name=product.name,
        storage_location_id=payload.storage_location_id,
        quantity=payload.quantity,
        unit_price=payload.unit_price,
        gst_rate=payload.gst_rate,
        gst_amount=gst_amt,
        total_amount=total_amt,
        payment_status=payload.payment_status,
        created_by_id=current_user.id,
    )
    db.add(sale)
    db.flush()
    log_audit(
        db,
        actor=current_user,
        action="sales_invoice_created",
        entity_type="sales_order",
        entity_id=sale.id,
        details={"invoice_number": inv_num, "total_amount": float(total_amt)},
    )
    db.commit()
    db.refresh(sale)
    return {
        "id": sale.id,
        "invoice_number": sale.invoice_number,
        "total_amount": float(sale.total_amount),
    }


@router.get("/{sale_id}/invoice-pdf")
def download_gst_invoice_pdf(
    sale_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sale = db.query(SalesOrder).options(joinedload(SalesOrder.product)).filter(SalesOrder.id == sale_id).first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sales invoice not found")
    if current_user.role and current_user.role.name == "admin" and sale.created_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="This sales invoice belongs to another manager")

    pdf_bytes = generate_gst_invoice_pdf(
        invoice_number=sale.invoice_number,
        created_at=sale.created_at or datetime.now(),
        customer_name=sale.customer_name,
        customer_phone=sale.customer_phone,
        customer_gst=sale.customer_gst,
        sku=sale.product.sku if sale.product else "SKU",
        product_name=sale.product_name,
        quantity=sale.quantity,
        unit_price=float(sale.unit_price),
        gst_rate=float(sale.gst_rate),
        gst_amount=float(sale.gst_amount),
        total_amount=float(sale.total_amount),
        payment_status=sale.payment_status,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{sale.invoice_number}.pdf"'},
    )
