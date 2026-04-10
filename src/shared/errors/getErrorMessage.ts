function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getTrimmedString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function formatValidationDetail(detail: unknown): string | undefined {
  if (typeof detail === "string" && detail.trim()) {
    return detail.trim();
  }

  if (!Array.isArray(detail)) {
    return undefined;
  }

  const messages = detail
    .map((entry) => {
      if (typeof entry === "string" && entry.trim()) {
        return entry.trim();
      }

      if (!isRecord(entry)) {
        return undefined;
      }

      const message = getTrimmedString(entry.msg);
      if (!message) {
        return undefined;
      }

      const location = Array.isArray(entry.loc)
        ? entry.loc
            .map((segment) =>
              typeof segment === "string" || typeof segment === "number"
                ? String(segment)
                : "",
            )
            .filter(Boolean)
            .join(".")
        : "";

      if (!location || location === "body") {
        return message;
      }

      return `${location}: ${message}`;
    })
    .filter((message): message is string => Boolean(message));

  return messages.length > 0 ? messages.join("\n") : undefined;
}

export function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "string" && error.trim()) {
    return error.trim();
  }

  if (!isRecord(error)) {
    return fallback;
  }

  const body = isRecord(error.body) ? error.body : undefined;
  const detailMessage = formatValidationDetail(body?.detail);
  const parts = [
    getTrimmedString(error.message),
    getTrimmedString(body?.message),
    detailMessage,
    getTrimmedString(error.reason),
    getTrimmedString(body?.reason),
  ].filter((part): part is string => Boolean(part));

  const uniqueParts = parts.filter(
    (part, index) => parts.indexOf(part) === index,
  );

  const requestId = getTrimmedString(error.requestId);

  if (requestId) {
    uniqueParts.push(`Request ID: ${requestId}`);
  }

  return uniqueParts.length > 0 ? uniqueParts.join("\n") : fallback;
}
