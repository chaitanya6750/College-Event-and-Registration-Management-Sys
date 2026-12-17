function recordAudit(db, { userId = null, actorEmail = null, action, resource, details = null, ipAddress = null }) {
  try {
    const stmt = db.prepare(`
      INSERT INTO audit_logs (user_id, actor_email, action, resource, details, ip_address)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      userId,
      actorEmail,
      action,
      resource,
      typeof details === 'string' ? details : details ? JSON.stringify(details) : null,
      ipAddress
    );
  } catch (err) {
    // Audit logging must not crash main request flow
    if (process.env.NODE_ENV !== 'test') {
      console.error('Audit log failure:', err.message);
    }
  }
}

function createNotification(db, { userId, title, message, type = 'info' }) {
  try {
    const stmt = db.prepare(`
      INSERT INTO notifications (user_id, title, message, type)
      VALUES (?, ?, ?, ?)
    `);
    stmt.run(userId, title, message, type);
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('Notification insert failure:', err.message);
    }
  }
}

module.exports = {
  recordAudit,
  createNotification
};
