// Cinewood Duels — shared response helpers

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

function error(status, message, extra) {
  return json({ error: message, ...(extra || {}) }, status);
}

// Wraps a route handler so every route gets consistent error -> HTTP-status
// mapping instead of each one hand-rolling try/catch:
//   err.status set (e.g. by requireAuth's 401)         -> that status
//   err.code === 'FAILED_PRECONDITION'                  -> 409 (idempotent conflict)
//   err.code === 'FORBIDDEN'                             -> 403
//   err.code === 'NOT_FOUND'                             -> 404
//   err.code === 'VALIDATION'                            -> 422
//   anything else                                        -> 500, logged
function withErrorHandling(handler) {
  return async (request, env, ctx) => {
    try {
      return await handler(request, env, ctx);
    } catch (err) {
      if (err.status) return error(err.status, err.message);
      if (err.code === 'FAILED_PRECONDITION') return error(409, err.message || 'already done');
      if (err.code === 'FORBIDDEN') return error(403, err.message || 'not allowed');
      if (err.code === 'NOT_FOUND') return error(404, err.message || 'not found');
      if (err.code === 'VALIDATION') return error(422, err.message || 'invalid request');
      console.error('Unhandled Duels worker error:', err.stack || err.message);
      return error(500, 'internal error');
    }
  };
}

function forbidden(message) { return Object.assign(new Error(message), { code: 'FORBIDDEN' }); }
function notFound(message) { return Object.assign(new Error(message), { code: 'NOT_FOUND' }); }
function validation(message) { return Object.assign(new Error(message), { code: 'VALIDATION' }); }

export { json, error, withErrorHandling, forbidden, notFound, validation };
