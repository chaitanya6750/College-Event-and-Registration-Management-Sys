const express = require('express');
const { AppError, sendSuccess, parsePositiveIntId } = require('../utils/errors');
const { recordAudit, createNotification } = require('../utils/audit');

function createRegistrationsRouter(db, authMiddleware) {
  const router = express.Router();
  const { authenticate, requireRole } = authMiddleware;

  // POST /api/events/:id/register — Student registers for an upcoming event
  router.post('/events/:id/register', authenticate, requireRole('student'), (req, res, next) => {
    try {
      const eventId = parsePositiveIntId(req.params.id, 'Event ID');
      const userId = req.user.id;
      const now = new Date();

      let registrationRow;
      let eventRow;

      db.exec('BEGIN IMMEDIATE');
      try {
        eventRow = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
        if (!eventRow) {
          throw new AppError(404, 'EVENT_NOT_FOUND', `Event #${eventId} was not found.`);
        }
        if (eventRow.status === 'cancelled') {
          throw new AppError(409, 'EVENT_CANCELLED', 'Cannot register for a cancelled event.');
        }
        if (eventRow.status === 'completed' || new Date(eventRow.event_date) <= now) {
          throw new AppError(409, 'EVENT_PAST', 'Cannot register for an event that has already started or ended.');
        }
        if (new Date(eventRow.registration_deadline) < now) {
          throw new AppError(409, 'DEADLINE_PASSED', 'The registration deadline for this event has passed.');
        }

        const existingReg = db
          .prepare('SELECT * FROM registrations WHERE event_id = ? AND user_id = ?')
          .get(eventId, userId);

        if (existingReg && existingReg.status === 'confirmed') {
          throw new AppError(409, 'DUPLICATE_REGISTRATION', 'You are already registered for this event.');
        }

        const countRow = db
          .prepare("SELECT COUNT(*) AS count FROM registrations WHERE event_id = ? AND status = 'confirmed'")
          .get(eventId);

        if (countRow.count >= eventRow.max_capacity) {
          throw new AppError(409, 'EVENT_FULL', 'This event has reached maximum capacity.');
        }

        if (existingReg) {
          db.prepare(`
            UPDATE registrations
            SET status = 'confirmed', registered_at = datetime('now'), cancelled_at = NULL
            WHERE id = ?
          `).run(existingReg.id);
          registrationRow = db.prepare('SELECT * FROM registrations WHERE id = ?').get(existingReg.id);
        } else {
          const insert = db
            .prepare(`INSERT INTO registrations (event_id, user_id, status) VALUES (?, ?, 'confirmed')`)
            .run(eventId, userId);
          registrationRow = db.prepare('SELECT * FROM registrations WHERE id = ?').get(insert.lastInsertRowid);
        }

        db.exec('COMMIT');
      } catch (txErr) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw txErr;
      }

      createNotification(db, {
        userId,
        title: `Registration Confirmed: ${eventRow.title}`,
        message: `You are registered for ${eventRow.title} at ${eventRow.venue}.`,
        type: 'success'
      });

      recordAudit(db, {
        userId,
        actorEmail: req.user.email,
        action: 'EVENT_REGISTERED',
        resource: `event:${eventId}`,
        details: { registrationId: registrationRow.id },
        ipAddress: req.ip
      });

      return sendSuccess(res, 201, {
        message: 'Successfully registered for the event.',
        registration: {
          id: registrationRow.id,
          eventId: registrationRow.event_id,
          userId: registrationRow.user_id,
          status: registrationRow.status,
          registeredAt: registrationRow.registered_at
        }
      });
    } catch (err) {
      return next(err);
    }
  });

  function performCancellation(req, eventId, registrationId) {
    const userId = req.user.id;
    const reg = registrationId
      ? db.prepare('SELECT * FROM registrations WHERE id = ?').get(registrationId)
      : db.prepare('SELECT * FROM registrations WHERE event_id = ? AND user_id = ?').get(eventId, userId);

    if (!reg) {
      throw new AppError(404, 'REGISTRATION_NOT_FOUND', 'Registration record was not found.');
    }

    // Requirement 24: students can only access/cancel their own registrations
    if (reg.user_id !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You can only manage your own event registrations.');
    }

    if (reg.status === 'cancelled') {
      throw new AppError(409, 'ALREADY_CANCELLED', 'This registration is already cancelled.');
    }

    const eventRow = db.prepare('SELECT * FROM events WHERE id = ?').get(reg.event_id);
    if (!eventRow) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Associated event was not found.');
    }

    const now = new Date();
    if (eventRow.status === 'completed' || new Date(eventRow.event_date) <= now) {
      throw new AppError(
        409,
        'CANCELLATION_NOT_PERMITTED',
        'Cannot cancel registration after the event has started or completed.'
      );
    }
    if (eventRow.status === 'cancelled') {
      throw new AppError(409, 'EVENT_CANCELLED', 'This event has already been cancelled by the organizer.');
    }

    db.prepare(`
      UPDATE registrations
      SET status = 'cancelled', cancelled_at = datetime('now')
      WHERE id = ?
    `).run(reg.id);

    createNotification(db, {
      userId,
      title: `Registration Cancelled: ${eventRow.title}`,
      message: `Your seat for ${eventRow.title} has been released.`,
      type: 'info'
    });

    recordAudit(db, {
      userId,
      actorEmail: req.user.email,
      action: 'REGISTRATION_CANCELLED',
      resource: `registration:${reg.id}`,
      details: { eventId: eventRow.id },
      ipAddress: req.ip
    });

    return { regId: reg.id, eventId: eventRow.id };
  }

  // DELETE /api/events/:id/register — Cancel by event ID
  router.delete('/events/:id/register', authenticate, requireRole('student'), (req, res, next) => {
    try {
      const eventId = parsePositiveIntId(req.params.id, 'Event ID');
      const result = performCancellation(req, eventId, null);
      return sendSuccess(res, 200, {
        message: 'Registration cancelled successfully.',
        ...result
      });
    } catch (err) {
      return next(err);
    }
  });

  // DELETE /api/registrations/:id — Cancel by registration ID
  router.delete('/registrations/:id', authenticate, requireRole('student'), (req, res, next) => {
    try {
      const regId = parsePositiveIntId(req.params.id, 'Registration ID');
      const result = performCancellation(req, null, regId);
      return sendSuccess(res, 200, {
        message: 'Registration cancelled successfully.',
        ...result
      });
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/registrations/my — Student views only their own registrations
  router.get('/registrations/my', authenticate, requireRole('student'), (req, res, next) => {
    try {
      const statusFilter = req.query.status || 'all';
      const params = [req.user.id];
      let whereExtra = '';
      if (statusFilter === 'confirmed' || statusFilter === 'cancelled') {
        whereExtra = ' AND r.status = ?';
        params.push(statusFilter);
      }

      const rows = db
        .prepare(`
          SELECT
            r.id AS registration_id,
            r.status AS registration_status,
            r.registered_at,
            r.cancelled_at,
            e.*,
            u.name AS organizer_name,
            u.email AS organizer_email,
            (SELECT COUNT(*) FROM registrations r2 WHERE r2.event_id = e.id AND r2.status = 'confirmed') AS registered_count
          FROM registrations r
          JOIN events e ON e.id = r.event_id
          JOIN users u ON u.id = e.organizer_id
          WHERE r.user_id = ? ${whereExtra}
          ORDER BY e.event_date DESC
        `)
        .all(...params);

      const now = new Date();
      const registrations = rows.map((row) => {
        const isPast = row.status === 'completed' || new Date(row.event_date) <= now;
        const canCancel = row.registration_status === 'confirmed' && row.status === 'upcoming' && !isPast;
        return {
          id: row.registration_id,
          status: row.registration_status,
          registeredAt: row.registered_at,
          cancelledAt: row.cancelled_at,
          canCancel,
          event: {
            id: row.id,
            title: row.title,
            description: row.description,
            category: row.category,
            venue: row.venue,
            eventDate: row.event_date,
            endDate: row.end_date,
            registrationDeadline: row.registration_deadline,
            maxCapacity: row.max_capacity,
            registeredCount: Number(row.registered_count || 0),
            availableSeats: Math.max(0, row.max_capacity - Number(row.registered_count || 0)),
            learningHours: row.learning_hours,
            status: row.status,
            isPast,
            organizerName: row.organizer_name
          }
        };
      });

      return sendSuccess(res, 200, { registrations });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = {
  createRegistrationsRouter
};
