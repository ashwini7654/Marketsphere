from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    service_name: str = "marketsphere-pricing-feed"
    app_env: str = "local"
    port: int = 8000
    log_level: str = "INFO"
    object_storage_bucket: str = "marketsphere-local-feeds"


@lru_cache
def get_settings() -> Settings:
    return Settings()
