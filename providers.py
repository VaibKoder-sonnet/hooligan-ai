"""Подключение настоящей языковой модели. Провайдера меняют в .env (PROVIDER=...)."""
import json
from typing import AsyncIterator, List

import httpx

from config import Config


class ProviderError(Exception):
    pass


HINTS = {
    400: "Провайдер отклонил запрос (возможно, модель не поддерживает картинки или формат).",
    401: "Провайдер не принял API-ключ. Проверь API_KEY в .env.",
    403: "Доступ запрещён. Проверь ключ, регион и права на модель.",
    404: "Модель или адрес API не найдены. Проверь MODEL и BASE_URL.",
    429: "Лимит запросов или закончились деньги на счёте провайдера.",
}


def _http_error(status: int, body: str) -> ProviderError:
    msg = ""
    try:
        j = json.loads(body)
        e = j.get("error", j) if isinstance(j, dict) else j
        msg = e.get("message", "") if isinstance(e, dict) else str(e)
    except Exception:
        msg = body[:300]
    hint = HINTS.get(status, "Провайдер вернул ошибку.")
    return ProviderError(f"{hint} [{status}] {msg}".strip())


def _split_data_url(url: str):
    head, _, data = url.partition(",")
    media = head[5:].split(";")[0] or "image/jpeg"
    return media, data


def _openai_messages(system: str, messages: List[dict]) -> list:
    out = [{"role": "system", "content": system}]
    for m in messages:
        if m.get("images"):
            parts = [{"type": "text", "text": m["content"] or "Что на изображении?"}]
            for url in m["images"]:
                parts.append({"type": "image_url", "image_url": {"url": url}})
            out.append({"role": m["role"], "content": parts})
        else:
            out.append({"role": m["role"], "content": m["content"]})
    return out


def _anthropic_messages(messages: List[dict]) -> list:
    out = []
    for m in messages:
        if m.get("images"):
            parts = []
            for url in m["images"]:
                media, data = _split_data_url(url)
                parts.append({"type": "image", "source": {"type": "base64", "media_type": media, "data": data}})
            parts.append({"type": "text", "text": m["content"] or "Что на изображении?"})
            out.append({"role": m["role"], "content": parts})
        else:
            out.append({"role": m["role"], "content": m["content"]})
    return out


async def _stream_openai(client: httpx.AsyncClient, cfg: Config, system: str, messages: List[dict]):
    payload = {"model": cfg.model, "stream": True, "messages": _openai_messages(system, messages)}
    if cfg.temperature is not None:
        payload["temperature"] = cfg.temperature
    headers = {"Content-Type": "application/json"}
    if cfg.api_key:
        headers["Authorization"] = f"Bearer {cfg.api_key}"
    async with client.stream("POST", cfg.base_url + "/chat/completions", json=payload, headers=headers) as r:
        if r.status_code >= 400:
            raise _http_error(r.status_code, (await r.aread()).decode("utf-8", "replace"))
        async for line in r.aiter_lines():
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if data == "[DONE]":
                break
            try:
                obj = json.loads(data)
            except ValueError:
                continue
            if obj.get("error"):
                raise ProviderError(str(obj["error"].get("message", obj["error"])))
            choices = obj.get("choices") or []
            if choices:
                text = (choices[0].get("delta") or {}).get("content")
                if text:
                    yield text


async def _stream_anthropic(client: httpx.AsyncClient, cfg: Config, system: str, messages: List[dict]):
    payload = {
        "model": cfg.model,
        "max_tokens": cfg.max_tokens,
        "stream": True,
        "system": system,
        "messages": _anthropic_messages(messages),
    }
    if cfg.temperature is not None:
        payload["temperature"] = cfg.temperature
    headers = {
        "Content-Type": "application/json",
        "x-api-key": cfg.api_key,
        "anthropic-version": "2023-06-01",
    }
    async with client.stream("POST", cfg.base_url + "/v1/messages", json=payload, headers=headers) as r:
        if r.status_code >= 400:
            raise _http_error(r.status_code, (await r.aread()).decode("utf-8", "replace"))
        async for line in r.aiter_lines():
            if not line.startswith("data:"):
                continue
            try:
                obj = json.loads(line[5:].strip())
            except ValueError:
                continue
            kind = obj.get("type")
            if kind == "content_block_delta":
                d = obj.get("delta") or {}
                if d.get("type") == "text_delta" and d.get("text"):
                    yield d["text"]
            elif kind == "error":
                raise ProviderError(str((obj.get("error") or {}).get("message", "Ошибка провайдера")))
            elif kind == "message_stop":
                break


def _clean(messages: List[dict]) -> List[dict]:
    """Убирает пустые сообщения и обрезает историю так, чтобы она начиналась с user."""
    msgs = [m for m in messages if (m["content"] or "").strip() or m.get("images")]
    while msgs and msgs[0]["role"] != "user":
        msgs.pop(0)
    return msgs


async def stream_chat(
    client: httpx.AsyncClient, cfg: Config, system: str, messages: List[dict]
) -> AsyncIterator[str]:
    msgs = _clean(messages)
    if not msgs:
        raise ProviderError("Нечего отправлять модели.")
    impl = _stream_anthropic if cfg.kind == "anthropic" else _stream_openai
    try:
        async for piece in impl(client, cfg, system, msgs):
            yield piece
    except httpx.ConnectError:
        raise ProviderError(f"Не удалось подключиться к провайдеру ({cfg.base_url}). Проверь интернет и BASE_URL.")
    except httpx.TimeoutException:
        raise ProviderError("Провайдер слишком долго не отвечает. Попробуй ещё раз.")
    except httpx.HTTPError as e:
        raise ProviderError(f"Сетевая ошибка: {e.__class__.__name__}")
