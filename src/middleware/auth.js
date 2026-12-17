const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

function issueAccessToken(user) {
  const jti = crypto.randomUUID();
  const payload = {
    sub: String(user.id),
    role: user.role,
    email: user.email,
    jti
  };
  const token = jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
    issuer: 'campuspulse-api',
    audience: 'campuspulse-client'
  });
  const decoded = jwt.decode(token);
  return { token, jti, exp: decoded.exp, iat: decoded.iat };
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  if (req.cookies && req.cookies.access_token) {
    return req.cookies.access_token;
  }
  return null;
}

function verifyRequestToken(db, token) {
  let decoded;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET, {
      issuer: 'campuspulse-api',
      audience: 'campuspulse-client'
    });
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Your session has expired. Please sign in again.');
    }
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid authentication token.');
  }

  const revoked = db.prepare('SELECT 1 FROM revoked_tokens WHERE jti = ?').get(decoded.jti);
  if (revoked) {
    throw new AppError(401, 'TOKEN_REVOKED', 'This session has been signed out. Please sign in again.');
  }

  const user = db.prepare(`
    SELECT id, name, email, role, department, student_id, is_active, token_valid_after, last_login_at, created_at
    FROM users WHERE id = ?
  `).get(Number(decoded.sub));

  if (!user) {
    throw new AppError(401, 'USER_NOT_FOUND', 'Authenticated user no longer exists.');
  }
  if (!user.is_active) {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended by an administrator.');
  }
  if (decoded.iat < user.token_valid_after) {
    throw new AppError(401, 'SESSION_INVALIDATED', 'Your session was invalidated. Please sign in again.');
  }

  return { user, tokenMeta: decoded };
}

function createAuthMiddleware(db) {
  function authenticate(req, _res, next) {
    try {
      const token = extractToken(req);
      if (!token) {
        throw new AppError(401, 'AUTH_REQUIRED', 'Authentication required. Please sign in.');
      }
      const { user, tokenMeta } = verifyRequestToken(db, token);
      req.user = user;
      req.tokenMeta = tokenMeta;
      next();
    } catch (err) {
      next(err);
    }
  }

  function optionalAuth(req, _res, next) {
    const token = extractToken(req);
    if (!token) {
      req.user = null;
      return next();
    }
    try {
      const { user, tokenMeta } = verifyRequestToken(db, token);
      req.user = user;
      req.tokenMeta = tokenMeta;
    } catch {
      req.user = null;
    }
    return next();
  }

  function requireRole(...allowedRoles) {
    return (req, _res, next) => {
      if (!req.user) {
        return next(new AppError(401, 'AUTH_REQUIRED', 'Authentication required.'));
      }
      if (!allowedRoles.includes(req.user.role)) {
        return next(
          new AppError(
            403,
            'FORBIDDEN',
            `Access denied. Required role: ${allowedRoles.join(' or ')}.`
          )
        );
      }
      return next();
    };
  }

  return {
    authenticate,
    optionalAuth,
    requireRole
  };
}

function setAuthCookie(res, token) {
  res.cookie('access_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    maxAge: 2 * 60 * 60 * 1000,
    path: '/'
  });
}

function clearAuthCookie(res) {
  res.clearCookie('access_token', {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/'
  });
}

module.exports = {
  issueAccessToken,
  createAuthMiddleware,
  setAuthCookie,
  clearAuthCookie
};
