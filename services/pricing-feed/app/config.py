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
    database_url: str | None = None
    redis_url: str | None = None

    # AI query service runtime controls
    ai_enabled: bool = True
    ai_model_version: str = "deterministic-mock-v1"
    ai_timeout_seconds: float = 2.0
    ai_max_retries: int = 2
    ai_retry_backoff_seconds: float = 0.05
    ai_max_concurrency: int = 4
    ai_concurrency_wait_seconds: float = 0.1
    ai_rate_limit_max: int = 20
    ai_rate_limit_window_seconds: int = 60


@lru_cache
def get_settings() -> Settings:
    return Settings()
