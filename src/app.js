const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

const env = require('./config/env');
const { AppError, sendError, sendSuccess } = require('./utils/errors');
const { createAuthMiddleware } = require('./middleware/auth');
const { createAuthRouter } = require('./routes/auth.routes');
const { createEventsRouter } = require('./routes/events.routes');
const { createRegistrationsRouter } = require('./routes/registrations.routes');
const { createOrganizerRouter } = require('./routes/organizer.routes');
const { createAdminRouter } = require('./routes/admin.routes');
const { createNotificationsRouter } = require('./routes/notifications.routes');

function createApp(db, options = {}) {
  const app = express();
  const enableRateLimit = options.enableRateLimit ?? env.NODE_ENV !== 'test';

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"]
        }
      },
      crossOriginEmbedderPolicy: false
    })
  );

  app.use(
    cors({
      origin: true,
      credentials: true
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));

  const authLimiter = enableRateLimit
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 40,
        standardHeaders: true,
        legacyHeaders: false,
        message: {
          success: false,
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many authentication requests. Please wait a few minutes and try again.'
          }
        }
      })
    : null;

  const apiLimiter = enableRateLimit
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 600,
        standardHeaders: true,
        legacyHeaders: false
      })
    : null;

  if (apiLimiter) {
    app.use('/api', apiLimiter);
  }

  const authMiddleware = createAuthMiddleware(db);

  app.get('/api/health', (_req, res) => {
    return sendSuccess(res, 200, {
      status: 'ok',
      service: 'CampusPulse Event Management API',
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api/auth', createAuthRouter(db, authMiddleware, authLimiter));
  app.use('/api/events', createEventsRouter(db, authMiddleware));
  app.use('/api', createRegistrationsRouter(db, authMiddleware));
  app.use('/api/organizer', createOrganizerRouter(db, authMiddleware));
  app.use('/api/admin', createAdminRouter(db, authMiddleware));
  app.use('/api/notifications', createNotificationsRouter(db, authMiddleware));

  // Unknown API endpoints return structured 404 JSON
  app.use('/api', (req, _res, next) => {
    next(new AppError(404, 'ENDPOINT_NOT_FOUND', `API route ${req.method} ${req.originalUrl} not found.`));
  });

  // Serve frontend static assets
  const publicDir = path.resolve(process.cwd(), 'public');
  app.use(express.static(publicDir));

  // SPA routes fallback (clean URLs for /login, /signup, /logout, /dashboard, /events, /registrations, /organizer, /admin, etc.)
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return sendError(res, err.statusCode, err.code, err.message, err.details);
    }
    if (err.type === 'entity.parse.failed') {
      return sendError(res, 400, 'INVALID_JSON', 'Malformed JSON request body.');
    }
    if (env.NODE_ENV !== 'test') {
      console.error('Unhandled server error:', err);
    }
    return sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
  });

  return app;
}

module.exports = {
  createApp
};
