export type RoleName = "admin" | "boss" | "pending";

export interface ManagerSummary {
  id: number;
  full_name: string;
  email: string;
  phone?: string | null;
  department?: string | null;
}

export interface ManagedAccount {
  id: number;
  email: string;
  full_name: string;
  phone?: string | null;
  department?: string | null;
  is_active: boolean;
  role_name: RoleName;
  role_display: string;
  created_at: string;
  assigned_orders_count: number;
  purchase_requests_count: number;
  sales_count: number;
}

export interface User {
  id: number;
  email: string;
  full_name: string;
  phone?: string | null;
  department?: string | null;
  is_active: boolean;
  role: {
    id: number;
    name: RoleName;
    display_name: string;
    description?: string | null;
    permissions: Record<string, boolean>;
  };
}

export interface Category {
  id: number;
  name: string;
  code: string;
  description?: string | null;
}

export interface StorageLocation {
  id: number;
  warehouse_id: number;
  zone: string;
  rack_number: string;
  bin_code: string;
  description?: string | null;
  is_active: boolean;
}

export interface Warehouse {
  id: number;
  code: string;
  name: string;
  warehouse_type: string;
  address?: string | null;
  city?: string | null;
  is_active: boolean;
  locations: StorageLocation[];
}

export interface ProductLocationStock {
  inventory_id: number;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  warehouse_type: string;
  storage_location_id: number;
  zone: string;
  rack_number: string;
  bin_code: string;
  available_qty: number;
  reserved_qty: number;
  damaged_qty: number;
  borrowed_qty: number;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  brand?: string | null;
  category_id: number;
  category_name: string;
  image_url?: string | null;
  description?: string | null;
  specifications: Record<string, unknown>;
  unit_of_measure: string;
  pack_size: number;
  standard_cost: number;
  selling_price: number;
  product_purpose: "for_sale" | "internal_use" | "both";
  guidance_status: "pending_guidance" | "approved_by_boss" | "changes_requested";
  boss_guidance?: string | null;
  gst_rate: number;
  min_stock_level: number;
  reorder_quantity: number;
  is_active: boolean;
  total_available: number;
  total_reserved: number;
  total_damaged: number;
  total_borrowed: number;
  stock_status: "in_stock" | "low_stock" | "out_of_stock";
  locations: ProductLocationStock[];
}

export interface StockTransaction {
  id: number;
  transaction_code: string;
  product_id: number;
  product_name: string;
  sku: string;
  warehouse_name: string;
  location: string;
  transaction_type: string;
  quantity: number;
  balance_after: number;
  performed_by: string;
  recipient_name?: string | null;
  counterparty_name?: string | null;
  reference_code?: string | null;
  reason: string;
  created_at: string;
}

export interface Customer {
  id: number;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  gst_number?: string | null;
  notes?: string | null;
  created_at?: string;
}

export interface CompanySettings {
  company_name: string;
  logo_url?: string;
  address?: string;
  phone?: string;
  email?: string;
  currency_symbol: string;
  gst_number?: string;
}

export interface Vendor {
  id: number;
  vendor_code: string;
  company_name: string;
  contact_person: string;
  email?: string | null;
  phone: string;
  whatsapp_number?: string | null;
  address?: string | null;
  city?: string | null;
  gst_number?: string | null;
  vendor_categories: string[];
  is_regular_vendor: boolean;
  rating: number;
  avg_delivery_days: number;
  on_time_delivery_pct: number;
  payment_terms?: string | null;
  notes?: string | null;
  is_active: boolean;
}

export interface ProductRequest {
  id: number;
  request_code: string;
  requester_name: string;
  assigned_manager_id?: number | null;
  assigned_manager_name?: string | null;
  requested_by_name?: string;
  product_id?: number | null;
  requested_product_name: string;
  requested_specs?: string | null;
  requested_quantity: number;
  available_at_check: number;
  shortage_quantity: number;
  urgency: string;
  reason: string;
  status: string;
  created_at: string;
}

export interface ComparisonOption {
  option_id: string;
  source_type: "vendor_quotation" | "market_listing";
  vendor_id?: number | null;
  source_name: string;
  platform_or_vendor_type: string;
  product_name: string;
  brand?: string | null;
  specifications?: string | null;
  pack_size: number;
  unit_price: number;
  previous_purchase_price?: number | null;
  required_quantity: number;
  base_subtotal: number;
  gst_rate: number;
  gst_amount: number;
  shipping_charges: number;
  total_landed_cost: number;
  delivery_days: number;
  availability_status: string;
  data_source: string;
  rating: number;
  is_regular_vendor: boolean;
  is_equivalent_spec: boolean;
  spec_mismatch_note?: string | null;
  product_url?: string | null;
  savings_vs_regular: number;
  savings_pct_vs_regular: number;
  value_score: number;
  is_lowest_price: boolean;
  is_best_value: boolean;
  recommendation_reason?: string | null;
}

export interface ComparisonEngineResult {
  required_quantity: number;
  option_count: number;
  lowest_unit_price: number | null;
  highest_unit_price: number | null;
  average_unit_price: number | null;
  lowest_landed_cost: number | null;
  highest_landed_cost: number | null;
  average_landed_cost: number | null;
  regular_vendor_baseline: ComparisonOption | null;
  best_value_option: ComparisonOption | null;
  options: ComparisonOption[];
}

export interface PurchaseRequest {
  id: number;
  pr_code: string;
  product_request_id?: number | null;
  requested_by: string;
  approver?: string | null;
  title: string;
  reason: string;
  internal_stock_snapshot: Record<string, unknown>;
  comparison_summary: Record<string, unknown>;
  regular_vendor_id?: number | null;
  recommended_vendor_id?: number | null;
  recommended_source_name?: string | null;
  selected_vendor_id?: number | null;
  selected_source_name?: string | null;
  total_estimated_cost: number;
  regular_vendor_cost: number;
  expected_savings: number;
  savings_percentage: number;
  delivery_info?: string | null;
  product_links: string[];
  status: string;
  boss_comments?: string | null;
  submitted_at?: string | null;
  decided_at?: string | null;
  created_at: string;
  items: Array<{
    id: number;
    product_id?: number | null;
    product_name: string;
    specifications?: string | null;
    quantity: number;
    unit_price: number;
    gst_rate: number;
    shipping_charges: number;
    total_cost: number;
  }>;
  history: Array<{
    id: number;
    action: string;
    actor_name: string;
    selected_vendor_name?: string | null;
    comments?: string | null;
    created_at: string;
  }>;
}

export interface PurchaseOrder {
  id: number;
  po_code: string;
  purchase_request_id: number;
  vendor_id?: number | null;
  supplier_name: string;
  product_id?: number | null;
  product_name: string;
  ordered_quantity: number;
  received_quantity: number;
  unit_price: number;
  gst_amount: number;
  shipping_charges: number;
  total_amount: number;
  expected_delivery_date?: string | null;
  status: string;
  payment_status: string;
  notes?: string | null;
  created_at: string;
  receipts: Array<{
    id: number;
    grn_code: string;
    received_quantity: number;
    damaged_quantity: number;
    received_at: string;
    verification_notes?: string | null;
  }>;
  payments: Array<{
    id: number;
    payment_code: string;
    amount: number;
    payment_method: string;
    transaction_reference?: string | null;
    paid_at: string;
  }>;
}

export interface NotificationItem {
  id: number;
  category: string;
  title: string;
  message: string;
  entity_type?: string | null;
  entity_id?: number | null;
  channel: string;
  delivery_status: string;
  is_read: boolean;
  created_at: string;
}
