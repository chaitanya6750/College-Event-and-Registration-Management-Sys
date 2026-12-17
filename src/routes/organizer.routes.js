const express = require('express');
const { AppError, sendSuccess, parsePositiveIntId } = require('../utils/errors');

function createOrganizerRouter(db, authMiddleware) {
  const router = express.Router();
  const { authenticate, requireRole } = authMiddleware;

  router.use(authenticate, requireRole('organizer', 'admin'));

  // GET /api/organizer/events — Organizer views events they are authorized to manage + seat & registration stats
  router.get('/events', (req, res, next) => {
    try {
      const showAllForAdmin = req.user.role === 'admin' && req.query.scope === 'all';
      const whereSql = showAllForAdmin ? '' : 'WHERE e.organizer_id = ?';
      const params = showAllForAdmin ? [] : [req.user.id];

      const rows = db
        .prepare(`
          SELECT
            e.*,
            u.name AS organizer_name,
            u.email AS organizer_email,
            (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'confirmed') AS total_registrations,
            (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'cancelled') AS cancelled_registrations
          FROM events e
          JOIN users u ON u.id = e.organizer_id
          ${whereSql}
          ORDER BY e.event_date DESC
        `)
        .all(...params);

      const now = new Date();
      const events = rows.map((row) => {
        const totalRegistrations = Number(row.total_registrations || 0);
        const availableSeats = Math.max(0, row.max_capacity - totalRegistrations);
        const isDeadlinePassed = new Date(row.registration_deadline) < now;
        const isPast = row.status === 'completed' || new Date(row.end_date) < now;

        let registrationStatus = 'Open';
        if (row.status === 'cancelled') registrationStatus = 'Cancelled';
        else if (isPast) registrationStatus = 'Completed';
        else if (availableSeats === 0) registrationStatus = 'Full';
        else if (isDeadlinePassed) registrationStatus = 'Deadline Passed';

        let tags = [];
        try {
          tags = JSON.parse(row.tags || '[]');
        } catch {
          tags = [];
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
          learningHours: row.learning_hours,
          tags,
          status: row.status,
          organizerId: row.organizer_id,
          organizerName: row.organizer_name,
          totalRegistrations,
          cancelledRegistrations: Number(row.cancelled_registrations || 0),
          availableSeats,
          fillRate: row.max_capacity > 0 ? Math.round((totalRegistrations / row.max_capacity) * 100) : 0,
          registrationStatus
        };
      });

      const summary = events.reduce(
        (acc, ev) => {
          acc.totalEvents += 1;
          acc.totalRegistrations += ev.totalRegistrations;
          acc.totalCapacity += ev.maxCapacity;
          if (ev.registrationStatus === 'Open') acc.openEvents += 1;
          return acc;
        },
        { totalEvents: 0, openEvents: 0, totalRegistrations: 0, totalCapacity: 0 }
      );

      return sendSuccess(res, 200, { events, summary });
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/organizer/events/:id/registrations — Retrieve & search registered students by name or email
  router.get('/events/:id/registrations', (req, res, next) => {
    try {
      const eventId = parsePositiveIntId(req.params.id, 'Event ID');
      const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
      if (!event) {
        throw new AppError(404, 'EVENT_NOT_FOUND', `Event #${eventId} was not found.`);
      }

      if (req.user.role !== 'admin' && event.organizer_id !== req.user.id) {
        throw new AppError(403, 'FORBIDDEN', 'You are only authorized to view registrations for events you manage.');
      }

      const { search = '', status = 'confirmed' } = req.query;
      const params = [eventId];
      const where = ['r.event_id = ?'];

      if (status && status !== 'all') {
        if (!['confirmed', 'cancelled'].includes(status)) {
          throw new AppError(400, 'INVALID_STATUS', "Status filter must be 'confirmed', 'cancelled', or 'all'.");
        }
        where.push('r.status = ?');
        params.push(status);
      }

      if (search && String(search).trim()) {
        const q = `%${String(search).trim()}%`;
        where.push('(LOWER(u.name) LIKE LOWER(?) OR LOWER(u.email) LIKE LOWER(?) OR LOWER(COALESCE(u.student_id, \'\')) LIKE LOWER(?))');
        params.push(q, q, q);
      }

      const students = db
        .prepare(`
          SELECT
            r.id AS registration_id,
            r.status AS registration_status,
            r.registered_at,
            r.cancelled_at,
            u.id AS student_user_id,
            u.name,
            u.email,
            u.department,
            u.student_id
          FROM registrations r
          JOIN users u ON u.id = r.user_id
          WHERE ${where.join(' AND ')}
          ORDER BY r.registered_at DESC
        `)
        .all(...params);

      const counts = db
        .prepare(`
          SELECT
            COUNT(CASE WHEN status = 'confirmed' THEN 1 END) AS confirmed_count,
            COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelled_count
          FROM registrations
          WHERE event_id = ?
        `)
        .get(eventId);

      const confirmedCount = Number(counts.confirmed_count || 0);
      const availableSeats = Math.max(0, event.max_capacity - confirmedCount);
      const now = new Date();
      let registrationStatus = 'Open';
      if (event.status === 'cancelled') registrationStatus = 'Cancelled';
      else if (event.status === 'completed' || new Date(event.end_date) < now) registrationStatus = 'Completed';
      else if (availableSeats === 0) registrationStatus = 'Full';
      else if (new Date(event.registration_deadline) < now) registrationStatus = 'Deadline Passed';

      return sendSuccess(res, 200, {
        event: {
          id: event.id,
          title: event.title,
          venue: event.venue,
          eventDate: event.event_date,
          registrationDeadline: event.registration_deadline,
          maxCapacity: event.max_capacity,
          totalRegistrations: confirmedCount,
          cancelledRegistrations: Number(counts.cancelled_count || 0),
          availableSeats,
          registrationStatus
        },
        students: students.map((s) => ({
          registrationId: s.registration_id,
          status: s.registration_status,
          registeredAt: s.registered_at,
          cancelledAt: s.cancelled_at,
          userId: s.student_user_id,
          name: s.name,
          email: s.email,
          department: s.department,
          studentId: s.student_id
        }))
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = {
  createOrganizerRouter
};
