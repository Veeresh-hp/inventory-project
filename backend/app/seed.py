from decimal import Decimal
from sqlalchemy.orm import Session

from .auth import hash_password
from .models import (
    AuditLog,
    Category,
    Inventory,
    Notification,
    Product,
    ProductRequest,
    Role,
    StockTransaction,
    StorageLocation,
    User,
    Vendor,
    VendorProduct,
    Warehouse,
)


def seed_database(db: Session) -> None:
    """
    Initializes clean, minimal starter data with ONLY Boss and Manager roles
    and 1 starter product (zero fabricated market prices or fake PO history).
    """
    if db.query(Role).count() > 0:
        return

    # 1. Roles (Manager & Boss only)
    manager_role = Role(
        name="admin",
        display_name="Manager",
        description="Inventory, product catalog, SerpAPI price comparison, POs & receiving",
        permissions={
            "inventory": True,
            "vendors": True,
            "sourcing": True,
            "create_pr": True,
            "approve_pr": False,
            "reports": True,
        },
    )
    boss_role = Role(
        name="boss",
        display_name="Boss",
        description="Approve/reject purchases, review comparisons, assign managers, guide Manager on products & pricing",
        permissions={
            "inventory": False,
            "vendors": False,
            "sourcing": False,
            "create_pr": False,
            "approve_pr": True,
            "guide_products": True,
            "manage_managers": True,
            "reports": True,
        },
    )
    pending_role = Role(
        name="pending",
        display_name="User",
        description="Registered User — browse catalog, place goods requests, and optionally be promoted to Manager by Boss",
        permissions={"browse_products": True, "request_goods": True},
    )
    db.add_all([manager_role, boss_role, pending_role])
    db.flush()

    # 2. Users (Manager & Boss)
    manager_user = User(
        email="manager@smartstock.erp",
        full_name="Aarav Mehta (Manager)",
        password_hash=hash_password("Manager@123"),
        phone="+91 98100 11223",
        department="Inventory & Procurement",
        role_id=manager_role.id,
    )
    boss_user = User(
        email="boss@smartstock.erp",
        full_name="Vikramaditya Rao (Boss)",
        password_hash=hash_password("Boss@123"),
        phone="+91 98100 99887",
        department="Executive Management",
        role_id=boss_role.id,
    )
    db.add_all([manager_user, boss_user])
    db.flush()

    # 3. Clean Product Categories
    cat_it = Category(name="IT & Electronics", code="ITPR", description="Peripherals, laptops, accessories")
    cat_stat = Category(name="Office & Stationery", code="STAT", description="Office supplies and consumables")
    cat_retail = Category(name="Retail & Resale Goods", code="RETL", description="Products stocked for direct sale")
    db.add_all([cat_it, cat_stat, cat_retail])
    db.flush()

    # 4. 1 Main Warehouse & Storage Location
    wh_main = Warehouse(
        code="WH-MAIN",
        name="Main Warehouse & Store",
        warehouse_type="warehouse",
        address="Corporate Logistics Center",
        city="Gurugram",
        manager_user_id=manager_user.id,
    )
    db.add(wh_main)
    db.flush()

    loc_main = StorageLocation(
        warehouse_id=wh_main.id,
        zone="Zone-A",
        rack_number="Rack-01",
        bin_code="Bin-A1",
        description="Primary Shelf",
    )
    db.add(loc_main)
    db.flush()

    # 5. ONLY 1 Starter Product (Real SKU ready for live SerpAPI comparison & Boss guidance)
    prod_one = Product(
        sku="IT-MSE-001",
        name="Logitech M185 Wireless Mouse",
        brand="Logitech",
        category_id=cat_it.id,
        description="2.4 GHz wireless optical mouse with nano USB receiver",
        specifications={"connectivity": "2.4GHz Wireless", "dpi": "1000"},
        unit_of_measure="pcs",
        pack_size=1,
        standard_cost=Decimal("599.00"),
        selling_price=Decimal("799.00"),
        product_purpose="for_sale",
        guidance_status="pending_guidance",
        gst_rate=Decimal("18.00"),
        min_stock_level=10,
        reorder_quantity=20,
    )
    db.add(prod_one)
    db.flush()

    db.add(
        Inventory(
            product_id=prod_one.id,
            warehouse_id=wh_main.id,
            storage_location_id=loc_main.id,
            available_qty=5,
            reserved_qty=0,
            damaged_qty=0,
        )
    )
    db.add(
        StockTransaction(
            transaction_code="TXN-INIT-0001",
            product_id=prod_one.id,
            warehouse_id=wh_main.id,
            storage_location_id=loc_main.id,
            transaction_type="received",
            quantity=5,
            balance_after=5,
            reference_type="manual",
            performed_by_id=manager_user.id,
            reason="Opening warehouse stock count",
        )
    )

    # 6. 1 Registered Supplier
    vendor_one = Vendor(
        vendor_code="VND-001",
        company_name="Apex Enterprise Suppliers",
        contact_person="Rajesh Sharma",
        email="sales@apexenterprise.in",
        phone="+91 98111 22334",
        city="New Delhi",
        vendor_categories=["IT & Electronics"],
        is_regular_vendor=True,
        rating=Decimal("4.50"),
        avg_delivery_days=2,
        on_time_delivery_pct=Decimal("95.00"),
        notes="Primary registered local B2B distributor.",
    )
    db.add(vendor_one)
    db.flush()

    db.add(
        VendorProduct(
            vendor_id=vendor_one.id,
            product_id=prod_one.id,
            lead_time_days=2,
            min_order_qty=5,
            is_preferred=True,
        )
    )

    # 7. 1 Starter Product Request (5 in stock, need 20 -> 15 shortage, ready for live SerpAPI comparison)
    req_one = ProductRequest(
        request_code="REQ-2026-0001",
        requested_by_id=boss_user.id,
        requester_name="Vikramaditya Rao (Boss)",
        product_id=prod_one.id,
        requested_product_name="Logitech M185 Wireless Mouse",
        requested_specs="Original Logitech M185 Wireless Optical Mouse",
        requested_quantity=20,
        available_at_check=5,
        shortage_quantity=15,
        urgency="normal",
        reason="Restock store shelf & client order",
        status="sourcing_required",
    )
    db.add(req_one)
    db.flush()

    db.add(
        Notification(
            target_role="boss",
            category="product_guidance",
            title="Review Product: Logitech M185 Wireless Mouse",
            message="Manager added Logitech M185 Wireless Mouse (Cost ₹599, Sell ₹799). Please share pricing/stock guidance.",
            entity_type="product",
            entity_id=prod_one.id,
        )
    )
    db.add(
        AuditLog(
            actor_id=manager_user.id,
            actor_email=manager_user.email,
            action="system_initialized",
            entity_type="system",
            details={"message": "Initialized clean 2-role (Boss & Manager) dataset with 1 starter product"},
        )
    )
    db.commit()
