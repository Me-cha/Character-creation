const SENSITIVE_KEY_PATTERN =
  /(^|[_-])(api[_-]?key|authorization|token|secret|password|credential|credentials)([_-]|$)/i;
const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 25;
const MAX_OBJECT_KEYS = 50;
const MAX_STRING_LENGTH = 4000;

function createRedactedValue(value: unknown): string {
  if (typeof value === "string") {
    return `[REDACTED len=${value.length}]`;
  }

  return "[REDACTED]";
}

function sanitizeString(value: string): string | Record<string, unknown> {
  if (/^Bearer\s+/i.test(value)) {
    return `[REDACTED bearer-token len=${value.length}]`;
  }

  const dataUrlMatch = value.match(/^data:([^;]+);base64,(.+)$/);

  if (dataUrlMatch) {
    return {
      type: "data-url",
      mimeType: dataUrlMatch[1],
      length: value.length,
      base64Length: dataUrlMatch[2].length,
      preview: `${value.slice(0, 48)}...`,
    };
  }

  if (value.length > MAX_STRING_LENGTH) {
    return {
      type: "truncated-string",
      length: value.length,
      previewStart: value.slice(0, 512),
      previewEnd: value.slice(-128),
    };
  }

  return value;
}

function sanitizeError(
  error: Error,
  depth: number,
  seen: WeakSet<object>,
): Record<string, unknown> {
  const errorRecord = error as unknown as Record<string, unknown>;
  const result: Record<string, unknown> = {
    name: error.name,
    message: error.message,
    stack: error.stack,
  };

  for (const key of Object.keys(errorRecord)) {
    result[key] = sanitizeForLogInternal(
      errorRecord[key],
      depth + 1,
      seen,
      key,
    );
  }

  return result;
}

function sanitizeForLogInternal(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
  parentKey?: string,
): unknown {
  if (
    value == null ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (parentKey && SENSITIVE_KEY_PATTERN.test(parentKey)) {
    return createRedactedValue(value);
  }

  if (typeof value === "string") {
    return sanitizeString(value);
  }

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (typeof value === "function") {
    return `[Function ${value.name || "anonymous"}]`;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof URL) {
    return value.toString();
  }

  if (value instanceof Error) {
    return sanitizeError(value, depth, seen);
  }

  if (depth >= MAX_DEPTH) {
    return `[MaxDepth:${parentKey || "value"}]`;
  }

  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeForLogInternal(item, depth + 1, seen));

    if (value.length > MAX_ARRAY_ITEMS) {
      items.push(`[Truncated ${value.length - MAX_ARRAY_ITEMS} more items]`);
    }

    return items;
  }

  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }

    seen.add(value);

    const entries = Object.entries(value).slice(0, MAX_OBJECT_KEYS);
    const result: Record<string, unknown> = {};

    for (const [key, nestedValue] of entries) {
      result[key] = sanitizeForLogInternal(nestedValue, depth + 1, seen, key);
    }

    const totalKeys = Object.keys(value).length;

    if (totalKeys > MAX_OBJECT_KEYS) {
      result.__truncatedKeys = totalKeys - MAX_OBJECT_KEYS;
    }

    seen.delete(value);
    return result;
  }

  return String(value);
}

export function sanitizeForLog(value: unknown): unknown {
  return sanitizeForLogInternal(value, 0, new WeakSet<object>());
}
