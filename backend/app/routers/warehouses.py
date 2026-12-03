from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session, joinedload

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import Inventory, StorageLocation, User, Warehouse
from ..schemas import StorageLocationCreate, WarehouseCreate, WarehouseOut
from ..services.audit import log_audit
from ..services.pdf_documents import generate_rack_label_pdf

router = APIRouter(prefix="/api/warehouses", tags=["Warehouses & Locations"])


@router.get("", response_model=list[WarehouseOut])
def list_warehouses(
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    return (
        db.query(Warehouse)
        .options(joinedload(Warehouse.locations))
        .order_by(Warehouse.id.asc())
        .all()
    )


@router.get("/stock-breakdown")
def warehouse_stock_breakdown(
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    warehouses = db.query(Warehouse).options(joinedload(Warehouse.locations)).all()
    result = []
    for wh in warehouses:
        invs = (
            db.query(Inventory)
            .options(joinedload(Inventory.product), joinedload(Inventory.storage_location))
            .filter(Inventory.warehouse_id == wh.id)
            .all()
        )
        total_avail = sum(i.available_qty for i in invs)
        total_reserved = sum(i.reserved_qty for i in invs)
        total_damaged = sum(i.damaged_qty for i in invs)
        total_value = round(
            sum(i.available_qty * float(i.product.standard_cost) for i in invs if i.product),
            2,
        )
        result.append(
            {
                "id": wh.id,
                "code": wh.code,
                "name": wh.name,
                "warehouse_type": wh.warehouse_type,
                "city": wh.city,
                "address": wh.address,
                "location_count": len(wh.locations),
                "sku_count": len({i.product_id for i in invs}),
                "locations": [
                    {
                        "id": l.id,
                        "zone": l.zone,
                        "rack_number": l.rack_number,
                        "bin_code": l.bin_code,
                    }
                    for l in wh.locations
                ],
                "total_available": total_avail,
                "total_reserved": total_reserved,
                "total_damaged": total_damaged,
                "estimated_value": total_value,
                "items": [
                    {
                        "inventory_id": i.id,
                        "product_id": i.product_id,
                        "sku": i.product.sku if i.product else "",
                        "product_name": i.product.name if i.product else "",
                        "zone": i.storage_location.zone if i.storage_location else "",
                        "rack_number": i.storage_location.rack_number if i.storage_location else "",
                        "bin_code": i.storage_location.bin_code if i.storage_location else "",
                        "available_qty": i.available_qty,
                        "reserved_qty": i.reserved_qty,
                        "damaged_qty": i.damaged_qty,
                    }
                    for i in invs
                ],
            }
        )
    return result


@router.post("", response_model=WarehouseOut)
def create_warehouse(
    payload: WarehouseCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    if db.query(Warehouse).filter(Warehouse.code == payload.code.strip().upper()).first():
        raise HTTPException(status_code=400, detail="Warehouse code already exists")
    wh = Warehouse(
        code=payload.code.strip().upper(),
        name=payload.name.strip(),
        warehouse_type=payload.warehouse_type,
        address=payload.address,
        city=payload.city,
        manager_user_id=current_user.id,
    )
    db.add(wh)
    db.flush()
    log_audit(db, actor=current_user, action="warehouse_created", entity_type="warehouse", entity_id=wh.id, details={"code": wh.code})
    db.commit()
    db.refresh(wh)
    return wh


@router.post("/locations")
def create_storage_location(
    payload: StorageLocationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    wh = db.query(Warehouse).filter(Warehouse.id == payload.warehouse_id).first()
    if not wh:
        raise HTTPException(status_code=404, detail="Warehouse not found")
    loc = StorageLocation(
        warehouse_id=payload.warehouse_id,
        zone=payload.zone.strip(),
        rack_number=payload.rack_number.strip(),
        bin_code=payload.bin_code.strip(),
        description=payload.description,
    )
    db.add(loc)
    db.flush()
    log_audit(db, actor=current_user, action="storage_location_created", entity_type="storage_location", entity_id=loc.id)
    db.commit()
    db.refresh(loc)
    return loc


@router.get("/locations/{location_id}/label-pdf")
def download_rack_label_pdf(
    location_id: int,
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    loc = (
        db.query(StorageLocation)
        .options(joinedload(StorageLocation.warehouse))
        .filter(StorageLocation.id == location_id)
        .first()
    )
    if not loc:
        raise HTTPException(status_code=404, detail="Storage location not found")
    pdf_bytes = generate_rack_label_pdf(
        warehouse_code=loc.warehouse.code if loc.warehouse else "WH",
        warehouse_name=loc.warehouse.name if loc.warehouse else "Warehouse",
        zone=loc.zone,
        rack_number=loc.rack_number,
        bin_code=loc.bin_code,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{loc.rack_number}_{loc.bin_code}_qr.pdf"'},
    )
