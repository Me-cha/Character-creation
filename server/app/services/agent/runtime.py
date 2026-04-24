"""$ref resolver + step executor used by the agent loop.

Split from ``loop.py`` so the deterministic glue can be tested without any
LLM in the mix.
"""

from __future__ import annotations

import re
from typing import Any

from .schemas import AgentStep, AgentStepState


_REF_PATTERN = re.compile(r"\$ref\{([^}]+)\}")


def resolve_refs(
    value: Any,
    states: dict[str, AgentStepState],
) -> Any:
    """Recursively substitute ``$ref{step_id.path.to.value}`` tokens.

    Path grammar (kept small on purpose):
      - ``step_id.result.foo.bar``
      - ``step_id.artifacts[0].url``
      - ``step_id.artifacts[*].url``  -> returns a list
      - ``step_id.result.picks[*].imageUrl``

    Missing paths raise ``RefResolutionError`` so the caller can surface a
    structured error back to the model.
    """

    if isinstance(value, str):
        match = _REF_PATTERN.fullmatch(value.strip())
        if match:
            return _lookup(match.group(1), states)
        # Inline substitution when the ref is embedded in text.
        return _REF_PATTERN.sub(
            lambda m: _stringify(_lookup(m.group(1), states)),
            value,
        )
    if isinstance(value, list):
        return [resolve_refs(item, states) for item in value]
    if isinstance(value, dict):
        return {k: resolve_refs(v, states) for k, v in value.items()}
    return value


class RefResolutionError(Exception):
    pass


def _lookup(path: str, states: dict[str, AgentStepState]) -> Any:
    parts = _split_path(path)
    if not parts:
        raise RefResolutionError(f"Empty $ref path: {path!r}")

    step_id, *rest = parts
    state = states.get(step_id)
    if state is None:
        raise RefResolutionError(f"$ref references unknown step '{step_id}'")

    # Build the rooted value from the step state.
    root: dict[str, Any] = {
        "result": state.result or {},
        "artifacts": [a.model_dump() for a in state.artifacts],
        "status": state.status,
    }

    current: Any = root
    for part in rest:
        current = _descend(current, part, path)
    return current


def _descend(current: Any, part: str | dict[str, Any], path: str) -> Any:
    if isinstance(part, dict) and part.get("type") == "index":
        if not isinstance(current, list):
            raise RefResolutionError(f"$ref {path!r}: expected list at '{part['raw']}'")
        idx = part["value"]
        if idx == "*":
            return list(current)
        try:
            return current[idx]
        except IndexError as exc:
            raise RefResolutionError(
                f"$ref {path!r}: index {idx} out of range"
            ) from exc
    # attr lookup
    if isinstance(current, list):
        # attribute lookup after an unbounded index expansion ("*")
        return [_descend(item, part, path) for item in current]
    if isinstance(current, dict):
        if part not in current:
            raise RefResolutionError(f"$ref {path!r}: missing key '{part}'")
        return current[part]
    raise RefResolutionError(
        f"$ref {path!r}: cannot descend into {type(current).__name__}"
    )


def _split_path(path: str) -> list[Any]:
    """Parse ``a.b[0].c[*].d`` into tokens the resolver can walk."""

    tokens: list[Any] = []
    buf = ""
    i = 0
    while i < len(path):
        ch = path[i]
        if ch == ".":
            if buf:
                tokens.append(buf)
                buf = ""
            i += 1
            continue
        if ch == "[":
            if buf:
                tokens.append(buf)
                buf = ""
            end = path.find("]", i)
            if end == -1:
                raise RefResolutionError(f"Unterminated index in {path!r}")
            raw = path[i + 1 : end]
            value: Any = raw
            if raw == "*":
                value = "*"
            else:
                try:
                    value = int(raw)
                except ValueError as exc:
                    raise RefResolutionError(
                        f"Non-integer index '{raw}' in {path!r}"
                    ) from exc
            tokens.append({"type": "index", "value": value, "raw": raw})
            i = end + 1
            continue
        buf += ch
        i += 1
    if buf:
        tokens.append(buf)
    return tokens


def _stringify(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (str, int, float, bool)):
        return str(value)
    import json

    return json.dumps(value, default=str)


def derive_dependencies(step: AgentStep) -> list[str]:
    """Discover implicit deps by scanning ``args`` for $ref tokens."""

    found: set[str] = set(step.dependsOn)

    def walk(value: Any) -> None:
        if isinstance(value, str):
            for match in _REF_PATTERN.finditer(value):
                head = match.group(1).split(".", 1)[0].split("[", 1)[0]
                if head:
                    found.add(head)
        elif isinstance(value, list):
            for item in value:
                walk(item)
        elif isinstance(value, dict):
            for item in value.values():
                walk(item)

    walk(step.args)
    return sorted(found)
