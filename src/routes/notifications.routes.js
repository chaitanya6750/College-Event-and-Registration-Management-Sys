const express = require('express');
const { AppError, sendSuccess, parsePositiveIntId } = require('../utils/errors');

function createNotificationsRouter(db, authMiddleware) {
  const router = express.Router();
  const { authenticate } = authMiddleware;

  router.use(authenticate);

  router.get('/', (req, res) => {
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30')
      .all(req.user.id);
    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return sendSuccess(res, 200, {
      notifications: notifications.map((n) => ({
        id: n.id,
        title: n.title,
        message: n.message,
        type: n.type,
        isRead: Boolean(n.is_read),
        createdAt: n.created_at
      })),
      unreadCount
    });
  });

  router.patch('/read-all', (req, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
    return sendSuccess(res, 200, { message: 'All notifications marked as read.' });
  });

  router.patch('/:id/read', (req, res, next) => {
    try {
      const id = parsePositiveIntId(req.params.id, 'Notification ID');
      const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(id);
      if (!notif) {
        throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
      }
      if (notif.user_id !== req.user.id) {
        throw new AppError(403, 'FORBIDDEN', 'You cannot modify another user notification.');
      }
      db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(id);
      return sendSuccess(res, 200, { message: 'Notification marked as read.' });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = {
  createNotificationsRouter
};
