from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..auth import get_current_user, require_roles
from ..config import settings
from ..models import User
from ..services.marketplace import get_marketplace_adapter_status
from ..services.notifications import get_notification_channel_status

router = APIRouter(prefix="/api/integrations", tags=["Integrations & Architecture"])


class ApiConfigPayload(BaseModel):
    serpapi_key: Optional[str] = None
    rapidapi_key: Optional[str] = None
    custom_supplier_api_url: Optional[str] = None
    smtp_host: Optional[str] = None
    smtp_user: Optional[str] = None
    smtp_password: Optional[str] = None


def _persist_env(updates: dict[str, str]) -> None:
    env_path = Path(__file__).resolve().parent.parent.parent / ".env"
    existing: dict[str, str] = {}
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                existing[k.strip()] = v.strip()
    for k, v in updates.items():
        if v:
            existing[k] = v
    env_path.write_text("\n".join(f"{k}={v}" for k, v in existing.items()) + "\n", encoding="utf-8")


@router.get("/status")
def integration_status(_user: User = Depends(get_current_user)):
    db_mode = "supabase_postgresql" if settings.database_url.strip() else "local_sqlite_fallback"
    auth_mode = "supabase_auth_jwt" if settings.supabase_url.strip() else "local_fastapi_jwt"
    return {
        "database": {
            "mode": db_mode,
            "configured_postgresql": bool(settings.database_url.strip()),
            "note": (
                "Connected to external PostgreSQL / Supabase database."
                if settings.database_url.strip()
                else "Running zero-config local SQLite for development. Set DATABASE_URL in .env to switch to Supabase PostgreSQL."
            ),
        },
        "authentication": {
            "mode": auth_mode,
            "supabase_configured": bool(settings.supabase_url.strip() and settings.supabase_anon_key.strip()),
        },
        "marketplace_apis": get_marketplace_adapter_status(),
        "communication_channels": get_notification_channel_status(),
    }


@router.post("/configure")
def configure_integrations(
    payload: ApiConfigPayload,
    _user: User = Depends(require_roles("admin")),
):
    """Saves external API keys to backend/.env and updates runtime settings immediately."""
    updates: dict[str, str] = {}
    if payload.serpapi_key is not None and payload.serpapi_key.strip():
        settings.serpapi_key = payload.serpapi_key.strip()
        updates["SERPAPI_KEY"] = settings.serpapi_key
    if payload.rapidapi_key is not None and payload.rapidapi_key.strip():
        settings.rapidapi_key = payload.rapidapi_key.strip()
        updates["RAPIDAPI_KEY"] = settings.rapidapi_key
    if payload.custom_supplier_api_url is not None and payload.custom_supplier_api_url.strip():
        settings.custom_supplier_api_url = payload.custom_supplier_api_url.strip()
        updates["CUSTOM_SUPPLIER_API_URL"] = settings.custom_supplier_api_url
    if payload.smtp_host is not None and payload.smtp_host.strip():
        settings.smtp_host = payload.smtp_host.strip()
        updates["SMTP_HOST"] = settings.smtp_host
    if payload.smtp_user is not None and payload.smtp_user.strip():
        settings.smtp_user = payload.smtp_user.strip()
        updates["SMTP_USER"] = settings.smtp_user
    if payload.smtp_password is not None and payload.smtp_password.strip():
        settings.smtp_password = payload.smtp_password.strip()
        updates["SMTP_PASSWORD"] = settings.smtp_password

    if updates:
        _persist_env(updates)

    return {
        "status": "updated",
        "marketplace_apis": get_marketplace_adapter_status(),
        "communication_channels": get_notification_channel_status(),
    }
