import smtplib
from email.message import EmailMessage
from typing import Any, Optional

import httpx
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Notification


def get_notification_channel_status() -> dict[str, Any]:
    smtp_ready = bool(settings.smtp_host.strip() and settings.smtp_user.strip())
    wa_ready = bool(settings.whatsapp_phone_number_id.strip() and settings.whatsapp_access_token.strip())
    return {
        "in_app": {"configured": True, "status": "active"},
        "email_smtp": {
            "configured": smtp_ready,
            "status": "active" if smtp_ready else "not_configured",
            "host": settings.smtp_host or None,
            "from_email": settings.smtp_from_email,
            "note": (
                "SMTP email notifications active."
                if smtp_ready
                else "Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD to send real emails."
            ),
        },
        "whatsapp_cloud_api": {
            "configured": wa_ready,
            "status": "active" if wa_ready else "not_configured",
            "api_url": settings.whatsapp_api_url,
            "note": (
                "WhatsApp Business Cloud API active."
                if wa_ready
                else "Set WHATSAPP_PHONE_NUMBER_ID & WHATSAPP_ACCESS_TOKEN for authorized WhatsApp Business API delivery."
            ),
        },
    }


def create_in_app_notification(
    db: Session,
    *,
    category: str,
    title: str,
    message: str,
    user_id: Optional[int] = None,
    target_role: Optional[str] = None,
    entity_type: Optional[str] = None,
    entity_id: Optional[int] = None,
) -> Notification:
    notif = Notification(
        user_id=user_id,
        target_role=target_role,
        category=category,
        title=title,
        message=message,
        entity_type=entity_type,
        entity_id=entity_id,
        channel="in_app",
        delivery_status="delivered",
    )
    db.add(notif)
    return notif


def send_email_notification(
    *,
    to_email: str,
    subject: str,
    body_text: str,
) -> dict[str, Any]:
    if not (settings.smtp_host.strip() and settings.smtp_user.strip()):
        return {
            "sent": False,
            "channel": "email",
            "status": "not_configured",
            "detail": "SMTP is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASSWORD). Draft payload prepared below.",
            "preview": {"to": to_email, "subject": subject, "body": body_text},
        }

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.smtp_from_email
    msg["To"] = to_email
    msg.set_content(body_text)

    try:
        with smtplib.SMTP(settings.smtp_host.strip(), settings.smtp_port, timeout=10) as server:
            if settings.smtp_use_tls:
                server.starttls()
            if settings.smtp_password:
                server.login(settings.smtp_user.strip(), settings.smtp_password)
            server.send_message(msg)
        return {"sent": True, "channel": "email", "status": "sent", "to": to_email}
    except Exception as exc:
        return {"sent": False, "channel": "email", "status": "failed", "detail": str(exc)}


async def send_whatsapp_message(
    *,
    to_phone: str,
    message_text: str,
) -> dict[str, Any]:
    if not (settings.whatsapp_phone_number_id.strip() and settings.whatsapp_access_token.strip()):
        return {
            "sent": False,
            "channel": "whatsapp",
            "status": "not_configured",
            "detail": "WhatsApp Business Cloud API is not configured (set WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN).",
            "preview": {"to": to_phone, "message": message_text},
        }

    url = f"{settings.whatsapp_api_url.rstrip('/')}/{settings.whatsapp_phone_number_id.strip()}/messages"
    headers = {
        "Authorization": f"Bearer {settings.whatsapp_access_token.strip()}",
        "Content-Type": "application/json",
    }
    payload = {
        "messaging_product": "whatsapp",
        "to": to_phone.replace("+", "").replace(" ", ""),
        "type": "text",
        "text": {"body": message_text},
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            return {"sent": True, "channel": "whatsapp", "status": "sent", "response": resp.json()}
    except Exception as exc:
        return {"sent": False, "channel": "whatsapp", "status": "failed", "detail": str(exc)}
