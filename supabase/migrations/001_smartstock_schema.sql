-- SmartStock ERP – Inventory & Procurement Management System
-- Normalized PostgreSQL / Supabase Migration Schema (21 Core Tables)
-- Run in Supabase SQL Editor or via psql

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Roles
CREATE TABLE IF NOT EXISTS roles (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) UNIQUE NOT NULL, -- 'admin', 'boss', 'warehouse_staff'
    display_name VARCHAR(100) NOT NULL,
    description TEXT,
    permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Users (Compatible with Supabase auth.users UUID mapping)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    supabase_uid UUID UNIQUE,
    email VARCHAR(255) UNIQUE NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    password_hash VARCHAR(255),
    phone VARCHAR(30),
    department VARCHAR(100),
    role_id INTEGER NOT NULL REFERENCES roles(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- 3. Categories
CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) UNIQUE NOT NULL,
    code VARCHAR(30) UNIQUE NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Warehouses
CREATE TABLE IF NOT EXISTS warehouses (
    id SERIAL PRIMARY KEY,
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(150) NOT NULL,
    warehouse_type VARCHAR(50) NOT NULL DEFAULT 'warehouse', -- 'warehouse', 'godown', 'stockroom', 'bulk_storage'
    address TEXT,
    city VARCHAR(100),
    manager_user_id INTEGER REFERENCES users(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Storage Locations
CREATE TABLE IF NOT EXISTS storage_locations (
    id SERIAL PRIMARY KEY,
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    zone VARCHAR(60) NOT NULL,
    rack_number VARCHAR(60) NOT NULL,
    bin_code VARCHAR(60) NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE(warehouse_id, zone, rack_number, bin_code)
);
CREATE INDEX IF NOT EXISTS idx_storage_loc_wh ON storage_locations(warehouse_id);

-- 6. Products
CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    sku VARCHAR(60) UNIQUE NOT NULL,
    name VARCHAR(200) NOT NULL,
    brand VARCHAR(120),
    category_id INTEGER NOT NULL REFERENCES categories(id),
    description TEXT,
    specifications JSONB NOT NULL DEFAULT '{}'::jsonb,
    unit_of_measure VARCHAR(40) NOT NULL DEFAULT 'pcs',
    pack_size INTEGER NOT NULL DEFAULT 1 CHECK (pack_size >= 1),
    standard_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
    selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    product_purpose VARCHAR(30) NOT NULL DEFAULT 'for_sale',
    guidance_status VARCHAR(30) NOT NULL DEFAULT 'pending_guidance',
    boss_guidance TEXT,
    gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
    min_stock_level INTEGER NOT NULL DEFAULT 10,
    reorder_quantity INTEGER NOT NULL DEFAULT 50,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);

-- 7. Inventory (Stock per product per storage location)
CREATE TABLE IF NOT EXISTS inventory (
    id SERIAL PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id) ON DELETE CASCADE,
    available_qty INTEGER NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
    reserved_qty INTEGER NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
    damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
    borrowed_qty INTEGER NOT NULL DEFAULT 0 CHECK (borrowed_qty >= 0),
    last_counted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(product_id, storage_location_id)
);
CREATE INDEX IF NOT EXISTS idx_inventory_product ON inventory(product_id);
CREATE INDEX IF NOT EXISTS idx_inventory_warehouse ON inventory(warehouse_id);

-- 8. Stock Transactions
CREATE TABLE IF NOT EXISTS stock_transactions (
    id SERIAL PRIMARY KEY,
    transaction_code VARCHAR(40) UNIQUE NOT NULL,
    product_id INTEGER NOT NULL REFERENCES products(id),
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
    storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
    transaction_type VARCHAR(30) NOT NULL, -- 'received', 'issued', 'borrowed', 'returned', 'damaged', 'expired', 'adjustment'
    quantity INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    reference_type VARCHAR(50), -- 'product_request', 'goods_receipt', 'manual'
    reference_id INTEGER,
    performed_by_id INTEGER NOT NULL REFERENCES users(id),
    recipient_name VARCHAR(150),
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_stock_tx_product ON stock_transactions(product_id);
CREATE INDEX IF NOT EXISTS idx_stock_tx_created ON stock_transactions(created_at DESC);

-- 9. Product Requests
CREATE TABLE IF NOT EXISTS product_requests (
    id SERIAL PRIMARY KEY,
    request_code VARCHAR(40) UNIQUE NOT NULL,
    requested_by_id INTEGER NOT NULL REFERENCES users(id),
    requester_name VARCHAR(150) NOT NULL,
    product_id INTEGER REFERENCES products(id),
    requested_product_name VARCHAR(200) NOT NULL,
    requested_specs TEXT,
    requested_quantity INTEGER NOT NULL CHECK (requested_quantity >= 1),
    available_at_check INTEGER NOT NULL DEFAULT 0,
    shortage_quantity INTEGER NOT NULL DEFAULT 0,
    urgency VARCHAR(20) NOT NULL DEFAULT 'normal', -- 'low', 'normal', 'high', 'urgent'
    reason TEXT NOT NULL,
    status VARCHAR(40) NOT NULL DEFAULT 'checked', -- 'open', 'checked', 'fulfilled_internally', 'sourcing_required', 'pr_created', 'completed', 'cancelled'
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_prod_req_status ON product_requests(status);

-- 10. Vendors
CREATE TABLE IF NOT EXISTS vendors (
    id SERIAL PRIMARY KEY,
    vendor_code VARCHAR(40) UNIQUE NOT NULL,
    company_name VARCHAR(200) NOT NULL,
    contact_person VARCHAR(150) NOT NULL,
    email VARCHAR(255),
    phone VARCHAR(40) NOT NULL,
    whatsapp_number VARCHAR(40),
    address TEXT,
    city VARCHAR(100),
    gst_number VARCHAR(30),
    vendor_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_regular_vendor BOOLEAN NOT NULL DEFAULT FALSE,
    rating NUMERIC(3, 2) NOT NULL DEFAULT 4.00,
    avg_delivery_days INTEGER NOT NULL DEFAULT 3,
    on_time_delivery_pct NUMERIC(5, 2) NOT NULL DEFAULT 92.00,
    payment_terms VARCHAR(100) DEFAULT 'Net 30',
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vendors_regular ON vendors(is_regular_vendor);

-- 11. Vendor Products
CREATE TABLE IF NOT EXISTS vendor_products (
    id SERIAL PRIMARY KEY,
    vendor_id INTEGER NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    vendor_sku VARCHAR(80),
    last_purchase_price NUMERIC(12, 2),
    last_purchased_at TIMESTAMPTZ,
    lead_time_days INTEGER NOT NULL DEFAULT 3,
    min_order_qty INTEGER NOT NULL DEFAULT 1,
    is_preferred BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE(vendor_id, product_id)
);

-- 12. Vendor Quotations
CREATE TABLE IF NOT EXISTS vendor_quotations (
    id SERIAL PRIMARY KEY,
    quotation_code VARCHAR(40) UNIQUE NOT NULL,
    vendor_id INTEGER NOT NULL REFERENCES vendors(id),
    product_id INTEGER REFERENCES products(id),
    product_request_id INTEGER REFERENCES product_requests(id),
    product_name VARCHAR(200) NOT NULL,
    brand VARCHAR(120),
    specifications TEXT,
    pack_size INTEGER NOT NULL DEFAULT 1,
    quoted_unit_price NUMERIC(12, 2) NOT NULL,
    previous_purchase_price NUMERIC(12, 2),
    gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
    shipping_charges NUMERIC(12, 2) NOT NULL DEFAULT 0,
    delivery_days INTEGER NOT NULL DEFAULT 3,
    availability_status VARCHAR(40) NOT NULL DEFAULT 'in_stock',
    valid_until DATE,
    notes TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'received', -- 'requested', 'received', 'expired', 'selected'
    created_by_id INTEGER REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vq_product ON vendor_quotations(product_id);
CREATE INDEX IF NOT EXISTS idx_vq_request ON vendor_quotations(product_request_id);

-- 13. Market Price Comparisons
CREATE TABLE IF NOT EXISTS market_price_comparisons (
    id SERIAL PRIMARY KEY,
    product_request_id INTEGER REFERENCES product_requests(id),
    product_id INTEGER REFERENCES products(id),
    platform_name VARCHAR(100) NOT NULL, -- 'Amazon', 'Flipkart', 'IndiaMART', 'TradeIndia', 'Moglix', etc.
    seller_name VARCHAR(150),
    product_name VARCHAR(220) NOT NULL,
    brand VARCHAR(120),
    image_url TEXT,
    specifications TEXT,
    pack_size INTEGER NOT NULL DEFAULT 1,
    unit_price NUMERIC(12, 2) NOT NULL,
    gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
    shipping_charges NUMERIC(12, 2) NOT NULL DEFAULT 0,
    estimated_delivery_date DATE,
    delivery_days INTEGER NOT NULL DEFAULT 4,
    product_url TEXT,
    availability_status VARCHAR(40) NOT NULL DEFAULT 'in_stock',
    data_source VARCHAR(40) NOT NULL DEFAULT 'manual_verified', -- 'live_api', 'verified_quotation', 'manual_verified', 'unavailable'
    is_equivalent_spec BOOLEAN NOT NULL DEFAULT TRUE,
    spec_mismatch_note TEXT,
    captured_by_id INTEGER REFERENCES users(id),
    captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mpc_request ON market_price_comparisons(product_request_id);

-- 14. Purchase Requests
CREATE TABLE IF NOT EXISTS purchase_requests (
    id SERIAL PRIMARY KEY,
    pr_code VARCHAR(40) UNIQUE NOT NULL,
    product_request_id INTEGER REFERENCES product_requests(id),
    requested_by_id INTEGER NOT NULL REFERENCES users(id),
    approver_id INTEGER REFERENCES users(id),
    title VARCHAR(220) NOT NULL,
    reason TEXT NOT NULL,
    internal_stock_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    comparison_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    regular_vendor_id INTEGER REFERENCES vendors(id),
    recommended_vendor_id INTEGER REFERENCES vendors(id),
    recommended_source_name VARCHAR(150),
    selected_vendor_id INTEGER REFERENCES vendors(id),
    selected_source_name VARCHAR(150),
    total_estimated_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
    regular_vendor_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
    expected_savings NUMERIC(14, 2) NOT NULL DEFAULT 0,
    savings_percentage NUMERIC(6, 2) NOT NULL DEFAULT 0,
    delivery_info TEXT,
    product_links JSONB NOT NULL DEFAULT '[]'::jsonb,
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    status VARCHAR(40) NOT NULL DEFAULT 'draft', -- 'draft', 'pending_approval', 'info_requested', 'approved', 'rejected', 'po_created'
    boss_comments TEXT,
    submitted_at TIMESTAMPTZ,
    decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pr_status ON purchase_requests(status);

-- 15. Purchase Request Items
CREATE TABLE IF NOT EXISTS purchase_request_items (
    id SERIAL PRIMARY KEY,
    purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id),
    product_name VARCHAR(200) NOT NULL,
    specifications TEXT,
    quantity INTEGER NOT NULL CHECK (quantity >= 1),
    unit_price NUMERIC(12, 2) NOT NULL,
    gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
    shipping_charges NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_cost NUMERIC(14, 2) NOT NULL
);

-- 16. Approval History
CREATE TABLE IF NOT EXISTS approval_history (
    id SERIAL PRIMARY KEY,
    purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    action VARCHAR(40) NOT NULL, -- 'saved_draft', 'submitted', 'approved', 'rejected', 'info_requested', 'vendor_changed', 'commented'
    selected_vendor_name VARCHAR(150),
    comments TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Purchase Orders
CREATE TABLE IF NOT EXISTS purchase_orders (
    id SERIAL PRIMARY KEY,
    po_code VARCHAR(40) UNIQUE NOT NULL,
    purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id),
    vendor_id INTEGER REFERENCES vendors(id),
    supplier_name VARCHAR(180) NOT NULL,
    product_id INTEGER REFERENCES products(id),
    product_name VARCHAR(200) NOT NULL,
    ordered_quantity INTEGER NOT NULL CHECK (ordered_quantity >= 1),
    received_quantity INTEGER NOT NULL DEFAULT 0,
    unit_price NUMERIC(12, 2) NOT NULL,
    gst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    shipping_charges NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(14, 2) NOT NULL,
    expected_delivery_date DATE,
    status VARCHAR(40) NOT NULL DEFAULT 'issued', -- 'issued', 'ordered', 'partially_received', 'received', 'cancelled'
    payment_status VARCHAR(30) NOT NULL DEFAULT 'unpaid', -- 'unpaid', 'partial', 'paid'
    created_by_id INTEGER NOT NULL REFERENCES users(id),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Goods Receipts
CREATE TABLE IF NOT EXISTS goods_receipts (
    id SERIAL PRIMARY KEY,
    grn_code VARCHAR(40) UNIQUE NOT NULL,
    purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id),
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
    storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
    received_quantity INTEGER NOT NULL CHECK (received_quantity >= 0),
    damaged_quantity INTEGER NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
    verified_by_id INTEGER NOT NULL REFERENCES users(id),
    verification_notes TEXT,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. Payments
CREATE TABLE IF NOT EXISTS payments (
    id SERIAL PRIMARY KEY,
    payment_code VARCHAR(40) UNIQUE NOT NULL,
    purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id),
    vendor_id INTEGER REFERENCES vendors(id),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(50) NOT NULL, -- 'bank_transfer', 'upi', 'cheque', 'corporate_card'
    transaction_reference VARCHAR(120),
    payment_status VARCHAR(30) NOT NULL DEFAULT 'completed',
    paid_by_id INTEGER NOT NULL REFERENCES users(id),
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notes TEXT
);

-- 20. Notifications
CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    target_role VARCHAR(50),
    category VARCHAR(50) NOT NULL, -- 'product_request', 'low_stock', 'out_of_stock', 'quotation', 'approval_request', 'approval_decision', 'po_update', 'goods_received'
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    entity_type VARCHAR(50),
    entity_id INTEGER,
    channel VARCHAR(30) NOT NULL DEFAULT 'in_app', -- 'in_app', 'email', 'whatsapp'
    delivery_status VARCHAR(40) NOT NULL DEFAULT 'delivered',
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(is_read, created_at DESC);

-- 21. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
    id SERIAL PRIMARY KEY,
    actor_id INTEGER REFERENCES users(id),
    actor_email VARCHAR(255),
    action VARCHAR(80) NOT NULL,
    entity_type VARCHAR(60) NOT NULL,
    entity_id INTEGER,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address VARCHAR(60),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

-- 22. Sales Orders / GST Invoices
CREATE TABLE IF NOT EXISTS sales_orders (
    id SERIAL PRIMARY KEY,
    invoice_number VARCHAR(40) UNIQUE NOT NULL,
    customer_name VARCHAR(180) NOT NULL,
    customer_phone VARCHAR(40),
    customer_gst VARCHAR(30),
    product_id INTEGER NOT NULL REFERENCES products(id),
    product_name VARCHAR(200) NOT NULL,
    storage_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
    quantity INTEGER NOT NULL CHECK (quantity >= 1),
    unit_price NUMERIC(12, 2) NOT NULL,
    gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
    gst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(14, 2) NOT NULL,
    payment_status VARCHAR(30) NOT NULL DEFAULT 'paid',
    created_by_id INTEGER NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
