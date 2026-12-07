export class AppError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.expose = true;
  }
}

export const badRequest = (message, code = 'BadRequest', fields) => new AppError(400, code, message, fields);
export const unauthorized = (message = 'Sign in to continue.', code = 'Unauthorized') => new AppError(401, code, message);
export const forbidden = (message = 'You do not have access to this.', code = 'Forbidden') => new AppError(403, code, message);
export const notFound = (message = 'Not found.', code = 'NotFound') => new AppError(404, code, message);
export const conflict = (message, code = 'Conflict') => new AppError(409, code, message);
export const tooManyRequests = (message, code = 'TooManyRequests') => new AppError(429, code, message);

export const SUSPENDED_MESSAGE =
  'Your account has been suspended. If a payment is required, please contact the administrator at payments@ciibo.com.';

export function validationError(zodError) {
  const fields = zodError.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
  return badRequest('Some fields are not valid.', 'ValidationFailed', fields);
}

export function errorBody(error, requestId) {
  const body = { error: { code: error.code, message: error.message, requestId } };
  if (error.fields) body.error.fields = error.fields;
  return body;
}

// Converts anything thrown into an AppError. Unknown errors become a generic 500.
export function toAppError(error) {
  if (error instanceof AppError) return error;
  if (error && error.type === 'entity.too.large') return new AppError(413, 'TooLarge', 'The request is too large.');
  if (error && error.type === 'entity.parse.failed') return badRequest('The request body is not valid JSON.', 'InvalidJson');
  if (error && error.code === 'LIMIT_FILE_SIZE') return new AppError(413, 'TooLarge', 'The file is too large.');
  if (error && error.status === 404) return notFound();
  // Applications throw their own errors with status, code and message; 4xx ones are shown as given.
  if (error && Number.isInteger(error.status) && error.status >= 400 && error.status < 500 && (error.expose || typeof error.code === 'string')) {
    return new AppError(error.status, typeof error.code === 'string' ? error.code : 'BadRequest', error.message, error.fields);
  }
  return new AppError(500, 'ServerError', 'Something went wrong. Quote the request ID if you contact support.');
}
