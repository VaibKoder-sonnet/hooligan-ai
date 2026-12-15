"""Настройки из .env / переменных окружения.

API-ключ живёт только на сервере и никогда не отдаётся во frontend.
"""
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

ROOT = Path(__file__).resolve().parent

# имя -> (тип API, base_url, модель по умолчанию, нужен ли ключ)
# «openai» = любой OpenAI-совместимый сервер (/chat/completions).
PRESETS = {
    "openai": ("openai", "https://api.openai.com/v1", "gpt-4o-mini", True),
    "openrouter": ("openai", "https://openrouter.ai/api/v1", "openai/gpt-4o-mini", True),
    "groq": ("openai", "https://api.groq.com/openai/v1", "llama-3.3-70b-versatile", True),
    "deepseek": ("openai", "https://api.deepseek.com/v1", "deepseek-chat", True),
    "ollama": ("openai", "http://localhost:11434/v1", "llama3.2", False),
    "custom": ("openai", "", "", True),
    "anthropic": ("anthropic", "https://api.anthropic.com", "claude-sonnet-5-5", True),
}


def _load_dotenv() -> None:
    f = ROOT / ".env"
    if not f.exists():
        return
    for line in f.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


@dataclass(frozen=True)
class Config:
    provider: str
    kind: str
    base_url: str
    model: str
    api_key: str
    needs_key: bool
    max_tokens: int
    temperature: Optional[float]
    history_limit: int
    app_password: str
    data_dir: Path
    host: str
    port: int

    def problem(self) -> Optional[str]:
        """Что не так с настройкой (None — всё в порядке)."""
        if self.needs_key and not self.api_key:
            return "Не задан API_KEY. Впиши ключ провайдера в файл .env и перезапусти сервер."
        if not self.base_url:
            return "Не задан BASE_URL (для PROVIDER=custom он обязателен)."
        if not self.model:
            return "Не задана MODEL (для PROVIDER=custom она обязательна)."
        return None

    @property
    def configured(self) -> bool:
        return self.problem() is None


def load() -> Config:
    _load_dotenv()
    provider = os.getenv("PROVIDER", "openai").strip().lower()
    if provider not in PRESETS:
        provider = "custom"
    kind, base, model, needs_key = PRESETS[provider]
    temp = os.getenv("TEMPERATURE", "").strip()
    data_dir = Path(os.getenv("DATA_DIR", "") or (ROOT / "data"))
    return Config(
        provider=provider,
        kind=kind,
        base_url=(os.getenv("BASE_URL", "").strip() or base).rstrip("/"),
        model=os.getenv("MODEL", "").strip() or model,
        api_key=os.getenv("API_KEY", "").strip(),
        needs_key=needs_key,
        max_tokens=int(os.getenv("MAX_TOKENS", "4096") or 4096),
        temperature=float(temp) if temp else None,
        history_limit=int(os.getenv("HISTORY_LIMIT", "40") or 40),
        app_password=os.getenv("APP_PASSWORD", "").strip(),
        data_dir=data_dir,
        host=os.getenv("HOST", "127.0.0.1").strip(),
        port=int(os.getenv("PORT", "8000") or 8000),
    )
