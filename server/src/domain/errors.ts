export interface ErrorIssue {
  path: string;
  message: string;
  keyword?: string;
}

export interface DomainErrorOptions {
  statusCode: number;
  code: string;
  message: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
  currentResourceVersion?: number;
  issues?: ErrorIssue[];
}

export class DomainError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly retryAfterSeconds?: number;
  readonly currentResourceVersion?: number;
  readonly issues: ErrorIssue[];

  constructor(options: DomainErrorOptions) {
    super(options.message);
    this.name = "DomainError";
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.retryable = options.retryable ?? false;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.currentResourceVersion = options.currentResourceVersion;
    this.issues = options.issues ?? [];
  }
}

export function notFound(resource: string): DomainError {
  return new DomainError({
    statusCode: 404,
    code: "NOT_FOUND",
    message: `${resource} was not found or is not available in this workspace.`,
  });
}

export function invalidRequest(message: string, issues: ErrorIssue[] = []): DomainError {
  return new DomainError({
    statusCode: 400,
    code: "VALIDATION_FAILED",
    message,
    issues,
  });
}

export function versionConflict(currentResourceVersion: number): DomainError {
  return new DomainError({
    statusCode: 409,
    code: "VERSION_CONFLICT",
    message: "The graph changed after this operation was prepared. Refresh and review the current version before retrying.",
    currentResourceVersion,
  });
}

export function idempotencyMismatch(): DomainError {
  return new DomainError({
    statusCode: 409,
    code: "IDEMPOTENCY_MISMATCH",
    message: "This idempotency key was already used for a different request.",
  });
}
