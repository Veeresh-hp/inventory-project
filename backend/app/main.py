from contextlib import asynccontextmanager
from decimal import Decimal, ROUND_HALF_UP
import uuid
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text

from .config import settings
from .database import Base, SessionLocal, engine
from .models import Category, Product, PurchaseOrder, Role, StorageLocation, User
from .routers import (
    auth,
    comparisons,
    customers,
    dashboard,
    integrations,
    inventory,
    notifications,
    purchases,
    reports,
    requests,
    sales,
    vendors,
    warehouses,
)
from .routers.inventory import execute_stock_movement
from .seed import seed_database


def _ensure_schema_columns():
    insp = inspect(engine)
    tables = set(insp.get_table_names())
    if "products" in tables:
        cols = {c["name"] for c in insp.get_columns("products")}
        with engine.begin() as conn:
            if "selling_price" not in cols:
                conn.execute(text("ALTER TABLE products ADD COLUMN selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0"))
            if "product_purpose" not in cols:
                conn.execute(text("ALTER TABLE products ADD COLUMN product_purpose VARCHAR(30) NOT NULL DEFAULT 'for_sale'"))
            if "guidance_status" not in cols:
                conn.execute(text("ALTER TABLE products ADD COLUMN guidance_status VARCHAR(30) NOT NULL DEFAULT 'pending_guidance'"))
            if "boss_guidance" not in cols:
                conn.execute(text("ALTER TABLE products ADD COLUMN boss_guidance TEXT"))
            if "image_url" not in cols:
                conn.execute(text("ALTER TABLE products ADD COLUMN image_url TEXT"))
    if "product_requests" in tables:
        pr_cols = {c["name"] for c in insp.get_columns("product_requests")}
        with engine.begin() as conn:
            if "assigned_manager_id" not in pr_cols:
                conn.execute(text("ALTER TABLE product_requests ADD COLUMN assigned_manager_id INTEGER"))
    if "stock_transactions" in tables:
        st_cols = {c["name"] for c in insp.get_columns("stock_transactions")}
        with engine.begin() as conn:
            if "reference_code" not in st_cols:
                conn.execute(text("ALTER TABLE stock_transactions ADD COLUMN reference_code VARCHAR(80)"))
            if "counterparty_name" not in st_cols:
                conn.execute(text("ALTER TABLE stock_transactions ADD COLUMN counterparty_name VARCHAR(180)"))


def _ensure_pending_role(db):
    role = db.query(Role).filter(Role.name == "pending").first()
    if not role:
        db.add(
            Role(
                name="pending",
                display_name="User",
                description="Registered User — browse catalog, place goods requests, and optionally be promoted to Manager by Boss",
                permissions={"browse_products": True, "request_goods": True},
            )
        )
        db.commit()
    elif role.display_name != "User":
        role.display_name = "User"
        role.description = "Registered User — browse catalog, place goods requests, and optionally be promoted to Manager by Boss"
        role.permissions = {"browse_products": True, "request_goods": True}
        db.commit()


def _sync_unlinked_received_pos(db):
    unlinked = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.product_id.is_(None),
            PurchaseOrder.received_quantity > 0,
            PurchaseOrder.status.in_(["received", "partially_received"]),
        )
        .all()
    )
    if not unlinked:
        return
    default_cat = db.query(Category).first()
    first_loc = db.query(StorageLocation).first()
    actor = db.query(User).first()
    if not (default_cat and first_loc and actor):
        return
    for po in unlinked:
        existing = db.query(Product).filter(Product.name.ilike(po.product_name.strip())).first()
        if not existing:
            suggested_sell = (Decimal(str(po.unit_price)) * Decimal("1.20")).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            existing = Product(
                sku=f"PROD-{uuid.uuid4().hex[:6].upper()}",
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
                description=f"Auto-registered from verified receipt of {po.po_code}",
            )
            db.add(existing)
            db.flush()
        po.product_id = existing.id
        execute_stock_movement(
            db,
            product_id=existing.id,
            storage_location_id=first_loc.id,
            transaction_type="received",
            quantity=po.received_quantity,
            performed_by=actor,
            reason=f"Synced verified Goods Receipt from {po.po_code}",
            reference_type="goods_receipt",
            reference_id=po.id,
        )
    db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_schema_columns()
    db = SessionLocal()
    try:
        seed_database(db)
        _ensure_pending_role(db)
        _sync_unlinked_received_pos(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(warehouses.router)
app.include_router(inventory.router)
app.include_router(vendors.router)
app.include_router(requests.router)
app.include_router(comparisons.router)
app.include_router(purchases.router)
app.include_router(notifications.router)
app.include_router(reports.router)
app.include_router(integrations.router)
app.include_router(sales.router)
app.include_router(customers.router)


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "database_mode": "postgresql" if settings.database_url.strip() else "sqlite_local",
    }
