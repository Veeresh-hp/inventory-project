from datetime import date, datetime
from decimal import Decimal
from typing import Any, Optional

from pydantic import BaseModel, EmailStr, Field


# --- Auth & Users ---
class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class SignupRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    phone: Optional[str] = None
    department: Optional[str] = None


class AssignManagerPayload(BaseModel):
    department: Optional[str] = None
    is_active: bool = True


class UserStatusPayload(BaseModel):
    is_active: bool


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=6, max_length=128)


class RoleOut(BaseModel):
    id: int
    name: str
    display_name: str
    description: Optional[str] = None
    permissions: dict[str, Any] = {}

    model_config = {"from_attributes": True}


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    phone: Optional[str] = None
    department: Optional[str] = None
    is_active: bool
    role: RoleOut

    model_config = {"from_attributes": True}


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    auth_mode: str = "local_jwt"
    user: UserOut


# --- Categories, Warehouses, Locations ---
class CategoryCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    code: Optional[str] = Field(default=None, max_length=30)
    description: Optional[str] = None


class CategoryOut(BaseModel):
    id: int
    name: str
    code: str
    description: Optional[str] = None

    model_config = {"from_attributes": True}


class StorageLocationCreate(BaseModel):
    warehouse_id: int
    zone: str = Field(min_length=1, max_length=60)
    rack_number: str = Field(min_length=1, max_length=60)
    bin_code: str = Field(min_length=1, max_length=60)
    description: Optional[str] = None


class StorageLocationOut(BaseModel):
    id: int
    warehouse_id: int
    zone: str
    rack_number: str
    bin_code: str
    description: Optional[str] = None
    is_active: bool

    model_config = {"from_attributes": True}


class WarehouseCreate(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    name: str = Field(min_length=2, max_length=150)
    warehouse_type: str = "warehouse"
    address: Optional[str] = None
    city: Optional[str] = None


class WarehouseOut(BaseModel):
    id: int
    code: str
    name: str
    warehouse_type: str
    address: Optional[str] = None
    city: Optional[str] = None
    is_active: bool
    locations: list[StorageLocationOut] = []

    model_config = {"from_attributes": True}


# --- Products & Inventory ---
class ProductCreate(BaseModel):
    sku: str = Field(min_length=2, max_length=60)
    name: str = Field(min_length=2, max_length=200)
    brand: Optional[str] = None
    category_id: int
    image_url: Optional[str] = None
    description: Optional[str] = None
    specifications: dict[str, Any] = {}
    unit_of_measure: str = "pcs"
    pack_size: int = Field(default=1, ge=1)
    standard_cost: Decimal = Decimal("0.00")
    selling_price: Decimal = Decimal("0.00")
    product_purpose: str = Field(default="for_sale", pattern="^(for_sale|internal_use|both)$")
    gst_rate: Decimal = Decimal("18.00")
    min_stock_level: int = Field(default=10, ge=0)
    reorder_quantity: int = Field(default=50, ge=1)
    initial_stock_qty: int = Field(default=0, ge=0)
    storage_location_id: Optional[int] = None


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    brand: Optional[str] = None
    category_id: Optional[int] = None
    image_url: Optional[str] = None
    description: Optional[str] = None
    specifications: Optional[dict[str, Any]] = None
    unit_of_measure: Optional[str] = None
    pack_size: Optional[int] = Field(default=None, ge=1)
    standard_cost: Optional[Decimal] = None
    selling_price: Optional[Decimal] = None
    product_purpose: Optional[str] = None
    gst_rate: Optional[Decimal] = None
    min_stock_level: Optional[int] = Field(default=None, ge=0)
    reorder_quantity: Optional[int] = Field(default=None, ge=1)
    is_active: Optional[bool] = None


class ProductGuidancePayload(BaseModel):
    guidance_status: str = Field(pattern="^(approved_by_boss|changes_requested|pending_guidance)$")
    boss_guidance: str = Field(min_length=2)
    suggested_selling_price: Optional[Decimal] = None


class StockMovementCreate(BaseModel):
    product_id: int
    storage_location_id: int
    transaction_type: str = Field(
        pattern="^(received|issued|borrowed|returned|damaged|expired|adjustment)$"
    )
    quantity: int = Field(gt=0)
    recipient_name: Optional[str] = None
    counterparty_name: Optional[str] = None
    reference_code: Optional[str] = None
    reason: str = Field(min_length=2)
    reference_type: Optional[str] = "manual"
    reference_id: Optional[int] = None


# --- Product Request (Real-World Step 1 & 2) ---
class ProductRequestCreate(BaseModel):
    product_id: Optional[int] = None
    assigned_manager_id: Optional[int] = None
    requested_product_name: str = Field(min_length=2, max_length=200)
    requested_specs: Optional[str] = None
    requested_quantity: int = Field(gt=0)
    requester_name: str = Field(min_length=2, max_length=150)
    urgency: str = Field(default="normal", pattern="^(low|normal|high|urgent)$")
    reason: str = Field(min_length=3)


class IssueFromRequestPayload(BaseModel):
    storage_location_id: int
    quantity: int = Field(gt=0)
    recipient_name: Optional[str] = None
    reason: Optional[str] = None
    message_to_boss: Optional[str] = None
    notify_boss: bool = True
    ask_boss_reorder: bool = False


class AskBossReorderPayload(BaseModel):
    in_stock_qty: Optional[int] = None
    shortage_qty: Optional[int] = None
    note: Optional[str] = None


class RespondShortageReorderPayload(BaseModel):
    approved: bool
    reorder_qty: Optional[int] = None
    notification_id: Optional[int] = None


class RequestMessagePayload(BaseModel):
    message: str = Field(min_length=2, max_length=1000)
    recipient_role: str = Field(default="boss", pattern="^(boss|admin)$")
    channel: str = Field(default="in_app", pattern="^(in_app|email|whatsapp)$")


# --- Vendors & Quotations ---
class VendorCreate(BaseModel):
    vendor_code: str = Field(min_length=2, max_length=40)
    company_name: str = Field(min_length=2, max_length=200)
    contact_person: str = Field(min_length=2, max_length=150)
    email: Optional[str] = None
    phone: str = Field(min_length=5, max_length=40)
    whatsapp_number: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    gst_number: Optional[str] = None
    vendor_categories: list[str] = []
    is_regular_vendor: bool = False
    rating: Decimal = Decimal("4.00")
    avg_delivery_days: int = Field(default=3, ge=1)
    on_time_delivery_pct: Decimal = Decimal("92.00")
    payment_terms: Optional[str] = "Net 30"
    notes: Optional[str] = None


class VendorUpdate(BaseModel):
    company_name: Optional[str] = None
    contact_person: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    whatsapp_number: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    gst_number: Optional[str] = None
    vendor_categories: Optional[list[str]] = None
    is_regular_vendor: Optional[bool] = None
    rating: Optional[Decimal] = None
    avg_delivery_days: Optional[int] = None
    on_time_delivery_pct: Optional[Decimal] = None
    payment_terms: Optional[str] = None
    notes: Optional[str] = None
    is_active: Optional[bool] = None


class VendorQuotationCreate(BaseModel):
    vendor_id: int
    product_id: Optional[int] = None
    product_request_id: Optional[int] = None
    product_name: str = Field(min_length=2, max_length=200)
    brand: Optional[str] = None
    specifications: Optional[str] = None
    pack_size: int = Field(default=1, ge=1)
    quoted_unit_price: Decimal = Field(gt=0)
    previous_purchase_price: Optional[Decimal] = None
    gst_rate: Decimal = Decimal("18.00")
    shipping_charges: Decimal = Decimal("0.00")
    delivery_days: int = Field(default=3, ge=0)
    availability_status: str = "in_stock"
    valid_until: Optional[date] = None
    notes: Optional[str] = None


class RFQDispatchPayload(BaseModel):
    vendor_ids: list[int] = Field(min_length=1)
    product_request_id: Optional[int] = None
    product_name: str
    quantity: int = Field(gt=0)
    specifications: Optional[str] = None
    channel: str = Field(default="email", pattern="^(email|whatsapp|both)$")


# --- Market Comparison ---
class MarketComparisonCreate(BaseModel):
    product_request_id: Optional[int] = None
    product_id: Optional[int] = None
    platform_name: str = Field(min_length=2, max_length=100)
    seller_name: Optional[str] = None
    product_name: str = Field(min_length=2, max_length=220)
    brand: Optional[str] = None
    image_url: Optional[str] = None
    specifications: Optional[str] = None
    pack_size: int = Field(default=1, ge=1)
    unit_price: Decimal = Field(gt=0)
    gst_rate: Decimal = Decimal("18.00")
    shipping_charges: Decimal = Decimal("0.00")
    delivery_days: int = Field(default=4, ge=0)
    product_url: Optional[str] = None
    availability_status: str = "in_stock"
    data_source: str = "manual_verified"
    is_equivalent_spec: bool = True
    spec_mismatch_note: Optional[str] = None


# --- Purchase Requests & Approvals ---
class PurchaseRequestCreate(BaseModel):
    product_request_id: Optional[int] = None
    product_id: Optional[int] = None
    title: str = Field(min_length=3, max_length=220)
    product_name: str = Field(min_length=2, max_length=200)
    specifications: Optional[str] = None
    quantity: int = Field(gt=0)
    reason: str = Field(min_length=3)
    recommended_vendor_id: Optional[int] = None
    recommended_source_name: str
    unit_price: Decimal = Field(gt=0)
    gst_rate: Decimal = Decimal("18.00")
    shipping_charges: Decimal = Decimal("0.00")
    regular_vendor_id: Optional[int] = None
    regular_vendor_cost: Decimal = Decimal("0.00")
    delivery_info: Optional[str] = None
    product_links: list[str] = []
    attachments: list[dict[str, Any]] = []
    comparison_summary: Optional[dict[str, Any]] = None
    submit_immediately: bool = False
    notify_channel: Optional[str] = None


class ApprovalDecisionPayload(BaseModel):
    action: str = Field(pattern="^(approved|rejected|info_requested|vendor_changed)$")
    comments: Optional[str] = None
    selected_vendor_id: Optional[int] = None
    selected_source_name: Optional[str] = None
    override_total_cost: Optional[Decimal] = None


class PRDispatchPayload(BaseModel):
    channel: str = Field(default="email", pattern="^(email|whatsapp)$")
    recipient: Optional[str] = None


# --- Purchase Orders, Goods Receipts, Payments ---
class PurchaseOrderCreate(BaseModel):
    purchase_request_id: int
    expected_delivery_date: Optional[date] = None
    notes: Optional[str] = None


class DirectStockBuyCreate(BaseModel):
    product_id: Optional[int] = None
    product_name: str = Field(min_length=2, max_length=200)
    quantity: int = Field(gt=0)
    unit_price: Decimal = Field(gt=0)
    gst_rate: Decimal = Field(default=Decimal("18.00"), ge=0, le=100)
    shipping_charges: Decimal = Field(default=Decimal("0.00"), ge=0)
    supplier_name: str = Field(min_length=2, max_length=180)
    vendor_id: Optional[int] = None
    warehouse_id: Optional[int] = None
    storage_location_id: Optional[int] = None
    receive_immediately: bool = False
    expected_delivery_date: Optional[date] = None
    notes: Optional[str] = None
    product_request_id: Optional[int] = None


class GoodsReceiptCreate(BaseModel):
    warehouse_id: int
    storage_location_id: int
    received_quantity: int = Field(ge=0)
    damaged_quantity: int = Field(default=0, ge=0)
    verification_notes: Optional[str] = None


class PaymentCreate(BaseModel):
    amount: Decimal = Field(gt=0)
    payment_method: str = Field(pattern="^(bank_transfer|upi|cheque|corporate_card)$")
    transaction_reference: Optional[str] = None
    notes: Optional[str] = None


# --- Sales Orders / GST Invoices ---
class SalesOrderCreate(BaseModel):
    product_id: int
    storage_location_id: int
    quantity: int = Field(gt=0)
    unit_price: Decimal = Field(gt=0)
    gst_rate: Decimal = Field(default=Decimal("18.00"), ge=0)
    customer_name: str = Field(min_length=2, max_length=180)
    customer_phone: Optional[str] = None
    customer_gst: Optional[str] = None
    payment_status: str = Field(default="paid", pattern="^(paid|unpaid)$")


# --- Customers & Company Settings ---
class CustomerCreate(BaseModel):
    name: str = Field(min_length=2, max_length=180)
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    gst_number: Optional[str] = None
    notes: Optional[str] = None


class CustomerUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    gst_number: Optional[str] = None
    notes: Optional[str] = None


class CompanySettingsPayload(BaseModel):
    company_name: str = Field(min_length=2, max_length=180)
    logo_url: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    currency_symbol: str = Field(default="₹", max_length=10)
    gst_number: Optional[str] = None
