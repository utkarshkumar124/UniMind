"""Core configuration and settings for UniMind."""

from typing import List, Optional, Union
from urllib.parse import urlparse
from pydantic import AliasChoices, Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
import json

DEFAULT_DEV_ORIGINS: List[str] = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]


class Settings(BaseSettings):
    """Application configuration settings loaded from environment variables."""

    # Project Information
    PROJECT_NAME: str = "UniMind Knowledge Assistant"
    VERSION: str = "0.1.0"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    API_V1_STR: str = "/api/v1"

    # Server Configuration
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    # CORS Settings
    ALLOWED_ORIGINS: Union[List[str], str] = list(DEFAULT_DEV_ORIGINS)
    ALLOWED_ORIGIN_REGEX: Optional[str] = None
    CORS_ALLOW_CREDENTIALS: bool = True

    @property
    def cors_allow_credentials(self) -> bool:
        """Ensure wildcard origin ('*') is never combined with allow_credentials=True per CORS specifications."""
        if "*" in self.ALLOWED_ORIGINS:
            return False
        return self.CORS_ALLOW_CREDENTIALS

    @field_validator("ALLOWED_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str):
            if v.startswith("[") and v.endswith("]"):
                try:
                    parsed = json.loads(v)
                    if isinstance(parsed, list):
                        origins = [str(i).strip() for i in parsed if str(i).strip()]
                        return origins if origins else list(DEFAULT_DEV_ORIGINS)
                except Exception:
                    pass
            origins = [i.strip() for i in v.split(",") if i.strip()]
            return origins if origins else list(DEFAULT_DEV_ORIGINS)
        elif isinstance(v, list):
            origins = [str(i).strip() for i in v if str(i).strip()]
            return origins if origins else list(DEFAULT_DEV_ORIGINS)
        return list(DEFAULT_DEV_ORIGINS)

    # Storage and Knowledge Base Paths
    DATA_RAW_DIR: str = "data/raw"
    DATA_PROCESSED_DIR: str = "data/processed"
    DATA_EVALUATION_DIR: str = "data/evaluation"
    VECTOR_STORE_DIR: str = "vector_store"
    SQLITE_DB_PATH: str = "data/unimind.db"

    # Upload Constraints & Security
    MAX_UPLOAD_SIZE_BYTES: int = 25 * 1024 * 1024  # 25 MB
    ALLOWED_UPLOAD_EXTENSIONS: List[str] = [".pdf"]
    ALLOWED_UPLOAD_MIME_TYPES: List[str] = ["application/pdf"]

    # Model & Embedding Settings
    EMBEDDING_MODEL_NAME: str = "intfloat/multilingual-e5-small"
    EMBEDDING_DIMENSION: int = 384
    CHUNK_SIZE_TOKENS: int = 380
    CHUNK_OVERLAP_TOKENS: int = 40
    EMBEDDING_BATCH_SIZE: int = 32
    MODEL_CACHE_DIR: Union[str, None] = None
    GEMINI_API_KEY: SecretStr = SecretStr("")
    GEMINI_MODEL: str = "gemini-3-flash-preview"
    GEMINI_TEMPERATURE: float = 0.2
    GEMINI_MAX_OUTPUT_TOKENS: int = 2048
    GEMINI_TIMEOUT_SECONDS: float = 20.0

    # Local OpenAI-Compatible LLM (LM Studio / Gemma 4 / Ollama)
    LLM_PROVIDER: str = "auto"  # "auto" (Local -> Gemini -> Extractive), "local", "gemini", or "extractive"
    LOCAL_LLM_BASE_URL: str = "http://localhost:1234/v1"
    LOCAL_LLM_MODEL: str = "google/gemma-4-e4b"
    LOCAL_LLM_TIMEOUT_SECONDS: float = 18.0
    LOCAL_LLM_MAX_TOKENS: int = 768
    LOCAL_LLM_REASONING_EFFORT: str = "none"

    # Optional Supabase Auth configuration (reused by same-origin auth proxy)
    SUPABASE_URL: str = Field(
        default="",
        validation_alias=AliasChoices("SUPABASE_URL", "VITE_SUPABASE_URL"),
    )
    SUPABASE_ANON_KEY: str = Field(
        default="",
        validation_alias=AliasChoices("SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY"),
    )

    def get_gemini_api_key(self) -> str:
        """Safely expose the raw API key secret string only when explicitly invoking the LLM client."""
        return self.GEMINI_API_KEY.get_secret_value()

    def get_supabase_url(self) -> str:
        """Return validated https://<ref>.supabase.co base URL or empty string if unconfigured."""
        candidate = (self.SUPABASE_URL or "").strip().rstrip("/")
        if not candidate or "your-project-ref" in candidate:
            return ""
        parsed = urlparse(candidate)
        if parsed.scheme != "https" or not parsed.netloc.endswith(".supabase.co"):
            return ""
        return f"{parsed.scheme}://{parsed.netloc}"

    model_config = SettingsConfigDict(
        env_file=(".env", "frontend/.env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )


settings = Settings()

