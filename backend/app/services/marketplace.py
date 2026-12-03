from typing import Any
from urllib.parse import quote_plus
import httpx

from ..config import settings

SUPPORTED_PLATFORMS = [
    {"id": "amazon", "name": "Amazon India", "type": "ecommerce"},
    {"id": "flipkart", "name": "Flipkart", "type": "ecommerce"},
    {"id": "indiamart", "name": "IndiaMART", "type": "b2b_marketplace"},
    {"id": "tradeindia", "name": "TradeIndia", "type": "b2b_marketplace"},
    {"id": "moglix", "name": "Moglix Industrial", "type": "industrial_b2b"},
    {"id": "buyhatke", "name": "BuyHatke", "type": "price_tracker"},
]


def build_direct_store_links(query: str) -> list[dict[str, str]]:
    q = quote_plus(query.strip())
    return [
        {"platform": "Amazon India", "url": f"https://www.amazon.in/s?k={q}", "badge": "E-Commerce"},
        {"platform": "Flipkart", "url": f"https://www.flipkart.com/search?q={q}", "badge": "E-Commerce"},
        {"platform": "BuyHatke Tracker", "url": f"https://buyhatke.com/search?q={q}", "badge": "Price History"},
        {"platform": "Moglix Industrial", "url": f"https://www.moglix.com/search?search_query={q}", "badge": "B2B"},
        {"platform": "IndiaMART", "url": f"https://dir.indiamart.com/search.mp?ss={q}", "badge": "Wholesale"},
        {"platform": "TradeIndia", "url": f"https://www.tradeindia.com/search.html?keyword={q}", "badge": "Wholesale"},
    ]


def get_marketplace_adapter_status() -> dict[str, Any]:
    serpapi_ready = bool(settings.serpapi_key.strip())
    rapidapi_ready = bool(settings.rapidapi_key.strip())
    custom_ready = bool(settings.custom_supplier_api_url.strip())
    return {
        "serpapi_google_shopping": {
            "configured": serpapi_ready,
            "mode": "live_api" if serpapi_ready else "not_configured",
            "note": (
                "Live product price discovery active via SerpAPI Google Shopping (India)."
                if serpapi_ready
                else "Add SERPAPI_KEY to fetch real-time prices from Amazon, Flipkart, Moglix, and Google Shopping."
            ),
        },
        "rapidapi_product_search": {
            "configured": rapidapi_ready,
            "mode": "live_api" if rapidapi_ready else "not_configured",
            "note": (
                "Live product price discovery active via RapidAPI Real-Time Product Search."
                if rapidapi_ready
                else "Add RAPIDAPI_KEY to fetch real-time multi-store product offers & ratings."
            ),
        },
        "custom_supplier_api": {
            "configured": custom_ready,
            "mode": "live_api" if custom_ready else "not_configured",
            "note": (
                f"Connected to {settings.custom_supplier_api_url}"
                if custom_ready
                else "Set CUSTOM_SUPPLIER_API_URL to query an authorized B2B catalog endpoint."
            ),
        },
        "manual_verified_entry": {
            "configured": True,
            "mode": "active",
            "note": "Always available: record verified marketplace quotes with exact specs, GST, shipping, and product URLs.",
        },
        "supported_platforms": SUPPORTED_PLATFORMS,
    }


async def query_live_marketplaces(query: str) -> dict[str, Any]:
    """
    Queries legitimately configured external real-time product APIs
    (SerpAPI Google Shopping, RapidAPI Real-Time Product Search, Custom Supplier API).
    Never fabricates or scrapes anti-bot protected storefronts.
    """
    results: list[dict[str, Any]] = []
    adapter_messages: list[dict[str, str]] = []

    if settings.serpapi_key.strip():
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.get(
                    "https://serpapi.com/search.json",
                    params={
                        "engine": "google_shopping",
                        "q": query,
                        "gl": "in",
                        "hl": "en",
                        "api_key": settings.serpapi_key.strip(),
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                count = 0
                for item in data.get("shopping_results", [])[:15]:
                    extracted_price = item.get("extracted_price")
                    if extracted_price is None:
                        continue
                    delivery_str = str(item.get("delivery") or "")
                    d_days = 1 if "tomorrow" in delivery_str.lower() else (2 if "free" in delivery_str.lower() else 3)
                    count += 1
                    results.append(
                        {
                            "platform_name": item.get("source") or "Google Shopping",
                            "seller_name": item.get("source"),
                            "source_icon": item.get("source_icon"),
                            "product_name": item.get("title") or query,
                            "brand": None,
                            "image_url": item.get("thumbnail"),
                            "specifications": delivery_str or item.get("snippet") or "Live Google Shopping listing",
                            "pack_size": 1,
                            "unit_price": float(extracted_price),
                            "price_display": item.get("price") or f"₹{extracted_price}",
                            "gst_rate": 0.0,  # Google Shopping India prices are GST-inclusive retail prices
                            "shipping_charges": 0.0,
                            "delivery_days": d_days,
                            "delivery_text": delivery_str or "Standard shipping",
                            "product_url": item.get("product_link") or item.get("link"),
                            "rating": item.get("rating"),
                            "reviews": item.get("reviews"),
                            "availability_status": "in_stock",
                            "data_source": "live_api",
                            "is_equivalent_spec": True,
                        }
                    )
                results.sort(key=lambda x: x["unit_price"])
            adapter_messages.append(
                {
                    "adapter": "SerpAPI Google Shopping",
                    "status": "ok",
                    "message": f"Fetched {count} real-time listings across Indian e-commerce stores.",
                }
            )
        except Exception as exc:
            adapter_messages.append(
                {
                    "adapter": "SerpAPI Google Shopping",
                    "status": "error",
                    "message": f"Live API call failed: {exc}",
                }
            )
    else:
        adapter_messages.append(
            {
                "adapter": "SerpAPI Google Shopping",
                "status": "not_configured",
                "message": "Not configured yet. Add your SERPAPI_KEY in Settings or 'Configure Live APIs' to pull live Amazon/Flipkart/Moglix prices.",
            }
        )

    if settings.rapidapi_key.strip():
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.get(
                    "https://real-time-product-search.p.rapidapi.com/search",
                    params={"q": query, "country": "in", "language": "en", "limit": "8"},
                    headers={
                        "x-rapidapi-key": settings.rapidapi_key.strip(),
                        "x-rapidapi-host": "real-time-product-search.p.rapidapi.com",
                    },
                )
                resp.raise_for_status()
                payload = resp.json()
                items = payload.get("data", []) if isinstance(payload, dict) else []
                count = 0
                for item in items[:8]:
                    offer = item.get("offer") or {}
                    price_raw = offer.get("price") or ""
                    digits = "".join(c for c in str(price_raw) if c.isdigit() or c == ".")
                    if not digits:
                        continue
                    count += 1
                    results.append(
                        {
                            "platform_name": offer.get("store_name") or "Online Store",
                            "seller_name": offer.get("store_name"),
                            "product_name": item.get("product_title") or query,
                            "brand": None,
                            "image_url": (item.get("product_photos") or [None])[0],
                            "specifications": item.get("product_description") or "Live RapidAPI offer",
                            "pack_size": 1,
                            "unit_price": float(digits),
                            "gst_rate": 18.0,
                            "shipping_charges": 0.0,
                            "delivery_days": 3,
                            "product_url": offer.get("offer_page_url") or item.get("product_page_url"),
                            "rating": item.get("product_rating"),
                            "availability_status": "in_stock",
                            "data_source": "live_api",
                            "is_equivalent_spec": True,
                        }
                    )
                results.sort(key=lambda x: x["unit_price"])
            adapter_messages.append(
                {
                    "adapter": "RapidAPI Product Search",
                    "status": "ok",
                    "message": f"Fetched {count} real-time product offers.",
                }
            )
        except Exception as exc:
            adapter_messages.append(
                {
                    "adapter": "RapidAPI Product Search",
                    "status": "error",
                    "message": f"RapidAPI call failed: {exc}",
                }
            )
    else:
        adapter_messages.append(
            {
                "adapter": "RapidAPI Product Search",
                "status": "not_configured",
                "message": "Not configured yet. Optional RapidAPI Real-Time Product Search key can be added in Integrations.",
            }
        )

    if settings.custom_supplier_api_url.strip():
        try:
            headers = {}
            if settings.custom_supplier_api_key.strip():
                headers["Authorization"] = f"Bearer {settings.custom_supplier_api_key.strip()}"
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    settings.custom_supplier_api_url.strip(),
                    params={"q": query},
                    headers=headers,
                )
                resp.raise_for_status()
                payload = resp.json()
                items = payload if isinstance(payload, list) else payload.get("items", [])
                for item in items[:10]:
                    results.append(
                        {
                            "platform_name": item.get("platform_name", "Authorized Supplier API"),
                            "seller_name": item.get("seller_name"),
                            "product_name": item.get("product_name", query),
                            "brand": item.get("brand"),
                            "image_url": item.get("image_url"),
                            "specifications": item.get("specifications"),
                            "pack_size": int(item.get("pack_size", 1)),
                            "unit_price": float(item.get("unit_price", 0)),
                            "gst_rate": float(item.get("gst_rate", 18.0)),
                            "shipping_charges": float(item.get("shipping_charges", 0.0)),
                            "delivery_days": int(item.get("delivery_days", 3)),
                            "product_url": item.get("product_url"),
                            "availability_status": item.get("availability_status", "in_stock"),
                            "data_source": "live_api",
                            "is_equivalent_spec": True,
                        }
                    )
        except Exception as exc:
            adapter_messages.append(
                {
                    "adapter": "Custom Supplier API",
                    "status": "error",
                    "message": f"Custom supplier API error: {exc}",
                }
            )

    results.sort(key=lambda x: x["unit_price"])
    return {
        "query": query,
        "live_results": results,
        "adapter_status": adapter_messages,
        "direct_store_links": build_direct_store_links(query),
    }
