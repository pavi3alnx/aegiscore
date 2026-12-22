import type { ErrorRequestHandler } from "express";
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const status =
    error instanceof ApiError
      ? error.status
      : error?.type === "entity.parse.failed"
        ? 400
        : error?.type === "entity.too.large"
          ? 413
          : 500;
  res
    .status(status)
    .json({
      error: {
        code:
          error instanceof ApiError
            ? error.code
            : status === 400
              ? "INVALID_JSON"
              : status === 413
                ? "BODY_TOO_LARGE"
                : "INTERNAL_ERROR",
        message:
          error instanceof ApiError
            ? error.message
            : status === 500
              ? "An internal error occurred"
              : "Invalid request body",
      },
    });
};
