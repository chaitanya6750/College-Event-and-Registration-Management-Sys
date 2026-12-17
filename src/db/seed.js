const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { createDatabase } = require('./database');

function addDays(days, hour = 10, minute = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

function seedProductionAdmin(db, bootstrapAdmin) {
  const { name, email, password } = bootstrapAdmin || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const validPassword =
    typeof password === 'string' &&
    password.length <= 72 &&
    (password.length >= 32 ||
      (password.length >= 8 &&
        /[A-Z]/.test(password) &&
        /[a-z]/.test(password) &&
        /[0-9]/.test(password) &&
        /[^A-Za-z0-9]/.test(password)));

  if (
    typeof name !== 'string' ||
    name.trim().length < 2 ||
    name.trim().length > 80 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
    normalizedEmail.length > 120 ||
    !validPassword
  ) {
    throw new Error(
      'Production setup requires BOOTSTRAP_ADMIN_NAME, a valid BOOTSTRAP_ADMIN_EMAIL, and a BOOTSTRAP_ADMIN_PASSWORD that is at least 32 characters or meets the standard password rules.'
    );
  }

  const passwordHash = bcrypt.hashSync(password, env.BCRYPT_ROUNDS);
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, department)
      VALUES (?, ?, ?, 'admin', 'Administration')
    `).run(name.trim(), normalizedEmail, passwordHash);

    db.prepare(`
      INSERT INTO audit_logs (user_id, actor_email, action, resource, details)
      VALUES (?, ?, 'SYSTEM_BOOTSTRAP', 'database', 'Initial administrator created')
    `).run(result.lastInsertRowid, normalizedEmail);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function seedDatabase(db, options = {}) {
  const existingUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (existingUsers.count > 0) {
    return false;
  }

  const environment = options.environment || env.NODE_ENV;
  if (environment === 'production') {
    seedProductionAdmin(db, options.bootstrapAdmin || {
      name: env.BOOTSTRAP_ADMIN_NAME,
      email: env.BOOTSTRAP_ADMIN_EMAIL,
      password: env.BOOTSTRAP_ADMIN_PASSWORD
    });
    return true;
  }

  const rounds = env.BCRYPT_ROUNDS;
  const adminHash = bcrypt.hashSync('Admin@1234', rounds);
  const orgHash = bcrypt.hashSync('Organizer@123', rounds);
  const studentHash = bcrypt.hashSync('Student@123', rounds);

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, department, student_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const adminId = insertUser.run('Arvind Kumar', 'admin@college.edu', adminHash, 'admin', 'Administration', 'ADM-001').lastInsertRowid;
  const sarahId = insertUser.run('Dr. Sarah Johnson', 'sarah.johnson@college.edu', orgHash, 'organizer', 'Computer Science', 'FAC-104').lastInsertRowid;
  const culturalId = insertUser.run('Cultural Committee', 'cultural@college.edu', orgHash, 'organizer', 'Student Affairs', 'ORG-202').lastInsertRowid;
  const aaravId = insertUser.run('Aarav Sharma', 'student@college.edu', studentHash, 'student', 'Computer Science', 'CS2026011').lastInsertRowid;
  const priyaId = insertUser.run('Priya Patel', 'priya.patel@college.edu', studentHash, 'student', 'Electronics', 'EC2026042').lastInsertRowid;
  const rohanId = insertUser.run('Rohan Verma', 'rohan.verma@college.edu', studentHash, 'student', 'Mechanical', 'ME2026019').lastInsertRowid;

  const insertEvent = db.prepare(`
    INSERT INTO events (
      title, description, category, venue, event_date, end_date,
      registration_deadline, max_capacity, learning_hours, tags, status, organizer_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const blockchainId = insertEvent.run(
    'Blockchain Technology Workshop',
    'Learn the fundamentals of distributed ledgers, smart contracts, and build your first decentralized application (DApp) with hands-on mentoring.',
    'Technology',
    'Tech Lab A',
    addDays(7, 10, 0),
    addDays(7, 16, 0),
    addDays(5, 23, 59),
    60,
    6,
    JSON.stringify(['Blockchain', 'Cryptocurrency', 'Web3']),
    'upcoming',
    sarahId
  ).lastInsertRowid;

  const culturalEventId = insertEvent.run(
    'Cultural Night 2026',
    'Join us for an unforgettable evening of live music, classical and contemporary dance performances, theatre showcases, and campus celebrations.',
    'Cultural',
    'Main Auditorium',
    addDays(12, 18, 0),
    addDays(12, 22, 0),
    addDays(10, 23, 59),
    200,
    4,
    JSON.stringify(['Music', 'Dance', 'Art']),
    'upcoming',
    culturalId
  ).lastInsertRowid;

  const aiBootcampId = insertEvent.run(
    'AI & Machine Learning Bootcamp',
    'Deep-dive practical workshop covering neural networks, prompt engineering, model evaluation, and deploying ML inference pipelines.',
    'Workshop',
    'Innovation Center 301',
    addDays(18, 9, 30),
    addDays(18, 17, 30),
    addDays(15, 23, 59),
    45,
    8,
    JSON.stringify(['AI', 'Machine Learning', 'Python']),
    'upcoming',
    sarahId
  ).lastInsertRowid;

  insertEvent.run(
    'Startup Pitch Competition',
    'Present your venture ideas to alumni founders and angel investors. Top three teams receive campus incubation grants and cloud credits.',
    'Entrepreneurship',
    'Seminar Hall B',
    addDays(25, 14, 0),
    addDays(25, 18, 30),
    addDays(20, 23, 59),
    30,
    5,
    JSON.stringify(['Startups', 'Pitch', 'Innovation']),
    'upcoming',
    sarahId
  );

  const roboticsId = insertEvent.run(
    'Robotics Sprint Lab',
    'Intensive micro-cohort robotics debugging and autonomous sensor fusion session with limited workbench seats.',
    'Technology',
    'Robotics Arena',
    addDays(4, 11, 0),
    addDays(4, 15, 0),
    addDays(3, 23, 59),
    3,
    4,
    JSON.stringify(['Robotics', 'Embedded', 'IoT']),
    'upcoming',
    sarahId
  ).lastInsertRowid;

  const pastExpoId = insertEvent.run(
    'Annual Science & Innovation Expo',
    'Showcase of student research posters, hardware prototypes, and interdisciplinary capstone demos across engineering departments.',
    'Academic',
    'Exhibition Hall',
    addDays(-25, 10, 0),
    addDays(-25, 17, 0),
    addDays(-28, 23, 59),
    150,
    6,
    JSON.stringify(['Research', 'Science', 'Showcase']),
    'completed',
    culturalId
  ).lastInsertRowid;

  const pastSecId = insertEvent.run(
    'Web Security & AppSec Seminar',
    'Hands-on walkthrough of OWASP Top 10 vulnerabilities, JWT hardening, bcrypt password hashing, and secure API design.',
    'Technology',
    'Cyber Lab 2',
    addDays(-12, 13, 0),
    addDays(-12, 17, 0),
    addDays(-14, 23, 59),
    80,
    4,
    JSON.stringify(['Security', 'OWASP', 'JWT']),
    'completed',
    sarahId
  ).lastInsertRowid;

  const insertReg = db.prepare(`
    INSERT INTO registrations (event_id, user_id, status)
    VALUES (?, ?, 'confirmed')
  `);

  insertReg.run(culturalEventId, aaravId);
  insertReg.run(pastExpoId, aaravId);
  insertReg.run(pastSecId, aaravId);

  insertReg.run(blockchainId, priyaId);
  insertReg.run(culturalEventId, priyaId);
  insertReg.run(aiBootcampId, priyaId);
  insertReg.run(roboticsId, priyaId);

  insertReg.run(blockchainId, rohanId);
  insertReg.run(roboticsId, rohanId);

  const insertNotif = db.prepare(`
    INSERT INTO notifications (user_id, title, message, type)
    VALUES (?, ?, ?, ?)
  `);

  insertNotif.run(
    aaravId,
    'Registration Confirmed: Cultural Night 2026',
    'Your seat for Cultural Night 2026 at Main Auditorium is confirmed.',
    'success'
  );
  insertNotif.run(
    aaravId,
    'Upcoming Deadline Alert',
    'Registration for Robotics Sprint Lab closes in 3 days. Only 1 seat remaining!',
    'warning'
  );

  db.prepare(`
    INSERT INTO audit_logs (user_id, actor_email, action, resource, details)
    VALUES (?, ?, 'SYSTEM_SEED', 'database', 'Initial users, events, and registrations seeded')
  `).run(adminId, 'admin@college.edu');

  return true;
}

if (require.main === module) {
  const db = createDatabase(env.DB_PATH);
  const seeded = seedDatabase(db);
  console.log(seeded ? 'Database seeded successfully.' : 'Database already contains data; skipped seeding.');
  db.close();
}

module.exports = {
  seedDatabase
};
