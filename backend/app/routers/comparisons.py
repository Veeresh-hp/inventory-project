from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, joinedload

from ..auth import get_current_user, require_roles
from ..database import get_db
from ..models import MarketPriceComparison, User, VendorQuotation
from ..schemas import MarketComparisonCreate
from ..services.audit import log_audit
from ..services.marketplace import (
    build_direct_store_links,
    get_marketplace_adapter_status,
    query_live_marketplaces,
)

router = APIRouter(prefix="/api/comparisons", tags=["Market Price Comparison"])


@router.get("/adapters")
def marketplace_adapters(_user: User = Depends(get_current_user)):
    return get_marketplace_adapter_status()


@router.get("/live-search")
async def live_marketplace_search(
    q: str = Query(min_length=2),
    _user: User = Depends(get_current_user),
):
    return await query_live_marketplaces(q.strip())


@router.get("/store-links")
def get_store_links(
    q: str = Query(min_length=1),
    _user: User = Depends(get_current_user),
):
    return {"query": q, "links": build_direct_store_links(q)}


@router.get("/price-history")
def get_price_history(
    product_id: Optional[int] = Query(default=None),
    product_name: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    _user: User = Depends(get_current_user),
):
    """BuyHatke-style historical price trend built from recorded vendor quotes & verified marketplace prices."""
    vq_query = db.query(VendorQuotation).options(joinedload(VendorQuotation.vendor))
    ml_query = db.query(MarketPriceComparison)

    if product_id:
        vq_query = vq_query.filter(VendorQuotation.product_id == product_id)
        ml_query = ml_query.filter(MarketPriceComparison.product_id == product_id)
    elif product_name:
        term = f"%{product_name.strip()}%"
        vq_query = vq_query.filter(VendorQuotation.product_name.ilike(term))
        ml_query = ml_query.filter(MarketPriceComparison.product_name.ilike(term))

    quotes = vq_query.order_by(VendorQuotation.created_at.asc()).all()
    markets = ml_query.order_by(MarketPriceComparison.captured_at.asc()).all()

    points = []
    for q in quotes:
        if q.previous_purchase_price is not None:
            points.append(
                {
                    "label": f"Prev ({q.vendor.company_name.split(' ')[0] if q.vendor else 'Vendor'})",
                    "source": q.vendor.company_name if q.vendor else "Vendor",
                    "channel": "Previous Purchase",
                    "price": float(q.previous_purchase_price),
                }
            )
        points.append(
            {
                "label": q.vendor.company_name.split(" ")[0] if q.vendor else "Vendor",
                "source": q.vendor.company_name if q.vendor else "Vendor",
                "channel": "Vendor Quote",
                "price": float(q.quoted_unit_price),
            }
        )

    for m in markets:
        points.append(
            {
                "label": m.platform_name.split(" ")[0],
                "source": m.platform_name,
                "channel": "E-Commerce",
                "price": float(m.unit_price),
            }
        )

    prices = [p["price"] for p in points if p["price"] > 0]
    min_p = min(prices) if prices else None
    max_p = max(prices) if prices else None
    avg_p = round(sum(prices) / len(prices), 2) if prices else None

    return {
        "points": points,
        "lowest_price": min_p,
        "highest_price": max_p,
        "average_price": avg_p,
        "buy_signal": (
            "Good Time to Buy — current lowest offer is below historical average"
            if (min_p is not None and avg_p is not None and min_p < avg_p)
            else "Compare quotes before ordering"
        ),
    }


@router.post("/manual")
def add_verified_market_quote(
    payload: MarketComparisonCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin")),
):
    entry = MarketPriceComparison(
        product_request_id=payload.product_request_id,
        product_id=payload.product_id,
        platform_name=payload.platform_name,
        seller_name=payload.seller_name,
        product_name=payload.product_name,
        brand=payload.brand,
        image_url=payload.image_url,
        specifications=payload.specifications,
        pack_size=payload.pack_size,
        unit_price=payload.unit_price,
        gst_rate=payload.gst_rate,
        shipping_charges=payload.shipping_charges,
        estimated_delivery_date=date.today() + timedelta(days=payload.delivery_days),
        delivery_days=payload.delivery_days,
        product_url=payload.product_url,
        availability_status=payload.availability_status,
        data_source=payload.data_source,
        is_equivalent_spec=payload.is_equivalent_spec,
        spec_mismatch_note=payload.spec_mismatch_note,
        captured_by_id=current_user.id,
    )
    db.add(entry)
    db.flush()
    log_audit(
        db,
        actor=current_user,
        action="market_quote_recorded",
        entity_type="market_price_comparison",
        entity_id=entry.id,
        details={"platform": entry.platform_name, "unit_price": float(entry.unit_price)},
    )
    db.commit()
    db.refresh(entry)
    return entry
