class AppError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }
}

function sendSuccess(res, statusCode, data, meta = undefined) {
  const payload = { success: true, data };
  if (meta !== undefined) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}

function sendError(res, statusCode, code, message, details = null) {
  const error = { code, message };
  if (details !== null && details !== undefined) {
    error.details = details;
  }
  return res.status(statusCode).json({ success: false, error });
}

function parsePositiveIntId(rawId, label = 'Resource ID') {
  const str = String(rawId || '').trim();
  if (!/^\d+$/.test(str)) {
    throw new AppError(400, 'INVALID_ID', `${label} must be a valid positive integer.`);
  }
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new AppError(400, 'INVALID_ID', `${label} is out of valid range.`);
  }
  return num;
}

module.exports = {
  AppError,
  sendSuccess,
  sendError,
  parsePositiveIntId
};
