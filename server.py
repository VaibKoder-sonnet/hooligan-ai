"""ХУЛИГАН AI — backend на FastAPI."""
import hmac
import json
import re
import time
from urllib.parse import unquote
from contextlib import asynccontextmanager
from typing import List, Optional

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

import config
import db as dbmod
import persona
import providers

cfg = config.load()
db = dbmod.DB(cfg.data_dir / "hooligan.db")
ROOT = config.ROOT
# отдаём только эти файлы (плоская структура проекта, без папок)
STATIC_FILES = {"app.js", "md.js", "style.css", "manifest.json", "icon.svg"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.client = httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=15.0))
    yield
    await app.state.client.aclose()


app = FastAPI(title="ХУЛИГАН AI", lifespan=lifespan)


_FAILS: dict = {}


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:  # последний адрес добавляет прокси хостинга — ему можно верить
        return fwd.split(",")[-1].strip()
    return request.client.host if request.client else "?"


def require_auth(request: Request) -> None:
    if not cfg.app_password:
        return
    ip, now = _client_ip(request), time.time()
    fails = [t for t in _FAILS.get(ip, []) if now - t < 300]
    if len(fails) >= 10:
        _FAILS[ip] = fails
        raise HTTPException(429, "Слишком много неверных попыток. Подожди 5 минут.")
    given = unquote(request.headers.get("x-access-key", ""))
    if not hmac.compare_digest(given.encode(), cfg.app_password.encode()):
        fails.append(now)
        _FAILS[ip] = fails
        raise HTTPException(401, "Нужен пароль доступа")


# ---------- модели запросов ----------
class Persona(BaseModel):
    humor: int = Field(70, ge=0, le=100)
    sarcasm: int = Field(60, ge=0, le=100)
    profanity: int = Field(30, ge=0, le=100)
    intelligence: int = Field(80, ge=0, le=100)
    friendliness: int = Field(50, ge=0, le=100)
    verbosity: str = Field("normal", pattern="^(brief|normal|detailed)$")
    custom: str = Field("", max_length=1000)


class StreamReq(BaseModel):
    content: str = Field("", max_length=80000)
    images: List[str] = Field(default_factory=list, max_length=4)
    regenerate: bool = False
    persona: Persona = Persona()


# ---------- служебное ----------
@app.get("/api/config")
async def get_config():
    return {
        "configured": cfg.configured,
        "problem": cfg.problem(),
        "provider": cfg.provider,
        "model": cfg.model,
        "needs_password": bool(cfg.app_password),
    }


@app.get("/api/chats", dependencies=[Depends(require_auth)])
async def list_chats():
    return db.list_chats()


@app.post("/api/chats", dependencies=[Depends(require_auth)])
async def create_chat():
    return db.create_chat()


@app.delete("/api/chats", dependencies=[Depends(require_auth)])
async def delete_all_chats():
    db.delete_all()
    return {"ok": True}


@app.delete("/api/chats/{chat_id}", dependencies=[Depends(require_auth)])
async def delete_chat(chat_id: str):
    if not db.delete_chat(chat_id):
        raise HTTPException(404, "Чат не найден")
    return {"ok": True}


@app.get("/api/chats/{chat_id}/messages", dependencies=[Depends(require_auth)])
async def get_messages(chat_id: str):
    if not db.get_chat(chat_id):
        raise HTTPException(404, "Чат не найден")
    return db.get_messages(chat_id)


# ---------- генерация ----------
def _sse(obj: dict) -> str:
    return "data: " + json.dumps(obj, ensure_ascii=False) + "\n\n"


def _title_from(text: str) -> str:
    t = re.sub(r"\s+", " ", text).strip()
    if not t:
        return "Изображение"
    return t[:40] + ("…" if len(t) > 40 else "")


def _history_for_model(rows: List[dict]) -> List[dict]:
    """Картинки отправляем только из последних 3 сообщений, чтобы не раздувать запрос."""
    keep = {r["id"] for r in [r for r in rows if r["images"]][-3:]}
    return [
        {"role": r["role"], "content": r["content"], "images": r["images"] if r["id"] in keep else []}
        for r in rows
    ]


@app.post("/api/chats/{chat_id}/stream", dependencies=[Depends(require_auth)])
async def stream(chat_id: str, req: StreamReq, request: Request):
    chat = db.get_chat(chat_id)
    if not chat:
        raise HTTPException(404, "Чат не найден")
    problem = cfg.problem()
    if problem:
        raise HTTPException(503, problem)

    if req.regenerate:
        db.pop_last_assistant(chat_id)
        rows = db.get_messages(chat_id)
        if not rows or rows[-1]["role"] != "user":
            raise HTTPException(400, "Нечего повторять")
    else:
        text = req.content.strip()
        if not text and not req.images:
            raise HTTPException(400, "Пустое сообщение")
        for img in req.images:
            if not img.startswith("data:image/") or len(img) > 8_000_000:
                raise HTTPException(400, "Неверное изображение")
        db.add_message(chat_id, "user", text, req.images)
        if chat["title"] == dbmod.DEFAULT_TITLE:
            db.set_title(chat_id, _title_from(text))

    history = _history_for_model(db.get_messages(chat_id, cfg.history_limit))
    system = persona.build_system_prompt(req.persona.model_dump(), cfg.provider, cfg.model)
    client: httpx.AsyncClient = request.app.state.client

    async def gen():
        buf: List[str] = []
        msg_id: Optional[int] = None
        try:
            try:
                async for piece in providers.stream_chat(client, cfg, system, history):
                    buf.append(piece)
                    yield _sse({"t": "delta", "text": piece})
            except providers.ProviderError as e:
                yield _sse({"t": "error", "message": str(e)})
        finally:
            # сработает и при нормальном конце, и когда пользователь нажал «Стоп»:
            # то, что успело сгенерироваться, сохраняется в историю
            text = "".join(buf)
            if text.strip():
                msg_id = db.add_message(chat_id, "assistant", text)
        yield _sse({"t": "done", "id": msg_id})

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ---------- интерфейс ----------
@app.get("/")
async def index():
    return FileResponse(ROOT / "index.html", headers={"Cache-Control": "no-cache"})


@app.get("/static/{name}")
async def static_file(name: str):
    if name not in STATIC_FILES:
        raise HTTPException(404, "Не найдено")
    return FileResponse(ROOT / name, headers={"Cache-Control": "no-cache"})


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    return JSONResponse({"detail": "Внутренняя ошибка сервера"}, status_code=500)
