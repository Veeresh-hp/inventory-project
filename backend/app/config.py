from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "SmartStock ERP – Inventory & Procurement Management System"
    app_version: str = "1.0.0"

    # Database: defaults to zero-config local SQLite; set DATABASE_URL for Supabase PostgreSQL
    database_url: str = ""

    # JWT Auth
    jwt_secret_key: str = "smartstock-dev-secret-change-in-production-2026"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 720

    # Optional Supabase Auth
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_jwt_secret: str = ""

    # Optional External Marketplace APIs
    serpapi_key: str = ""
    rapidapi_key: str = ""
    custom_supplier_api_url: str = ""
    custom_supplier_api_key: str = ""

    # Optional SMTP Email
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_email: str = "noreply@smartstock-erp.local"
    smtp_use_tls: bool = True

    # Optional WhatsApp Business Cloud API
    whatsapp_api_url: str = "https://graph.facebook.com/v20.0"
    whatsapp_phone_number_id: str = ""
    whatsapp_access_token: str = ""

    # CORS
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"

    model_config = SettingsConfigDict(
        env_file=(
            str(Path(__file__).resolve().parent.parent / ".env"),
            str(Path(__file__).resolve().parent.parent.parent / ".env"),
            ".env",
        ),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def effective_database_url(self) -> str:
        url = self.database_url.strip()
        if url:
            if url.startswith("postgres://"):
                url = "postgresql+psycopg://" + url[len("postgres://") :]
            elif url.startswith("postgresql://"):
                url = "postgresql+psycopg://" + url[len("postgresql://") :]
            return url
        db_path = Path(__file__).resolve().parent.parent / "smartstock_erp.db"
        return f"sqlite:///{db_path.as_posix()}"


settings = Settings()
