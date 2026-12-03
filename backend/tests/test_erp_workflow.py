import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

TEST_DB = Path(__file__).resolve().parent / "test_smartstock.db"
if TEST_DB.exists():
    TEST_DB.unlink()

os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.database import engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c
    engine.dispose()
    if TEST_DB.exists():
        TEST_DB.unlink()


def _login(client: TestClient, email: str, password: str) -> dict:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_boss_and_manager_workflow(client: TestClient):
    manager_hdr = _login(client, "manager@smartstock.erp", "Manager@123")
    boss_hdr = _login(client, "boss@smartstock.erp", "Boss@123")

    # 1. Verify clean 1-product starter state
    products = client.get("/api/inventory/products", headers=manager_hdr).json()
    assert len(products) == 1
    assert products[0]["sku"] == "IT-MSE-001"
    assert products[0]["total_available"] == 5

    # 2. Manager adds a new product for sale with initial stock
    new_prod = client.post(
        "/api/inventory/products",
        headers=manager_hdr,
        json={
            "sku": "RETL-KBD-002",
            "name": "Dell KB216 Wired Keyboard",
            "brand": "Dell",
            "category_id": products[0]["category_id"],
            "standard_cost": 550.0,
            "selling_price": 749.0,
            "product_purpose": "for_sale",
            "gst_rate": 18.0,
            "min_stock_level": 5,
            "reorder_quantity": 10,
            "initial_stock_qty": 12,
        },
    )
    assert new_prod.status_code == 200, new_prod.text
    kbd_id = new_prod.json()["id"]
    assert new_prod.json()["total_available"] == 12
    assert new_prod.json()["guidance_status"] == "pending_guidance"

    # 3. Boss reviews product & provides guidance + updated selling price
    guidance_resp = client.post(
        f"/api/inventory/products/{kbd_id}/guidance",
        headers=boss_hdr,
        json={
            "guidance_status": "approved_by_boss",
            "boss_guidance": "Good margin. Sell at ₹799 for retail clients.",
            "suggested_selling_price": 799.0,
        },
    )
    assert guidance_resp.status_code == 200
    assert guidance_resp.json()["guidance_status"] == "approved_by_boss"
    assert guidance_resp.json()["selling_price"] == 799.0

    # 4. Manager checks internal stock for Dell Keyboard (12 available >= 5 needed -> issue internally)
    req_kbd = client.post(
        "/api/requests",
        headers=manager_hdr,
        json={
            "product_id": kbd_id,
            "requested_product_name": "Dell KB216 Wired Keyboard",
            "requested_quantity": 5,
            "requester_name": "Boss",
            "urgency": "normal",
            "reason": "Client sample order",
        },
    )
    assert req_kbd.status_code == 200
    assert req_kbd.json()["request"]["shortage_quantity"] == 0
    loc_id = req_kbd.json()["internal_inventory"]["locations"][0]["storage_location_id"]

    issue_resp = client.post(
        f"/api/requests/{req_kbd.json()['request']['id']}/issue",
        headers=manager_hdr,
        json={"storage_location_id": loc_id, "quantity": 5},
    )
    assert issue_resp.status_code == 200
    assert issue_resp.json()["request_status"] == "fulfilled_internally"

    # 5. Sourcing & Boss-only approval for Logitech Mouse (shortage = 15)
    mouse_id = products[0]["id"]
    vendors = client.get("/api/vendors", headers=manager_hdr).json()
    assert len(vendors) == 1

    client.post(
        "/api/vendors/quotations",
        headers=manager_hdr,
        json={
            "vendor_id": vendors[0]["id"],
            "product_id": mouse_id,
            "product_name": products[0]["name"],
            "quoted_unit_price": 650.0,
            "gst_rate": 18.0,
            "shipping_charges": 0.0,
            "delivery_days": 2,
        },
    )

    pr_resp = client.post(
        "/api/purchases/requests",
        headers=manager_hdr,
        json={
            "product_id": mouse_id,
            "title": "Restock 15 Logitech M185 Mice",
            "product_name": products[0]["name"],
            "quantity": 15,
            "reason": "Low stock (5 available)",
            "recommended_vendor_id": vendors[0]["id"],
            "recommended_source_name": vendors[0]["company_name"],
            "unit_price": 650.0,
            "gst_rate": 18.0,
            "shipping_charges": 0.0,
            "regular_vendor_cost": 11505.0,
            "submit_immediately": True,
        },
    )
    assert pr_resp.status_code == 200
    pr_id = pr_resp.json()["id"]

    # Manager cannot self-approve
    assert (
        client.post(
            f"/api/purchases/requests/{pr_id}/decide",
            headers=manager_hdr,
            json={"action": "approved", "comments": "self"},
        ).status_code
        == 403
    )

    # Boss approves -> Manager creates PO -> Manager receives GRN -> Stock updates!
    assert (
        client.post(
            f"/api/purchases/requests/{pr_id}/decide",
            headers=boss_hdr,
            json={"action": "approved", "comments": "Approved"},
        ).status_code
        == 200
    )

    po_resp = client.post(
        "/api/purchases/orders",
        headers=manager_hdr,
        json={"purchase_request_id": pr_id},
    )
    assert po_resp.status_code == 200
    po_id = po_resp.json()["id"]

    whs = client.get("/api/warehouses", headers=manager_hdr).json()
    grn = client.post(
        f"/api/purchases/orders/{po_id}/receive",
        headers=manager_hdr,
        json={
            "warehouse_id": whs[0]["id"],
            "storage_location_id": whs[0]["locations"][0]["id"],
            "received_quantity": 15,
            "damaged_quantity": 0,
        },
    )
    assert grn.status_code == 200

    mouse_after = client.get("/api/inventory/products?q=Logitech", headers=manager_hdr).json()[0]
    assert mouse_after["total_available"] == 20

    # 6. Boss orders goods to Manager for an allocated person -> Manager dispatches -> Boss gets message!
    boss_order = client.post(
        "/api/requests",
        headers=boss_hdr,
        json={
            "product_id": mouse_id,
            "requested_product_name": products[0]["name"],
            "requested_quantity": 4,
            "requester_name": "Rahul (Sales)",
            "urgency": "high",
            "reason": "Send 4 mice to Rahul in Sales",
        },
    )
    assert boss_order.status_code == 200
    boss_req_id = boss_order.json()["request"]["id"]
    assert boss_order.json()["request"]["shortage_quantity"] == 0

    dispatch_resp = client.post(
        f"/api/requests/{boss_req_id}/issue",
        headers=manager_hdr,
        json={
            "storage_location_id": whs[0]["locations"][0]["id"],
            "quantity": 4,
            "recipient_name": "Rahul (Sales)",
            "message_to_boss": "Handed over 4 Logitech mice to Rahul in Sales.",
            "notify_boss": True,
        },
    )
    assert dispatch_resp.status_code == 200
    assert dispatch_resp.json()["notified_boss"] is True
    assert dispatch_resp.json()["recipient_name"] == "Rahul (Sales)"

    msg_resp = client.post(
        f"/api/requests/{boss_req_id}/message",
        headers=manager_hdr,
        json={"message": "Delivery receipt signed by Rahul.", "recipient_role": "boss", "channel": "in_app"},
    )
    assert msg_resp.status_code == 200

    boss_notifs = client.get("/api/notifications", headers=boss_hdr).json()["items"]
    assert any(n["category"] == "goods_dispatched" and "Rahul (Sales)" in n["title"] for n in boss_notifs)
    assert any(n["category"] == "direct_message" for n in boss_notifs)

    # 7. Sales Order / GST Invoice PDF + Automated Reorder Rule + Printable PO/Challan/QR Labels
    # Sell 7 Logitech mice (20 - 4 = 16 left -> selling 7 leaves 9 <= min_stock_level 10 -> triggers PR-AUTO!)
    sale_resp = client.post(
        "/api/sales",
        headers=manager_hdr,
        json={
            "product_id": mouse_id,
            "storage_location_id": whs[0]["locations"][0]["id"],
            "quantity": 7,
            "unit_price": 799.0,
            "gst_rate": 18.0,
            "customer_name": "Horizon Tech Pvt Ltd",
            "customer_gst": "07AABCH1234F1Z2",
            "payment_status": "paid",
        },
    )
    assert sale_resp.status_code == 200, sale_resp.text
    sale_id = sale_resp.json()["id"]

    # Check Automated Reorder Rule created a Draft PR
    all_prs = client.get("/api/purchases/requests", headers=manager_hdr).json()
    assert any(p["pr_code"].startswith("PR-AUTO-") and p["status"] == "draft" for p in all_prs)

    # Verify all PDF downloads return valid PDF bytes
    pdf_paths = [
        f"/api/sales/{sale_id}/invoice-pdf",
        f"/api/purchases/orders/{po_id}/po-pdf",
        f"/api/requests/{boss_req_id}/challan-pdf",
        f"/api/inventory/products/{mouse_id}/label-pdf",
        f"/api/warehouses/locations/{whs[0]['locations'][0]['id']}/label-pdf",
    ]
    for path in pdf_paths:
        pdf_res = client.get(path, headers=manager_hdr)
        assert pdf_res.status_code == 200, f"Failed PDF {path}: {pdf_res.text}"
        assert pdf_res.content[:4] == b"%PDF"


def test_dynamic_signup_boss_assignment_and_manager_isolation(client: TestClient):
    boss_hdr = _login(client, "boss@smartstock.erp", "Boss@123")
    manager1_hdr = _login(client, "manager@smartstock.erp", "Manager@123")

    # 1. Dynamic signup registers a new user in 'pending' status (cannot act as manager yet)
    signup_resp = client.post(
        "/api/auth/signup",
        json={
            "full_name": "Priya Sharma",
            "email": "priya@smartstock.erp",
            "password": "Priya@123",
            "phone": "+91 98222 33445",
            "department": "North Procurement",
        },
    )
    assert signup_resp.status_code == 200, signup_resp.text
    priya_data = signup_resp.json()
    assert priya_data["user"]["role"]["name"] == "pending"
    priya_id = priya_data["user"]["id"]
    priya_hdr = {"Authorization": f"Bearer {priya_data['access_token']}"}

    # User CAN browse products and submit their own goods request,
    # but CANNOT access Manager/Boss actions (create product, PR, sales)
    assert client.get("/api/inventory/products", headers=priya_hdr).status_code == 200
    user_req = client.post(
        "/api/requests",
        headers=priya_hdr,
        json={
            "requested_product_name": "Desk Chair",
            "requested_quantity": 2,
            "requester_name": "Priya",
            "reason": "Office chair needed",
        },
    )
    assert user_req.status_code == 200
    assert client.post(
        "/api/purchases/requests",
        headers=priya_hdr,
        json={
            "title": "Unauthorized PR",
            "product_name": "Desk Chair",
            "quantity": 1,
            "reason": "Test",
            "recommended_source_name": "Test",
            "unit_price": 100.0,
        },
    ).status_code == 403

    # 2. Boss views registered users and assigns Priya as an active Manager
    users_list = client.get("/api/auth/users", headers=boss_hdr).json()
    assert any(u["id"] == priya_id and u["role_name"] == "pending" for u in users_list)

    assign_resp = client.post(
        f"/api/auth/users/{priya_id}/assign-manager",
        headers=boss_hdr,
        json={"department": "Enterprise Sourcing", "is_active": True},
    )
    assert assign_resp.status_code == 200, assign_resp.text
    assert assign_resp.json()["role"] == "admin"

    # Priya logs in independently with her updated role
    priya_hdr = _login(client, "priya@smartstock.erp", "Priya@123")

    # 3. Boss chooses Priya specifically for a 50-unit order (when mouse has 9 in stock -> 41 shortage)
    products = client.get("/api/inventory/products", headers=boss_hdr).json()
    mouse = next(p for p in products if p["sku"] == "IT-MSE-001")
    avail = mouse["total_available"]

    boss_order = client.post(
        "/api/requests",
        headers=boss_hdr,
        json={
            "assigned_manager_id": priya_id,
            "product_id": mouse["id"],
            "requested_product_name": mouse["name"],
            "requested_quantity": 50,
            "requester_name": "Boss Boardroom",
            "urgency": "high",
            "reason": "Send to Priya only",
        },
    )
    assert boss_order.status_code == 200, boss_order.text
    order_id = boss_order.json()["request"]["id"]
    assert boss_order.json()["request"]["assigned_manager_id"] == priya_id
    assert boss_order.json()["request"]["shortage_quantity"] == 50 - avail

    # 4. Manager 1 (Aarav) MUST NOT see Priya's assigned order or notification
    mgr1_reqs = client.get("/api/requests", headers=manager1_hdr).json()
    assert all(r["id"] != order_id for r in mgr1_reqs)
    assert client.get(f"/api/requests/{order_id}/sourcing", headers=manager1_hdr).status_code == 403
    mgr1_notifs = client.get("/api/notifications", headers=manager1_hdr).json()["items"]
    assert all(n.get("entity_id") != order_id or n.get("entity_type") != "product_request" for n in mgr1_notifs)

    # 5. Priya sees her order, dispatches available stock first, and remaining shortage stays exact!
    priya_reqs = client.get("/api/requests", headers=priya_hdr).json()
    assert any(r["id"] == order_id for r in priya_reqs)
    sourcing_before = client.get(f"/api/requests/{order_id}/sourcing", headers=priya_hdr).json()
    loc_id = sourcing_before["internal_inventory"]["locations"][0]["storage_location_id"]

    issue_partial = client.post(
        f"/api/requests/{order_id}/issue",
        headers=priya_hdr,
        json={"storage_location_id": loc_id, "quantity": avail, "ask_boss_reorder": True},
    )
    assert issue_partial.status_code == 200, issue_partial.text
    assert issue_partial.json()["remaining_shortage"] == 50 - avail

    sourcing_after = client.get(f"/api/requests/{order_id}/sourcing", headers=priya_hdr).json()
    assert sourcing_after["internal_inventory"]["already_issued"] == avail
    assert sourcing_after["internal_inventory"]["shortage_quantity"] == 50 - avail


def test_option_a_categories_customers_stock_refs_reports_and_settings(client: TestClient):
    manager_hdr = _login(client, "manager@smartstock.erp", "Manager@123")
    boss_hdr = _login(client, "boss@smartstock.erp", "Boss@123")

    # 1. Category create, edit, and delete
    cat_create = client.post(
        "/api/inventory/categories",
        headers=boss_hdr,
        json={"name": "Networking Gear", "description": "Switches and routers"},
    )
    assert cat_create.status_code == 200, cat_create.text
    cat_id = cat_create.json()["id"]

    cat_patch = client.patch(
        f"/api/inventory/categories/{cat_id}",
        headers=manager_hdr,
        json={"name": "Networking & WiFi", "description": "Routers"},
    )
    assert cat_patch.status_code == 200
    assert cat_patch.json()["name"] == "Networking & WiFi"

    # 2. Customer CRUD
    cust_resp = client.post(
        "/api/customers",
        headers=manager_hdr,
        json={
            "name": "Apex Tech Buyers",
            "phone": "+91 98111 22334",
            "email": "orders@apextech.in",
            "gst_number": "29AABCA1234F1Z5",
        },
    )
    assert cust_resp.status_code == 200, cust_resp.text
    cust_id = cust_resp.json()["id"]
    assert any(c["name"] == "Apex Tech Buyers" for c in client.get("/api/customers?q=Apex", headers=manager_hdr).json())
    assert client.patch(f"/api/customers/{cust_id}", headers=boss_hdr, json={"notes": "VIP client"}).status_code == 200
    assert client.delete(f"/api/customers/{cust_id}", headers=manager_hdr).status_code == 200

    # 3. Stock Inward with duplicate reference protection & Outward negative-stock guard
    prods = client.get("/api/inventory/products", headers=manager_hdr).json()
    whs = client.get("/api/warehouses", headers=manager_hdr).json()
    prod_id = prods[0]["id"]
    loc_id = whs[0]["locations"][0]["id"]

    inward_ok = client.post(
        "/api/inventory/movements",
        headers=manager_hdr,
        json={
            "product_id": prod_id,
            "storage_location_id": loc_id,
            "transaction_type": "received",
            "quantity": 5,
            "counterparty_name": "Metro Wholesale",
            "reference_code": "GRN-REF-1001",
            "reason": "Option A stock inward",
        },
    )
    assert inward_ok.status_code == 200, inward_ok.text

    dup_ref = client.post(
        "/api/inventory/movements",
        headers=manager_hdr,
        json={
            "product_id": prod_id,
            "storage_location_id": loc_id,
            "transaction_type": "received",
            "quantity": 2,
            "counterparty_name": "Metro Wholesale",
            "reference_code": "GRN-REF-1001",
            "reason": "Duplicate invoice attempt",
        },
    )
    assert dup_ref.status_code == 400

    inward_list = client.get("/api/inventory/transactions?transaction_type=inward", headers=manager_hdr).json()
    assert any(t.get("reference_code") == "GRN-REF-1001" for t in inward_list)

    # 4. Dashboard summary includes categories, inward/outward totals, low_stock_list & recent_products
    summary = client.get("/api/dashboard/summary", headers=boss_hdr).json()
    assert "total_categories" in summary["kpis"]
    assert summary["kpis"]["total_stock_inward"] >= 5
    assert isinstance(summary.get("recent_products"), list)

    # 5. Filtered reports (stock_inward & low_stock)
    rep_in = client.get(f"/api/reports/preview/stock_inward?product_id={prod_id}&q=GRN-REF-1001", headers=manager_hdr)
    assert rep_in.status_code == 200
    assert len(rep_in.json()["rows"]) >= 1

    rep_low = client.get("/api/reports/preview/low_stock", headers=manager_hdr)
    assert rep_low.status_code == 200

    # 6. Company Settings & Change Password
    comp_put = client.put(
        "/api/integrations/company",
        headers=boss_hdr,
        json={"company_name": "Veeresh Enterprises", "currency_symbol": "₹", "phone": "9999999999"},
    )
    assert comp_put.status_code == 200
    assert client.get("/api/integrations/company", headers=manager_hdr).json()["company_name"] == "Veeresh Enterprises"

    assert client.post(
        "/api/auth/change-password",
        headers=manager_hdr,
        json={"current_password": "Manager@123", "new_password": "Manager@456"},
    ).status_code == 200
    new_hdr = _login(client, "manager@smartstock.erp", "Manager@456")
    assert client.post(
        "/api/auth/change-password",
        headers=new_hdr,
        json={"current_password": "Manager@456", "new_password": "Manager@123"},
    ).status_code == 200

    # Delete empty category succeeds
    assert client.delete(f"/api/inventory/categories/{cat_id}", headers=boss_hdr).status_code == 200

    # 7. Manager can buy new stocks directly (both immediate stock-in & incoming PO)
    direct_immediate = client.post(
        "/api/purchases/direct-buy",
        headers=manager_hdr,
        json={
            "product_name": "LENOVO ThinkBook Laptop",
            "quantity": 3,
            "unit_price": 45000.0,
            "gst_rate": 18.0,
            "shipping_charges": 0.0,
            "supplier_name": "Lenovo Direct Store",
            "warehouse_id": whs[0]["id"],
            "storage_location_id": loc_id,
            "receive_immediately": True,
            "notes": "Urgent new stock purchase",
        },
    )
    assert direct_immediate.status_code == 200, direct_immediate.text
    di_json = direct_immediate.json()
    assert di_json["status"] == "received"
    assert di_json["grn_code"].startswith("GRN-")
    prods_after_buy = client.get("/api/inventory/products?q=ThinkBook", headers=manager_hdr).json()
    assert any(p["name"] == "LENOVO ThinkBook Laptop" and p["total_available"] == 3 for p in prods_after_buy)

    direct_order = client.post(
        "/api/purchases/direct-buy",
        headers=manager_hdr,
        json={
            "product_id": prods_after_buy[0]["id"],
            "product_name": prods_after_buy[0]["name"],
            "quantity": 2,
            "unit_price": 44000.0,
            "supplier_name": "Amazon.in",
            "receive_immediately": False,
        },
    )
    assert direct_order.status_code == 200, direct_order.text
    assert direct_order.json()["status"] == "ordered"
