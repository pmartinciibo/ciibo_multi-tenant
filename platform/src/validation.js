import { validationError } from './errors.js';

// Validates req.body, req.query or req.params against a Zod schema and stores the result on req.valid.
export function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) throw validationError(result.error);
    req.valid = { ...(req.valid || {}), [source]: result.data };
    next();
  };
}

export function parseOrThrow(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw validationError(result.error);
  return result.data;
}
