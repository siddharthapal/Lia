from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

_parents = Path(__file__).resolve().parents
ROOT_ENV = (_parents[4] if len(_parents) > 4 else _parents[-1]) / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_ENV) if ROOT_ENV.exists() else ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "LifeAdmin (Lia) API"
    app_env: str = "development"
    api_v1_prefix: str = "/v1"

    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_service_role_key: str = ""
    supabase_jwt_secret: str = ""

    token_encryption_key: str = ""
    gemini_api_key: str = ""

    # Google OAuth & Gmail (Sprint 2)
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:8000/v1/gmail/oauth/callback"
    google_pubsub_topic: str = ""
    mobile_oauth_redirect_uri: str = "lia://gmail-connected"

    cors_origins: list[str] = ["*"]


settings = Settings()
