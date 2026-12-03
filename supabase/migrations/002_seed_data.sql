-- SmartStock ERP Seed Data for Supabase PostgreSQL
-- Note: Local FastAPI server also auto-seeds equivalent demo data on first boot when empty.

INSERT INTO roles (name, display_name, description, permissions) VALUES
('admin', 'Manager', 'Inventory, product catalog, SerpAPI comparison, PR creation, PO & receiving', '{"inventory": true, "vendors": true, "sourcing": true, "create_pr": true, "approve_pr": false, "reports": true}'),
('boss', 'Boss', 'Approve/reject purchase requests, compare prices, guide Manager on products & pricing', '{"inventory": false, "vendors": false, "sourcing": false, "create_pr": false, "approve_pr": true, "guide_products": true, "reports": true}')
ON CONFLICT (name) DO NOTHING;

INSERT INTO categories (name, code, description) VALUES
('Office Stationery', 'STAT', 'Pens, paper, notebooks, folders, desk accessories'),
('IT & Peripherals', 'ITPR', 'Keyboards, mice, monitors, cables, networking gear'),
('Packaging & Logistics', 'PACK', 'Corrugated boxes, tapes, bubble wrap, labels'),
('Safety & PPE', 'SAFE', 'Helmets, gloves, safety vests, first-aid kits'),
('Facility & Maintenance', 'FACL', 'LED lighting, cleaning supplies, tools')
ON CONFLICT (code) DO NOTHING;

INSERT INTO warehouses (code, name, warehouse_type, address, city) VALUES
('WH-MAIN', 'Central HQ Stockroom', 'stockroom', 'Floor 2, Corporate Tower, Sector 18', 'Gurugram'),
('GD-NORTH', 'North Industrial Godown', 'godown', 'Plot 44, IMT Manesar Phase II', 'Gurugram'),
('WH-BULK', 'Bulk Annex Storage', 'bulk_storage', 'Unit 9, Logistics Park NH-48', 'Bhiwadi')
ON CONFLICT (code) DO NOTHING;
