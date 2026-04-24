from __future__ import annotations

import json
import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any, Literal

from ..config import get_settings

ClientLogChannel = Literal["debug", "ui-runtime"]
ClientLogLevel = Literal["debug", "info", "warn", "error"]

_LOG_FORMAT = "[%(asctime)s] [%(levelname)s] %(name)s %(message)s"
_DATE_FORMAT = "%Y-%m-%dT%H:%M:%S%z"
_MAX_BYTES = 5 * 1024 * 1024
_BACKUP_COUNT = 3
_CONFIGURED = False


def _is_same_file_handler(handler: logging.Handler, path: Path) -> bool:
    return getattr(handler, "baseFilename", None) == str(path)


def _ensure_file_handler(logger: logging.Logger, path: Path) -> None:
    if any(_is_same_file_handler(handler, path) for handler in logger.handlers):
        return

    handler = RotatingFileHandler(
        path,
        maxBytes=_MAX_BYTES,
        backupCount=_BACKUP_COUNT,
        encoding="utf-8",
    )
    handler.setFormatter(logging.Formatter(_LOG_FORMAT, _DATE_FORMAT))
    logger.addHandler(handler)


def _ensure_stream_handler(logger: logging.Logger) -> None:
    for handler in logger.handlers:
        if isinstance(handler, logging.StreamHandler) and not hasattr(
            handler, "baseFilename"
        ):
            return

    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter(_LOG_FORMAT, _DATE_FORMAT))
    logger.addHandler(handler)


def configure_logging() -> None:
    global _CONFIGURED
    if _CONFIGURED:
        return

    settings = get_settings()
    debug_log_path = settings.logs_dir / "debug.log"
    ui_runtime_log_path = settings.logs_dir / "ui-runtime.log"

    root_logger = logging.getLogger()
    root_logger.setLevel(logging.INFO)
    _ensure_stream_handler(root_logger)
    _ensure_file_handler(root_logger, debug_log_path)

    for logger_name in ("uvicorn.error", "uvicorn.access"):
        logger = logging.getLogger(logger_name)
        logger.setLevel(logging.INFO)
        _ensure_file_handler(logger, debug_log_path)

    client_debug_logger = logging.getLogger("app.client.debug")
    client_debug_logger.setLevel(logging.INFO)
    client_debug_logger.propagate = False
    _ensure_file_handler(client_debug_logger, debug_log_path)

    client_ui_logger = logging.getLogger("app.client.ui_runtime")
    client_ui_logger.setLevel(logging.INFO)
    client_ui_logger.propagate = False
    _ensure_file_handler(client_ui_logger, ui_runtime_log_path)

    _CONFIGURED = True
    logging.getLogger(__name__).info("logging configured")


def _serialize_payload(payload: dict[str, Any]) -> str:
    return json.dumps(payload, default=_stringify_value, ensure_ascii=True)


def _stringify_value(value: Any) -> str:
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return repr(value)


def _level_to_number(level: ClientLogLevel) -> int:
    return {
        "debug": logging.DEBUG,
        "info": logging.INFO,
        "warn": logging.WARNING,
        "error": logging.ERROR,
    }[level]


def write_client_log(
    *,
    channel: ClientLogChannel,
    event: str,
    level: ClientLogLevel,
    client_timestamp: str | None,
    details: Any,
    location: Any,
    session_id: str | None,
    user_agent: str | None,
) -> None:
    configure_logging()

    payload = {
        "source": "client",
        "event": event,
        "clientTimestamp": client_timestamp,
        "details": details,
        "location": location,
        "sessionId": session_id,
        "userAgent": user_agent,
    }

    logger_name = (
        "app.client.ui_runtime" if channel == "ui-runtime" else "app.client.debug"
    )
    logger = logging.getLogger(logger_name)
    logger.log(_level_to_number(level), "%s %s", event, _serialize_payload(payload))