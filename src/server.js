const env = require('./config/env');
const { createDatabase } = require('./db/database');
const { seedDatabase } = require('./db/seed');
const { createApp } = require('./app');

const db = createDatabase(env.DB_PATH);
seedDatabase(db);

const app = createApp(db);

const server = app.listen(env.PORT, () => {
  console.log(`CampusPulse Event Management System listening on http://localhost:${env.PORT}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
