const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const env = require('../config/env');
const { AppError, sendSuccess } = require('../utils/errors');
const { recordAudit, createNotification } = require('../utils/audit');
const { validateBody } = require('../middleware/validate');
const { issueAccessToken, setAuthCookie, clearAuthCookie } = require('../middleware/auth');

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(72, 'Password must not exceed 72 characters.')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter.')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter.')
  .regex(/[0-9]/, 'Password must include at least one number.')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character.');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(80),
  email: z.string().trim().email('Please enter a valid college email address.').max(120).toLowerCase(),
  password: passwordSchema,
  department: z.string().trim().min(2).max(60).optional().default('Computer Science'),
  studentId: z.string().trim().max(30).optional().nullable()
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  password: z.string().min(1, 'Password is required.')
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  department: z.string().trim().min(2).max(60),
  studentId: z.string().trim().max(30).optional().nullable()
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: passwordSchema
});

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
    studentId: user.student_id || null,
    isActive: Boolean(user.is_active),
    lastLoginAt: user.last_login_at || null,
    createdAt: user.created_at
  };
}

function createAuthRouter(db, authMiddleware, authLimiter) {
  const router = express.Router();
  const { authenticate } = authMiddleware;

  const limitMiddleware = authLimiter || ((_req, _res, next) => next());

  // POST /api/auth/register — Student signup
  router.post('/register', limitMiddleware, validateBody(registerSchema), async (req, res, next) => {
    try {
      const { name, email, password, department, studentId } = req.validatedBody;
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
      }

      const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
      const generatedStudentId = studentId || `STU${new Date().getFullYear()}${Math.floor(100 + Math.random() * 900)}`;

      const result = db.prepare(`
        INSERT INTO users (name, email, password_hash, role, department, student_id, last_login_at)
        VALUES (?, ?, ?, 'student', ?, ?, datetime('now'))
      `).run(name, email, passwordHash, department, generatedStudentId);

      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
      const { token, exp } = issueAccessToken(user);
      setAuthCookie(res, token);

      createNotification(db, {
        userId: user.id,
        title: 'Welcome to CampusPulse!',
        message: 'Your student account is active. Browse upcoming campus events and reserve your seat.',
        type: 'success'
      });

      recordAudit(db, {
        userId: user.id,
        actorEmail: user.email,
        action: 'USER_SIGNUP',
        resource: `user:${user.id}`,
        details: { role: user.role, department: user.department },
        ipAddress: req.ip
      });

      return sendSuccess(res, 201, {
        user: sanitizeUser(user),
        token,
        expiresAt: new Date(exp * 1000).toISOString()
      });
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/auth/login — Sign in (all roles)
  router.post('/login', limitMiddleware, validateBody(loginSchema), async (req, res, next) => {
    try {
      const { email, password } = req.validatedBody;
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);

      if (!user) {
        recordAudit(db, {
          actorEmail: email,
          action: 'LOGIN_FAILED',
          resource: 'auth',
          details: 'Unknown email',
          ipAddress: req.ip
        });
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }

      if (!user.is_active) {
        recordAudit(db, {
          userId: user.id,
          actorEmail: email,
          action: 'LOGIN_BLOCKED_SUSPENDED',
          resource: `user:${user.id}`,
          ipAddress: req.ip
        });
        throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended by an administrator.');
      }

      if (user.locked_until && new Date(user.locked_until) > new Date()) {
        const minsLeft = Math.ceil((new Date(user.locked_until) - Date.now()) / 60000);
        throw new AppError(
          423,
          'ACCOUNT_LOCKED',
          `Account temporarily locked due to repeated failed sign-ins. Try again in ${minsLeft} minute(s).`
        );
      }

      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        const attempts = user.failed_login_attempts + 1;
        let lockedUntil = null;
        if (attempts >= env.MAX_FAILED_LOGINS) {
          lockedUntil = new Date(Date.now() + env.LOCKOUT_MINUTES * 60 * 1000).toISOString();
        }
        db.prepare(`
          UPDATE users
          SET failed_login_attempts = ?, locked_until = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(attempts, lockedUntil, user.id);

        recordAudit(db, {
          userId: user.id,
          actorEmail: email,
          action: lockedUntil ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
          resource: `user:${user.id}`,
          details: { attempts },
          ipAddress: req.ip
        });

        throw new AppError(
          401,
          'INVALID_CREDENTIALS',
          lockedUntil
            ? `Too many failed attempts. Account locked for ${env.LOCKOUT_MINUTES} minutes.`
            : 'Invalid email or password.'
        );
      }

      db.prepare(`
        UPDATE users
        SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(user.id);

      const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      const { token, exp } = issueAccessToken(updatedUser);
      setAuthCookie(res, token);

      recordAudit(db, {
        userId: updatedUser.id,
        actorEmail: updatedUser.email,
        action: 'LOGIN_SUCCESS',
        resource: `user:${updatedUser.id}`,
        details: { role: updatedUser.role },
        ipAddress: req.ip
      });

      return sendSuccess(res, 200, {
        user: sanitizeUser(updatedUser),
        token,
        expiresAt: new Date(exp * 1000).toISOString()
      });
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/auth/logout — Revoke current JWT and clear cookie
  router.post('/logout', authenticate, (req, res, next) => {
    try {
      const nowEpoch = Math.floor(Date.now() / 1000);
      db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(nowEpoch);
      db.prepare(`
        INSERT OR IGNORE INTO revoked_tokens (jti, user_id, expires_at)
        VALUES (?, ?, ?)
      `).run(req.tokenMeta.jti, req.user.id, req.tokenMeta.exp);

      clearAuthCookie(res);

      recordAudit(db, {
        userId: req.user.id,
        actorEmail: req.user.email,
        action: 'USER_LOGOUT',
        resource: `user:${req.user.id}`,
        ipAddress: req.ip
      });

      return sendSuccess(res, 200, { message: 'Signed out securely. Session token revoked.' });
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/auth/logout-all — Revoke every active JWT for this user
  router.post('/logout-all', authenticate, (req, res, next) => {
    try {
      const validAfter = Math.floor(Date.now() / 1000) + 1;
      db.prepare(`
        UPDATE users SET token_valid_after = ?, updated_at = datetime('now') WHERE id = ?
      `).run(validAfter, req.user.id);
      db.prepare(`
        INSERT OR IGNORE INTO revoked_tokens (jti, user_id, expires_at)
        VALUES (?, ?, ?)
      `).run(req.tokenMeta.jti, req.user.id, req.tokenMeta.exp);

      clearAuthCookie(res);

      recordAudit(db, {
        userId: req.user.id,
        actorEmail: req.user.email,
        action: 'USER_LOGOUT_ALL',
        resource: `user:${req.user.id}`,
        ipAddress: req.ip
      });

      return sendSuccess(res, 200, { message: 'Signed out from all active sessions and devices.' });
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/auth/me — Current authenticated user + dashboard summary stats
  router.get('/me', authenticate, (req, res) => {
    const nowIso = new Date().toISOString();
    const stats = db.prepare(`
      SELECT
        COUNT(CASE WHEN r.status = 'confirmed' AND e.status = 'upcoming' AND e.event_date >= ? THEN 1 END) AS upcomingRegistrations,
        COUNT(CASE WHEN r.status = 'confirmed' AND (e.status = 'completed' OR e.event_date < ?) AND e.status != 'cancelled' THEN 1 END) AS completedEvents,
        COALESCE(SUM(CASE WHEN r.status = 'confirmed' AND e.status != 'cancelled' THEN e.learning_hours ELSE 0 END), 0) AS learningHours,
        COUNT(CASE WHEN r.status = 'confirmed' AND e.status != 'cancelled' THEN 1 END) AS totalActiveRegistrations
      FROM registrations r
      JOIN events e ON e.id = r.event_id
      WHERE r.user_id = ?
    `).get(nowIso, nowIso, req.user.id);

    const unreadRow = db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id);

    return sendSuccess(res, 200, {
      user: sanitizeUser(req.user),
      stats: {
        registeredEvents: stats.upcomingRegistrations || 0,
        completedEvents: stats.completedEvents || 0,
        learningHours: stats.learningHours || 0,
        certificates: stats.completedEvents || 0,
        totalActiveRegistrations: stats.totalActiveRegistrations || 0,
        unreadNotifications: unreadRow.count || 0
      }
    });
  });

  // PUT /api/auth/profile — Update own profile
  router.put('/profile', authenticate, validateBody(updateProfileSchema), (req, res, next) => {
    try {
      const { name, department, studentId } = req.validatedBody;
      db.prepare(`
        UPDATE users
        SET name = ?, department = ?, student_id = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(name, department, studentId ?? req.user.student_id, req.user.id);

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      recordAudit(db, {
        userId: req.user.id,
        actorEmail: req.user.email,
        action: 'PROFILE_UPDATED',
        resource: `user:${req.user.id}`,
        ipAddress: req.ip
      });

      return sendSuccess(res, 200, { user: sanitizeUser(updated) });
    } catch (err) {
      return next(err);
    }
  });

  // PUT /api/auth/password — Change password securely
  router.put('/password', authenticate, validateBody(changePasswordSchema), async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.validatedBody;
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      const ok = await bcrypt.compare(currentPassword, user.password_hash);
      if (!ok) {
        throw new AppError(401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
      }

      const newHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
      const nowEpoch = Math.floor(Date.now() / 1000);
      db.prepare(`
        UPDATE users
        SET password_hash = ?, token_valid_after = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(newHash, nowEpoch, user.id);

      db.prepare(`
        INSERT OR IGNORE INTO revoked_tokens (jti, user_id, expires_at)
        VALUES (?, ?, ?)
      `).run(req.tokenMeta.jti, user.id, req.tokenMeta.exp);

      const refreshedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      const { token, exp } = issueAccessToken(refreshedUser);
      setAuthCookie(res, token);

      recordAudit(db, {
        userId: user.id,
        actorEmail: user.email,
        action: 'PASSWORD_CHANGED',
        resource: `user:${user.id}`,
        ipAddress: req.ip
      });

      return sendSuccess(res, 200, {
        message: 'Password updated successfully. Other sessions have been signed out.',
        token,
        expiresAt: new Date(exp * 1000).toISOString()
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = {
  createAuthRouter,
  sanitizeUser
};
