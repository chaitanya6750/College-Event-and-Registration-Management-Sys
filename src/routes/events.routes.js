const express = require('express');
const { z } = require('zod');
const { AppError, sendSuccess, parsePositiveIntId } = require('../utils/errors');
const { recordAudit, createNotification } = require('../utils/audit');
const { validateBody } = require('../middleware/validate');

const isoDateString = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Must be a valid ISO date/time string.' })
  .transform((val) => new Date(val).toISOString());

const tagsSchema = z
  .union([
    z.array(z.string().trim().min(1).max(30)).max(6),
    z.string().transform((s) =>
      s
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 6)
    )
  ])
  .optional()
  .default([]);

const createEventSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(140),
  description: z.string().trim().min(10, 'Description must be at least 10 characters.').max(2000),
  category: z.string().trim().min(2, 'Category is required.').max(50),
  venue: z.string().trim().min(2, 'Venue is required.').max(120),
  eventDate: isoDateString,
  endDate: isoDateString.optional(),
  registrationDeadline: isoDateString,
  maxCapacity: z.coerce
    .number()
    .int('Maximum capacity must be a whole number.')
    .min(1, 'Maximum capacity must be at least 1.')
    .max(10000, 'Maximum capacity cannot exceed 10,000.'),
  learningHours: z.coerce.number().int().min(1).max(100).optional().default(2),
  tags: tagsSchema,
  organizerId: z.coerce.number().int().positive().optional()
});

const updateEventSchema = z.object({
  title: z.string().trim().min(3).max(140).optional(),
  description: z.string().trim().min(10).max(2000).optional(),
  category: z.string().trim().min(2).max(50).optional(),
  venue: z.string().trim().min(2).max(120).optional(),
  eventDate: isoDateString.optional(),
  endDate: isoDateString.optional(),
  registrationDeadline: isoDateString.optional(),
  maxCapacity: z.coerce.number().int().min(1).max(10000).optional(),
  learningHours: z.coerce.number().int().min(1).max(100).optional(),
  tags: tagsSchema.optional(),
  status: z.enum(['upcoming', 'cancelled', 'completed']).optional(),
  organizerId: z.coerce.number().int().positive().optional()
});

function formatEventRow(row, currentUserId = null) {
  const now = new Date();
  const eventDate = new Date(row.event_date);
  const endDate = new Date(row.end_date);
  const deadline = new Date(row.registration_deadline);
  const registeredCount = Number(row.registered_count || 0);
  const availableSeats = Math.max(0, row.max_capacity - registeredCount);
  const isPast = row.status === 'completed' || endDate < now;
  const isDeadlinePassed = deadline < now;
  const isFull = availableSeats <= 0;

  let tags = [];
  try {
    tags = JSON.parse(row.tags || '[]');
  } catch {
    tags = [];
  }

  let effectiveStatus = row.status;
  if (row.status === 'upcoming' && isPast) {
    effectiveStatus = 'completed';
  }

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    venue: row.venue,
    eventDate: row.event_date,
    endDate: row.end_date,
    registrationDeadline: row.registration_deadline,
    maxCapacity: row.max_capacity,
    registeredCount,
    availableSeats,
    learningHours: row.learning_hours,
    tags,
    status: row.status,
    effectiveStatus,
    isPast,
    isDeadlinePassed,
    isFull,
    canRegister: row.status === 'upcoming' && !isPast && !isDeadlinePassed && !isFull && !row.user_registered,
    isRegistered: currentUserId ? Boolean(row.user_registered) : false,
    myRegistrationId: currentUserId && row.my_registration_id ? row.my_registration_id : null,
    organizer: {
      id: row.organizer_id,
      name: row.organizer_name,
      email: row.organizer_email
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function validateEventDates({ eventDate, endDate, registrationDeadline }, isCreate = false) {
  const now = new Date();
  const start = new Date(eventDate);
  const end = new Date(endDate);
  const deadline = new Date(registrationDeadline);

  if (isCreate && start <= now) {
    throw new AppError(422, 'INVALID_EVENT_DATE', 'Event date must be in the future.');
  }
  if (end <= start) {
    throw new AppError(422, 'INVALID_END_DATE', 'Event end date/time must be after the event start date/time.');
  }
  if (deadline > start) {
    throw new AppError(
      422,
      'INVALID_DEADLINE',
      'Registration deadline cannot be after the event start date.'
    );
  }
}

function createEventsRouter(db, authMiddleware) {
  const router = express.Router();
  const { authenticate, optionalAuth, requireRole } = authMiddleware;

  const baseSelect = (userId) => `
    SELECT
      e.*,
      u.name AS organizer_name,
      u.email AS organizer_email,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'confirmed') AS registered_count,
      ${
        userId
          ? `(SELECT r2.id FROM registrations r2 WHERE r2.event_id = e.id AND r2.user_id = ? AND r2.status = 'confirmed' LIMIT 1) AS my_registration_id,
             EXISTS(SELECT 1 FROM registrations r3 WHERE r3.event_id = e.id AND r3.user_id = ? AND r3.status = 'confirmed') AS user_registered`
          : `NULL AS my_registration_id, 0 AS user_registered`
      }
    FROM events e
    JOIN users u ON u.id = e.organizer_id
  `;

  // GET /api/events — List events with filtering (upcoming/past, title/category/date search)
  router.get('/', optionalAuth, (req, res, next) => {
    try {
      const { search = '', category = '', date = '', timeframe = 'all', status = 'all' } = req.query;
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));
      const offset = (page - 1) * limit;

      const userId = req.user ? req.user.id : null;
      const params = userId ? [userId, userId] : [];
      const where = [];
      const nowIso = new Date().toISOString();

      if (search && String(search).trim()) {
        const q = `%${String(search).trim()}%`;
        where.push('(e.title LIKE ? OR e.description LIKE ? OR e.tags LIKE ? OR e.venue LIKE ?)');
        params.push(q, q, q, q);
      }

      if (category && category !== 'all') {
        where.push('LOWER(e.category) = LOWER(?)');
        params.push(String(category).trim());
      }

      if (date && String(date).trim()) {
        const dateStr = String(date).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
          throw new AppError(400, 'INVALID_DATE_FILTER', 'Date filter must use YYYY-MM-DD format.');
        }
        where.push('substr(e.event_date, 1, 10) = ?');
        params.push(dateStr);
      }

      if (status && status !== 'all') {
        where.push('e.status = ?');
        params.push(String(status).trim());
      }

      if (timeframe === 'upcoming') {
        where.push(`e.status = 'upcoming' AND e.end_date >= ?`);
        params.push(nowIso);
      } else if (timeframe === 'past') {
        where.push(`(e.status = 'completed' OR (e.status != 'cancelled' AND e.end_date < ?))`);
        params.push(nowIso);
      }

      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const orderSql =
        timeframe === 'past'
          ? 'ORDER BY e.event_date DESC'
          : 'ORDER BY CASE WHEN e.status = \'upcoming\' AND e.end_date >= ? THEN 0 ELSE 1 END, e.event_date ASC';

      const queryParams = [...params];
      if (timeframe !== 'past') {
        queryParams.push(nowIso);
      }
      queryParams.push(limit, offset);

      const rows = db
        .prepare(`${baseSelect(userId)} ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
        .all(...queryParams);

      // Count query uses only filter params (skip leading userId params)
      const countParams = userId ? params.slice(2) : params;
      const totalRow = db.prepare(`SELECT COUNT(*) AS total FROM events e ${whereSql}`).get(...countParams);

      const categories = db.prepare('SELECT DISTINCT category FROM events ORDER BY category ASC').all().map((c) => c.category);

      return sendSuccess(
        res,
        200,
        {
          events: rows.map((row) => formatEventRow(row, userId)),
          categories
        },
        {
          page,
          limit,
          total: totalRow.total,
          totalPages: Math.ceil(totalRow.total / limit) || 1
        }
      );
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/events/:id — Single event details
  router.get('/:id', optionalAuth, (req, res, next) => {
    try {
      const eventId = parsePositiveIntId(req.params.id, 'Event ID');
      const userId = req.user ? req.user.id : null;
      const params = userId ? [userId, userId, eventId] : [eventId];
      const row = db.prepare(`${baseSelect(userId)} WHERE e.id = ?`).get(...params);

      if (!row) {
        throw new AppError(404, 'EVENT_NOT_FOUND', `Event #${eventId} was not found.`);
      }

      return sendSuccess(res, 200, { event: formatEventRow(row, userId) });
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/events — Create an event (organizer or admin)
  router.post('/', authenticate, requireRole('organizer', 'admin'), validateBody(createEventSchema), (req, res, next) => {
    try {
      const data = req.validatedBody;
      const endDate =
        data.endDate || new Date(new Date(data.eventDate).getTime() + 2 * 60 * 60 * 1000).toISOString();

      validateEventDates(
        {
          eventDate: data.eventDate,
          endDate,
          registrationDeadline: data.registrationDeadline
        },
        true
      );

      let organizerId = req.user.id;
      if (data.organizerId && req.user.role === 'admin') {
        const orgUser = db.prepare("SELECT id, role FROM users WHERE id = ? AND is_active = 1").get(data.organizerId);
        if (!orgUser || !['organizer', 'admin'].includes(orgUser.role)) {
          throw new AppError(400, 'INVALID_ORGANIZER', 'Assigned organizer must be an active organizer or admin.');
        }
        organizerId = orgUser.id;
      }

      const result = db.prepare(`
        INSERT INTO events (
          title, description, category, venue, event_date, end_date,
          registration_deadline, max_capacity, learning_hours, tags, status, organizer_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'upcoming', ?)
      `).run(
        data.title,
        data.description,
        data.category,
        data.venue,
        data.eventDate,
        endDate,
        data.registrationDeadline,
        data.maxCapacity,
        data.learningHours,
        JSON.stringify(data.tags || []),
        organizerId
      );

      const createdRow = db.prepare(`${baseSelect(null)} WHERE e.id = ?`).get(result.lastInsertRowid);

      recordAudit(db, {
        userId: req.user.id,
        actorEmail: req.user.email,
        action: 'EVENT_CREATED',
        resource: `event:${result.lastInsertRowid}`,
        details: { title: data.title, maxCapacity: data.maxCapacity },
        ipAddress: req.ip
      });

      return sendSuccess(res, 201, { event: formatEventRow(createdRow) });
    } catch (err) {
      return next(err);
    }
  });

  // PUT /api/events/:id — Update an event (authorized organizer or admin)
  router.put('/:id', authenticate, requireRole('organizer', 'admin'), validateBody(updateEventSchema), (req, res, next) => {
    try {
      const eventId = parsePositiveIntId(req.params.id, 'Event ID');
      const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
      if (!existing) {
        throw new AppError(404, 'EVENT_NOT_FOUND', `Event #${eventId} was not found.`);
      }

      if (req.user.role !== 'admin' && existing.organizer_id !== req.user.id) {
        throw new AppError(403, 'FORBIDDEN', 'You are only authorized to manage events you created.');
      }

      const updates = req.validatedBody;
      const mergedEventDate = updates.eventDate || existing.event_date;
      const mergedEndDate = updates.endDate || existing.end_date;
      const mergedDeadline = updates.registrationDeadline || existing.registration_deadline;

      validateEventDates(
        {
          eventDate: mergedEventDate,
          endDate: mergedEndDate,
          registrationDeadline: mergedDeadline
        },
        false
      );

      const confirmedCount = db
        .prepare("SELECT COUNT(*) AS count FROM registrations WHERE event_id = ? AND status = 'confirmed'")
        .get(eventId).count;

      const mergedCapacity = updates.maxCapacity ?? existing.max_capacity;
      if (mergedCapacity < confirmedCount) {
        throw new AppError(
          409,
          'CAPACITY_BELOW_REGISTRATIONS',
          `Cannot set capacity to ${mergedCapacity}; ${confirmedCount} student(s) are already registered.`
        );
      }

      let mergedOrganizerId = existing.organizer_id;
      if (updates.organizerId && req.user.role === 'admin') {
        const orgUser = db.prepare('SELECT id, role FROM users WHERE id = ? AND is_active = 1').get(updates.organizerId);
        if (!orgUser || !['organizer', 'admin'].includes(orgUser.role)) {
          throw new AppError(400, 'INVALID_ORGANIZER', 'Assigned organizer must be an active organizer or admin.');
        }
        mergedOrganizerId = orgUser.id;
      }

      const mergedTags = updates.tags !== undefined ? JSON.stringify(updates.tags) : existing.tags;
      const mergedStatus = updates.status || existing.status;

      db.prepare(`
        UPDATE events
        SET title = ?, description = ?, category = ?, venue = ?,
            event_date = ?, end_date = ?, registration_deadline = ?,
            max_capacity = ?, learning_hours = ?, tags = ?, status = ?,
            organizer_id = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        updates.title ?? existing.title,
        updates.description ?? existing.description,
        updates.category ?? existing.category,
        updates.venue ?? existing.venue,
        mergedEventDate,
        mergedEndDate,
        mergedDeadline,
        mergedCapacity,
        updates.learningHours ?? existing.learning_hours,
        mergedTags,
        mergedStatus,
        mergedOrganizerId,
        eventId
      );

      if (mergedStatus === 'cancelled' && existing.status !== 'cancelled') {
        const registrants = db
          .prepare("SELECT user_id FROM registrations WHERE event_id = ? AND status = 'confirmed'")
          .all(eventId);
        for (const reg of registrants) {
          createNotification(db, {
            userId: reg.user_id,
            title: `Event Cancelled: ${updates.title ?? existing.title}`,
            message: 'An event you registered for has been cancelled by the organizer.',
            type: 'warning'
          });
        }
      }

      const updatedRow = db.prepare(`${baseSelect(null)} WHERE e.id = ?`).get(eventId);
      recordAudit(db, {
        userId: req.user.id,
        actorEmail: req.user.email,
        action: 'EVENT_UPDATED',
        resource: `event:${eventId}`,
        details: { status: mergedStatus, capacity: mergedCapacity },
        ipAddress: req.ip
      });

      return sendSuccess(res, 200, { event: formatEventRow(updatedRow) });
    } catch (err) {
      return next(err);
    }
  });

  function cancelEventHandler(req, res, next) {
    try {
      const eventId = parsePositiveIntId(req.params.id, 'Event ID');
      const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
      if (!existing) {
        throw new AppError(404, 'EVENT_NOT_FOUND', `Event #${eventId} was not found.`);
      }

      if (req.user.role !== 'admin' && existing.organizer_id !== req.user.id) {
        throw new AppError(403, 'FORBIDDEN', 'You are only authorized to cancel events you created.');
      }

      if (existing.status === 'cancelled') {
        throw new AppError(409, 'ALREADY_CANCELLED', 'This event is already cancelled.');
      }

      db.prepare(`UPDATE events SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?`).run(eventId);

      const registrants = db
        .prepare("SELECT user_id FROM registrations WHERE event_id = ? AND status = 'confirmed'")
        .all(eventId);
      for (const reg of registrants) {
        createNotification(db, {
          userId: reg.user_id,
          title: `Event Cancelled: ${existing.title}`,
          message: `${existing.title} scheduled at ${existing.venue} has been cancelled.`,
          type: 'warning'
        });
      }

      const updatedRow = db.prepare(`${baseSelect(null)} WHERE e.id = ?`).get(eventId);
      recordAudit(db, {
        userId: req.user.id,
        actorEmail: req.user.email,
        action: 'EVENT_CANCELLED',
        resource: `event:${eventId}`,
        details: { title: existing.title },
        ipAddress: req.ip
      });

      return sendSuccess(res, 200, {
        message: 'Event cancelled successfully.',
        event: formatEventRow(updatedRow)
      });
    } catch (err) {
      return next(err);
    }
  }

  // PATCH /api/events/:id/cancel and DELETE /api/events/:id
  router.patch('/:id/cancel', authenticate, requireRole('organizer', 'admin'), cancelEventHandler);
  router.delete('/:id', authenticate, requireRole('organizer', 'admin'), cancelEventHandler);

  return router;
}

module.exports = {
  createEventsRouter,
  formatEventRow
};
