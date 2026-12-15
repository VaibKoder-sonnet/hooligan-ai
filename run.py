"""Запуск ХУЛИГАН AI:  python run.py"""
import os
import sys

import uvicorn

from server import cfg


def main() -> None:
    open_host = cfg.host not in ("127.0.0.1", "localhost", "::1")
    if open_host and not cfg.app_password and os.getenv("ALLOW_OPEN") != "1":
        print("ОШИБКА: сервер открыт наружу (HOST=" + cfg.host + "), но не задан APP_PASSWORD.")
        print("Без пароля любой, кто найдёт адрес, сможет тратить твой API-ключ.")
        print("Задай переменную APP_PASSWORD (любой длинный пароль) и запусти снова.")
        sys.exit(1)
    print("=" * 56)
    print(" ХУЛИГАН AI")
    print(f" провайдер: {cfg.provider} | модель: {cfg.model or '—'}")
    if cfg.problem():
        print(f" ВНИМАНИЕ: {cfg.problem()}")
    print(f" доступ по паролю: {'включён' if cfg.app_password else 'выключен'}")
    print(f" адрес: http://{'localhost' if cfg.host in ('127.0.0.1', '0.0.0.0') else cfg.host}:{cfg.port}")
    print("=" * 56)
    uvicorn.run("server:app", host=cfg.host, port=cfg.port, log_level="warning")


if __name__ == "__main__":
    main()
