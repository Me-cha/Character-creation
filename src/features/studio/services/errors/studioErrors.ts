export class StudioError extends Error {
  readonly code: string;
  override readonly cause?: unknown;

  constructor(code: string, message: string, cause?: unknown) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.cause = cause;
  }
}

export class StudioConfigurationError extends StudioError {
  constructor(message: string, cause?: unknown) {
    super("studio/configuration", message, cause);
  }
}

export class StudioValidationError extends StudioError {
  constructor(message: string, cause?: unknown) {
    super("studio/validation", message, cause);
  }
}

export class StudioProviderError extends StudioError {
  constructor(message: string, cause?: unknown) {
    super("studio/provider", message, cause);
  }
}

export class StudioPersistenceError extends StudioError {
  constructor(message: string, cause?: unknown) {
    super("studio/persistence", message, cause);
  }
}
