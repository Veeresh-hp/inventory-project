from dataclasses import dataclass, asdict
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Optional


def _round2(val: Decimal) -> float:
    return float(val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


@dataclass
class ComparisonOption:
    option_id: str
    source_type: str  # 'vendor_quotation' | 'market_listing'
    vendor_id: Optional[int]
    source_name: str
    platform_or_vendor_type: str
    product_name: str
    brand: Optional[str]
    specifications: Optional[str]
    pack_size: int
    unit_price: float
    previous_purchase_price: Optional[float]
    required_quantity: int
    base_subtotal: float
    gst_rate: float
    gst_amount: float
    shipping_charges: float
    total_landed_cost: float
    delivery_days: int
    availability_status: str
    data_source: str
    rating: float
    is_regular_vendor: bool
    is_equivalent_spec: bool
    spec_mismatch_note: Optional[str]
    product_url: Optional[str]
    image_url: Optional[str]
    savings_vs_regular: float = 0.0
    savings_pct_vs_regular: float = 0.0
    value_score: float = 0.0
    is_lowest_price: bool = False
    is_best_value: bool = False
    recommendation_reason: Optional[str] = None


def build_price_comparison(
    *,
    required_quantity: int,
    vendor_quotations: list[Any],
    market_listings: list[Any],
) -> dict[str, Any]:
    options: list[ComparisonOption] = []

    for vq in vendor_quotations:
        vendor = vq.vendor
        unit_p = Decimal(str(vq.quoted_unit_price))
        qty = Decimal(str(required_quantity))
        gst_rate = Decimal(str(vq.gst_rate))
        shipping = Decimal(str(vq.shipping_charges))
        subtotal = unit_p * qty
        gst_amt = subtotal * (gst_rate / Decimal("100"))
        total_cost = subtotal + gst_amt + shipping

        options.append(
            ComparisonOption(
                option_id=f"vq-{vq.id}",
                source_type="vendor_quotation",
                vendor_id=vq.vendor_id,
                source_name=vendor.company_name if vendor else f"Vendor #{vq.vendor_id}",
                platform_or_vendor_type="Regular Vendor" if (vendor and vendor.is_regular_vendor) else "Registered Vendor",
                product_name=vq.product_name,
                brand=vq.brand,
                specifications=vq.specifications,
                pack_size=vq.pack_size or 1,
                unit_price=_round2(unit_p),
                previous_purchase_price=float(vq.previous_purchase_price) if vq.previous_purchase_price is not None else None,
                required_quantity=required_quantity,
                base_subtotal=_round2(subtotal),
                gst_rate=_round2(gst_rate),
                gst_amount=_round2(gst_amt),
                shipping_charges=_round2(shipping),
                total_landed_cost=_round2(total_cost),
                delivery_days=vq.delivery_days,
                availability_status=vq.availability_status,
                data_source="verified_quotation",
                rating=float(vendor.rating) if vendor else 4.0,
                is_regular_vendor=bool(vendor and vendor.is_regular_vendor),
                is_equivalent_spec=True,
                spec_mismatch_note=None,
                product_url=None,
                image_url=None,
            )
        )

    for ml in market_listings:
        if ml.data_source == "unavailable" or ml.unit_price <= 0:
            continue
        unit_p = Decimal(str(ml.unit_price))
        qty = Decimal(str(required_quantity))
        gst_rate = Decimal(str(ml.gst_rate))
        shipping = Decimal(str(ml.shipping_charges))
        subtotal = unit_p * qty
        gst_amt = subtotal * (gst_rate / Decimal("100"))
        total_cost = subtotal + gst_amt + shipping

        options.append(
            ComparisonOption(
                option_id=f"ml-{ml.id}",
                source_type="market_listing",
                vendor_id=None,
                source_name=f"{ml.platform_name}" + (f" ({ml.seller_name})" if ml.seller_name else ""),
                platform_or_vendor_type=ml.platform_name,
                product_name=ml.product_name,
                brand=ml.brand,
                specifications=ml.specifications,
                pack_size=ml.pack_size or 1,
                unit_price=_round2(unit_p),
                previous_purchase_price=None,
                required_quantity=required_quantity,
                base_subtotal=_round2(subtotal),
                gst_rate=_round2(gst_rate),
                gst_amount=_round2(gst_amt),
                shipping_charges=_round2(shipping),
                total_landed_cost=_round2(total_cost),
                delivery_days=ml.delivery_days,
                availability_status=ml.availability_status,
                data_source=ml.data_source,
                rating=4.1,
                is_regular_vendor=False,
                is_equivalent_spec=bool(ml.is_equivalent_spec),
                spec_mismatch_note=ml.spec_mismatch_note,
                product_url=ml.product_url,
                image_url=ml.image_url,
            )
        )

    if not options:
        return {
            "required_quantity": required_quantity,
            "option_count": 0,
            "lowest_unit_price": None,
            "highest_unit_price": None,
            "average_unit_price": None,
            "lowest_landed_cost": None,
            "highest_landed_cost": None,
            "average_landed_cost": None,
            "regular_vendor_baseline": None,
            "best_value_option": None,
            "options": [],
        }

    available_options = [o for o in options if o.availability_status != "out_of_stock"]
    pool = available_options if available_options else options

    regular_opt = next((o for o in options if o.is_regular_vendor), None)
    baseline_cost = regular_opt.total_landed_cost if regular_opt else max(o.total_landed_cost for o in pool)

    min_cost = min(o.total_landed_cost for o in pool)
    max_cost = max(o.total_landed_cost for o in pool)
    min_days = min(o.delivery_days for o in pool)
    max_days = max(o.delivery_days for o in pool)

    lowest_unit = min(o.unit_price for o in pool)
    highest_unit = max(o.unit_price for o in pool)
    avg_unit = round(sum(o.unit_price for o in pool) / len(pool), 2)
    avg_landed = round(sum(o.total_landed_cost for o in pool) / len(pool), 2)

    for opt in options:
        savings = round(baseline_cost - opt.total_landed_cost, 2)
        opt.savings_vs_regular = savings
        opt.savings_pct_vs_regular = round((savings / baseline_cost) * 100, 2) if baseline_cost > 0 else 0.0
        opt.is_lowest_price = opt.total_landed_cost == min_cost and opt.availability_status != "out_of_stock"

        # Composite Best Value Score (0 - 100)
        if opt.availability_status == "out_of_stock":
            opt.value_score = 0.0
            continue

        if max_cost == min_cost:
            cost_score = 1.0
        else:
            cost_score = (max_cost - opt.total_landed_cost) / (max_cost - min_cost)

        if max_days == min_days:
            speed_score = 1.0
        else:
            speed_score = (max_days - opt.delivery_days) / (max_days - min_days)

        rating_score = min(max(opt.rating / 5.0, 0.0), 1.0)
        equiv_bonus = 1.0 if opt.is_equivalent_spec else 0.72

        raw_score = (0.65 * cost_score + 0.20 * speed_score + 0.15 * rating_score) * 100.0 * equiv_bonus
        opt.value_score = round(raw_score, 1)

    eligible = [o for o in options if o.availability_status != "out_of_stock" and o.is_equivalent_spec]
    if not eligible:
        eligible = [o for o in options if o.availability_status != "out_of_stock"]

    best_opt: Optional[ComparisonOption] = None
    if eligible:
        best_opt = max(eligible, key=lambda o: (o.value_score, -o.total_landed_cost))
        best_opt.is_best_value = True
        if regular_opt and best_opt.option_id != regular_opt.option_id and best_opt.savings_vs_regular > 0:
            best_opt.recommendation_reason = (
                f"Best overall value (Score {best_opt.value_score}/100): saves "
                f"₹{best_opt.savings_vs_regular:,.2f} ({best_opt.savings_pct_vs_regular:.1f}%) "
                f"vs regular vendor '{regular_opt.source_name}' with {best_opt.delivery_days}-day delivery."
            )
        else:
            best_opt.recommendation_reason = (
                f"Best overall value (Score {best_opt.value_score}/100): optimal balance of landed cost "
                f"(₹{best_opt.total_landed_cost:,.2f}), {best_opt.delivery_days}-day delivery, and reliability."
            )

    sorted_options = sorted(options, key=lambda o: (-int(o.is_best_value), o.total_landed_cost))

    return {
        "required_quantity": required_quantity,
        "option_count": len(sorted_options),
        "lowest_unit_price": lowest_unit,
        "highest_unit_price": highest_unit,
        "average_unit_price": avg_unit,
        "lowest_landed_cost": min_cost,
        "highest_landed_cost": max_cost,
        "average_landed_cost": avg_landed,
        "regular_vendor_baseline": asdict(regular_opt) if regular_opt else None,
        "best_value_option": asdict(best_opt) if best_opt else None,
        "options": [asdict(o) for o in sorted_options],
    }
