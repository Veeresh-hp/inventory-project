from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Customer, User
from ..schemas import CustomerCreate, CustomerUpdate
from ..services.audit import log_audit

router = APIRouter(prefix="/api/customers", tags=["Customers"])


@router.get("")
def list_customers(
    q: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    query = db.query(Customer).filter(Customer.is_active == True)
    if q and q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            Customer.name.ilike(term) | Customer.phone.ilike(term) | Customer.email.ilike(term)
        )
    customers = query.order_by(Customer.name.asc()).all()
    return [
        {
            "id": c.id,
            "name": c.name,
            "phone": c.phone,
            "email": c.email,
            "address": c.address,
            "gst_number": c.gst_number,
            "notes": c.notes,
            "created_at": c.created_at,
        }
        for c in customers
    ]


@router.post("")
def create_customer(
    payload: CustomerCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "boss")),
):
    cust = Customer(
        name=payload.name.strip(),
        phone=payload.phone,
        email=payload.email,
        address=payload.address,
        gst_number=payload.gst_number,
        notes=payload.notes,
    )
    db.add(cust)
    db.flush()
    log_audit(db, actor=current_user, action="customer_created", entity_type="customer", entity_id=cust.id)
    db.commit()
    db.refresh(cust)
    return cust


@router.patch("/{customer_id}")
def update_customer(
    customer_id: int,
    payload: CustomerUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "boss")),
):
    cust = db.query(Customer).filter(Customer.id == customer_id, Customer.is_active == True).first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(cust, field, val.strip() if isinstance(val, str) else val)
    log_audit(db, actor=current_user, action="customer_updated", entity_type="customer", entity_id=cust.id)
    db.commit()
    db.refresh(cust)
    return cust


@router.delete("/{customer_id}")
def delete_customer(
    customer_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "boss")),
):
    cust = db.query(Customer).filter(Customer.id == customer_id, Customer.is_active == True).first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")
    cust.is_active = False
    log_audit(db, actor=current_user, action="customer_deleted", entity_type="customer", entity_id=cust.id)
    db.commit()
    return {"status": "deleted", "customer_id": customer_id}
