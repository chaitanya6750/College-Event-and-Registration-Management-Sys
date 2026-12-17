const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const env = require('../config/env');
const { AppError, sendSuccess, parsePositiveIntId } = require('../utils/errors');
const { recordAudit } = require('../utils/audit');
const { validateBody } = require('../middleware/validate');
const { sanitizeUser } = require('./auth.routes');

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120).toLowerCase(),
  password: z
    .string()
    .min(8)
    .max(72)
    .regex(/[A-Z]/, 'Password requires uppercase letter.')
    .regex(/[a-z]/, 'Password requires lowercase letter.')
    .regex(/[0-9]/, 'Password requires a number.')
    .regex(/[^A-Za-z0-9]/, 'Password requires a special character.'),
  role: z.enum(['student', 'organizer', 'admin']),
  department: z.string().trim().min(2).max(60).optional().default('Computer Science'),
  studentId: z.string().trim().max(30).optional().nullable()
});

const roleUpdateSchema = z.object({
  role: z.enum(['student', 'organizer', 'admin'])
});

const statusUpdateSchema = z.object({
  isActive: z.boolean()
});

function createAdminRouter(db, authMiddleware) {
  const router = express.Router();
  const { authenticate, requireRole } = authMiddleware;

  router.use(authenticate, requireRole('admin'));

  // GET /api/admin/overview — System-wide metrics
  router.get('/overview', (_req, res) => {
    const usersByRole = db
      .prepare('SELECT role, COUNT(*) AS count FROM users GROUP BY role')
      .all()
      .reduce((acc, row) => ({ ...acc, [row.role]: row.count }), { student: 0, organizer: 0, admin: 0 });

    const eventStats = db
      .prepare(`
        SELECT
          COUNT(*) AS totalEvents,
          COUNT(CASE WHEN status = 'upcoming' THEN 1 END) AS upcomingEvents,
          COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelledEvents,
          COUNT(CASE WHEN status = 'completed' THEN 1 END) AS completedEvents,
          COALESCE(SUM(CASE WHEN status != 'cancelled' THEN max_capacity ELSE 0 END), 0) AS totalCapacity
        FROM events
      `)
      .get();

    const regStats = db
      .prepare(`
        SELECT
          COUNT(CASE WHEN status = 'confirmed' THEN 1 END) AS confirmedRegistrations,
          COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelledRegistrations
        FROM registrations
      `)
      .get();

    const activeUsers = db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_active = 1').get().count;
    const recentAudits = db
      .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 12')
      .all();

    return sendSuccess(res, 200, {
      metrics: {
        totalUsers: usersByRole.student + usersByRole.organizer + usersByRole.admin,
        activeUsers,
        usersByRole,
        totalEvents: eventStats.totalEvents,
        upcomingEvents: eventStats.upcomingEvents,
        cancelledEvents: eventStats.cancelledEvents,
        completedEvents: eventStats.completedEvents,
        confirmedRegistrations: regStats.confirmedRegistrations,
        cancelledRegistrations: regStats.cancelledRegistrations,
        capacityUtilization:
          eventStats.totalCapacity > 0
            ? Math.round((regStats.confirmedRegistrations / eventStats.totalCapacity) * 100)
            : 0
      },
      recentAudits
    });
  });

  // GET /api/admin/users — List users with optional filters
  router.get('/users', (req, res) => {
    const { search = '', role = 'all', status = 'all' } = req.query;
    const where = [];
    const params = [];

    if (search && String(search).trim()) {
      const q = `%${String(search).trim()}%`;
      where.push('(LOWER(u.name) LIKE LOWER(?) OR LOWER(u.email) LIKE LOWER(?) OR LOWER(COALESCE(u.student_id, \'\')) LIKE LOWER(?))');
      params.push(q, q, q);
    }
    if (role && role !== 'all') {
      where.push('u.role = ?');
      params.push(role);
    }
    if (status === 'active') {
      where.push('u.is_active = 1');
    } else if (status === 'suspended') {
      where.push('u.is_active = 0');
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(`
        SELECT
          u.*,
          (SELECT COUNT(*) FROM registrations r WHERE r.user_id = u.id AND r.status = 'confirmed') AS registrations_count,
          (SELECT COUNT(*) FROM events e WHERE e.organizer_id = u.id) AS organized_events_count
        FROM users u
        ${whereSql}
        ORDER BY u.created_at DESC, u.id DESC
      `)
      .all(...params);

    return sendSuccess(res, 200, {
      users: rows.map((u) => ({
        ...sanitizeUser(u),
        registrationsCount: u.registrations_count,
        organizedEventsCount: u.organized_events_count
      }))
    });
  });

  // POST /api/admin/users — Admin creates a student, organizer, or admin account
  router.post('/users', validateBody(createUserSchema), async (req, res, next) => {
    try {
      const { name, email, password, role, department, studentId } = req.validatedBody;
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
      }

      const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
      const result = db
        .prepare(`
          INSERT INTO users (name, email, password_hash, role, department, student_id)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(name, email, passwordHash, role, department, studentId || null);

      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
      recordAudit(db, {
        userId: req.user.id,
        actorEmail: req.user.email,
        action: 'ADMIN_USER_CREATED',
        resource: `user:${created.id}`,
        details: { email: created.email, role: created.role },
        ipAddress: req.ip
      });

      return sendSuccess(res, 201, { user: sanitizeUser(created) });
    } catch (err) {
      return next(err);
    }
  });

  // PATCH /api/admin/users/:id/role — Update a user's role
  router.patch('/users/:id/role', validateBody(roleUpdateSchema), (req, res, next) => {
    try {
      const targetId = parsePositiveIntId(req.params.id, 'User ID');
      const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
      if (!target) {
        throw new AppError(404, 'USER_NOT_FOUND', `User #${targetId} was not found.`);
      }

      const { role } = req.validatedBody;
      if (target.role === 'admin' && role !== 'admin') {
        const activeAdmins = db
          .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1")
          .get().count;
        if (activeAdmins <= 1) {
          throw new AppError(409, 'LAST_ADMIN', 'Cannot demote the last active administrator.');
        }
      }

      db.prepare(`
        UPDATE users SET role = ?, token_valid_after = ?, updated_at = datetime('now') WHERE id = ?
      `).run(role, Math.floor(Date.now() / 1000), targetId);

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
      recordAudit(db, {
        userId: req.user.id,
        actorEmail: req.user.email,
        action: 'ADMIN_ROLE_CHANGED',
        resource: `user:${targetId}`,
        details: { from: target.role, to: role },
        ipAddress: req.ip
      });

      return sendSuccess(res, 200, { user: sanitizeUser(updated) });
    } catch (err) {
      return next(err);
    }
  });

  // PATCH /api/admin/users/:id/status — Suspend or activate user account
  router.patch('/users/:id/status', validateBody(statusUpdateSchema), (req, res, next) => {
    try {
      const targetId = parsePositiveIntId(req.params.id, 'User ID');
      if (targetId === req.user.id && !req.validatedBody.isActive) {
        throw new AppError(409, 'CANNOT_SUSPEND_SELF', 'You cannot suspend your own administrator account.');
      }

      const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
      if (!target) {
        throw new AppError(404, 'USER_NOT_FOUND', `User #${targetId} was not found.`);
      }

      const isActiveInt = req.validatedBody.isActive ? 1 : 0;
      const validAfter = isActiveInt ? target.token_valid_after : Math.floor(Date.now() / 1000) + 1;

      db.prepare(`
        UPDATE users
        SET is_active = ?, failed_login_attempts = 0, locked_until = NULL, token_valid_after = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(isActiveInt, validAfter, targetId);

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
      recordAudit(db, {
        userId: req.user.id,
        actorEmail: req.user.email,
        action: isActiveInt ? 'ADMIN_USER_ACTIVATED' : 'ADMIN_USER_SUSPENDED',
        resource: `user:${targetId}`,
        details: { email: target.email },
        ipAddress: req.ip
      });

      return sendSuccess(res, 200, { user: sanitizeUser(updated) });
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/admin/events — Admin lists all events across all organizers
  router.get('/events', (_req, res) => {
    const rows = db
      .prepare(`
        SELECT
          e.*,
          u.name AS organizer_name,
          u.email AS organizer_email,
          (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'confirmed') AS total_registrations
        FROM events e
        JOIN users u ON u.id = e.organizer_id
        ORDER BY e.event_date DESC
      `)
      .all();

    return sendSuccess(res, 200, {
      events: rows.map((row) => ({
        id: row.id,
        title: row.title,
        category: row.category,
        venue: row.venue,
        eventDate: row.event_date,
        endDate: row.end_date,
        registrationDeadline: row.registration_deadline,
        maxCapacity: row.max_capacity,
        totalRegistrations: Number(row.total_registrations || 0),
        availableSeats: Math.max(0, row.max_capacity - Number(row.total_registrations || 0)),
        status: row.status,
        organizerId: row.organizer_id,
        organizerName: row.organizer_name,
        organizerEmail: row.organizer_email
      }))
    });
  });

  // GET /api/admin/audit-logs — Security audit logs
  router.get('/audit-logs', (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit);
    return sendSuccess(res, 200, { logs });
  });

  return router;
}

module.exports = {
  createAdminRouter
};
