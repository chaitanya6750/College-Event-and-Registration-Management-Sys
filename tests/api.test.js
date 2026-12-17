process.env.NODE_ENV = 'test';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../src/db/database');
const { seedDatabase } = require('../src/db/seed');
const { createApp } = require('../src/app');

function futureIso(daysOffset, hour = 10) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysOffset);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

function pastIso(daysOffset, hour = 10) {
  return futureIso(-Math.abs(daysOffset), hour);
}

describe('College Event & Registration Management System API', () => {
  let db;
  let server;
  let baseUrl;

  let studentToken;
  let student2Token;
  let organizer1Token;
  let organizer2Token;
  let adminToken;
  let createdEventId;

  async function req(path, { method = 'GET', token = null, body = null } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
    const json = await res.json();
    return { status: res.status, headers: res.headers, json };
  }

  before(async () => {
    db = createDatabase(':memory:');
    seedDatabase(db);
    const app = createApp(db, { enableRateLimit: false });
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  it('1. Registers a new student with bcrypt password hashing and forces student role', async () => {
    const weak = await req('/api/auth/register', {
      method: 'POST',
      body: { name: 'Weak Pass', email: 'weak@college.edu', password: '123' }
    });
    assert.equal(weak.status, 422);
    assert.equal(weak.json.error.code, 'VALIDATION_ERROR');

    const res = await req('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Test Student One',
        email: 'teststudent1@college.edu',
        password: 'StrongPassword@1',
        department: 'Computer Science'
      }
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.data.user.role, 'student');
    assert.ok(res.json.data.token);
    studentToken = res.json.data.token;

    // Verify password is stored hashed with bcrypt, never plaintext
    const row = db.prepare('SELECT password_hash FROM users WHERE email = ?').get('teststudent1@college.edu');
    assert.ok(row.password_hash.startsWith('$2'));
    assert.notEqual(row.password_hash, 'StrongPassword@1');

    // Duplicate email rejected
    const dup = await req('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Duplicate',
        email: 'teststudent1@college.edu',
        password: 'StrongPassword@1'
      }
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error.code, 'EMAIL_EXISTS');
  });

  it('2. Logs in seeded roles, enforces lockout after 5 failures, and revokes JWT on logout', async () => {
    // Sign in seeded admin & organizers & student2
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@college.edu', password: 'Admin@1234' }
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.json.data.token;

    const org1Login = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'sarah.johnson@college.edu', password: 'Organizer@123' }
    });
    assert.equal(org1Login.status, 200);
    organizer1Token = org1Login.json.data.token;

    const org2Login = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'cultural@college.edu', password: 'Organizer@123' }
    });
    assert.equal(org2Login.status, 200);
    organizer2Token = org2Login.json.data.token;

    const stu2Login = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'priya.patel@college.edu', password: 'Student@123' }
    });
    assert.equal(stu2Login.status, 200);
    student2Token = stu2Login.json.data.token;

    // Logout revokes token server-side
    const tempLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'rohan.verma@college.edu', password: 'Student@123' }
    });
    const tempToken = tempLogin.json.data.token;
    const logoutRes = await req('/api/auth/logout', { method: 'POST', token: tempToken });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await req('/api/auth/me', { token: tempToken });
    assert.equal(afterLogout.status, 401);
    assert.equal(afterLogout.json.error.code, 'TOKEN_REVOKED');

    // Brute force lockout on 5 failed attempts
    for (let i = 0; i < 5; i += 1) {
      await req('/api/auth/login', {
        method: 'POST',
        body: { email: 'rohan.verma@college.edu', password: 'WrongPassword!1' }
      });
    }
    const lockedAttempt = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'rohan.verma@college.edu', password: 'Student@123' }
    });
    assert.equal(lockedAttempt.status, 423);
    assert.equal(lockedAttempt.json.error.code, 'ACCOUNT_LOCKED');
  });

  it('3. Enforces RBAC and date/capacity validation on event management', async () => {
    // Student cannot create event
    const forbiddenCreate = await req('/api/events', {
      method: 'POST',
      token: studentToken,
      body: {
        title: 'Unauthorized Event',
        description: 'Students should not create events.',
        category: 'Technology',
        venue: 'Hall A',
        eventDate: futureIso(10),
        registrationDeadline: futureIso(8),
        maxCapacity: 20
      }
    });
    assert.equal(forbiddenCreate.status, 403);

    // Invalid date validation (deadline after eventDate)
    const badDeadline = await req('/api/events', {
      method: 'POST',
      token: organizer1Token,
      body: {
        title: 'Bad Deadline Event',
        description: 'Registration deadline is after start date.',
        category: 'Technology',
        venue: 'Hall A',
        eventDate: futureIso(5),
        registrationDeadline: futureIso(7),
        maxCapacity: 20
      }
    });
    assert.equal(badDeadline.status, 422);
    assert.equal(badDeadline.json.error.code, 'INVALID_DEADLINE');

    // Organizer 1 creates valid event with capacity 1
    const created = await req('/api/events', {
      method: 'POST',
      token: organizer1Token,
      body: {
        title: 'Quantum Computing Micro-Lab',
        description: 'Hands-on quantum gates and circuit simulator workshop for students.',
        category: 'Technology',
        venue: 'Quantum Room 101',
        eventDate: futureIso(9),
        endDate: futureIso(9, 14),
        registrationDeadline: futureIso(8),
        maxCapacity: 1,
        tags: ['Quantum', 'Physics']
      }
    });
    assert.equal(created.status, 201);
    createdEventId = created.json.data.event.id;

    // Organizer 2 cannot edit Organizer 1's event
    const crossOrgUpdate = await req(`/api/events/${createdEventId}`, {
      method: 'PUT',
      token: organizer2Token,
      body: { title: 'Hijacked Title' }
    });
    assert.equal(crossOrgUpdate.status, 403);

    // Invalid ID returns meaningful 400
    const badId = await req('/api/events/not-a-number');
    assert.equal(badId.status, 400);
    assert.equal(badId.json.error.code, 'INVALID_ID');
  });

  it('4. Searches and filters upcoming and past events by title, category, and date', async () => {
    const upcoming = await req('/api/events?timeframe=upcoming');
    assert.equal(upcoming.status, 200);
    assert.ok(upcoming.json.data.events.some((e) => e.id === createdEventId));

    const past = await req('/api/events?timeframe=past');
    assert.equal(past.status, 200);
    assert.ok(past.json.data.events.length >= 2);
    assert.ok(past.json.data.events.every((e) => e.isPast));

    const bySearch = await req('/api/events?search=Quantum&category=Technology');
    assert.equal(bySearch.status, 200);
    assert.equal(bySearch.json.data.events.length, 1);
    assert.equal(bySearch.json.data.events[0].id, createdEventId);

    const eventDatePrefix = futureIso(9).slice(0, 10);
    const byDate = await req(`/api/events?date=${eventDatePrefix}`);
    assert.equal(byDate.status, 200);
    assert.ok(byDate.json.data.events.some((e) => e.id === createdEventId));
  });

  it('5. Enforces registration rules: success, duplicate prevention, full capacity, deadline passed, and cancellation', async () => {
    // Student 1 registers
    const reg1 = await req(`/api/events/${createdEventId}/register`, {
      method: 'POST',
      token: studentToken
    });
    assert.equal(reg1.status, 201);

    // Duplicate registration rejected
    const dup = await req(`/api/events/${createdEventId}/register`, {
      method: 'POST',
      token: studentToken
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error.code, 'DUPLICATE_REGISTRATION');

    // Student 2 rejected because maxCapacity = 1
    const full = await req(`/api/events/${createdEventId}/register`, {
      method: 'POST',
      token: student2Token
    });
    assert.equal(full.status, 409);
    assert.equal(full.json.error.code, 'EVENT_FULL');

    // Student views only their own registrations
    const myRegs = await req('/api/registrations/my', { token: studentToken });
    assert.equal(myRegs.status, 200);
    assert.equal(myRegs.json.data.registrations.length, 1);
    assert.equal(myRegs.json.data.registrations[0].event.id, createdEventId);

    const regId = myRegs.json.data.registrations[0].id;

    // Student 2 cannot cancel Student 1's registration
    const hijackCancel = await req(`/api/registrations/${regId}`, {
      method: 'DELETE',
      token: student2Token
    });
    assert.equal(hijackCancel.status, 403);

    // Student 1 cancels own registration, freeing seat for Student 2
    const cancel1 = await req(`/api/events/${createdEventId}/register`, {
      method: 'DELETE',
      token: studentToken
    });
    assert.equal(cancel1.status, 200);

    const reg2 = await req(`/api/events/${createdEventId}/register`, {
      method: 'POST',
      token: student2Token
    });
    assert.equal(reg2.status, 201);

    // Passed deadline check (insert an upcoming event whose deadline already passed)
    const expiredDeadlineId = db.prepare(`
      INSERT INTO events (title, description, category, venue, event_date, end_date, registration_deadline, max_capacity, organizer_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'Closed Deadline Event',
      'Deadline already expired yesterday.',
      'Workshop',
      'Room 202',
      futureIso(4),
      futureIso(4, 14),
      pastIso(1),
      25,
      2
    ).lastInsertRowid;

    const afterDeadline = await req(`/api/events/${expiredDeadlineId}/register`, {
      method: 'POST',
      token: studentToken
    });
    assert.equal(afterDeadline.status, 409);
    assert.equal(afterDeadline.json.error.code, 'DEADLINE_PASSED');
  });

  it('6. Supports organizer dashboard APIs and student search by name or email', async () => {
    const orgEvents = await req('/api/organizer/events', { token: organizer1Token });
    assert.equal(orgEvents.status, 200);
    const target = orgEvents.json.data.events.find((e) => e.id === createdEventId);
    assert.ok(target);
    assert.equal(target.totalRegistrations, 1);
    assert.equal(target.availableSeats, 0);
    assert.equal(target.registrationStatus, 'Full');

    // Search registered student by name/email
    const searchByName = await req(`/api/organizer/events/${createdEventId}/registrations?search=Priya`, {
      token: organizer1Token
    });
    assert.equal(searchByName.status, 200);
    assert.equal(searchByName.json.data.students.length, 1);
    assert.equal(searchByName.json.data.students[0].email, 'priya.patel@college.edu');

    const searchNoMatch = await req(`/api/organizer/events/${createdEventId}/registrations?search=nonexistent`, {
      token: organizer1Token
    });
    assert.equal(searchNoMatch.status, 200);
    assert.equal(searchNoMatch.json.data.students.length, 0);

    // Organizer 2 cannot view Organizer 1's attendees
    const forbiddenOrg = await req(`/api/organizer/events/${createdEventId}/registrations`, {
      token: organizer2Token
    });
    assert.equal(forbiddenOrg.status, 403);
  });

  it('7. Supports admin panel user/role management, event cancellation, and audit logs', async () => {
    const overview = await req('/api/admin/overview', { token: adminToken });
    assert.equal(overview.status, 200);
    assert.ok(overview.json.data.metrics.totalUsers >= 7);

    // Admin creates a new organizer user
    const newOrg = await req('/api/admin/users', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Prof. Vikram Rao',
        email: 'vikram@college.edu',
        password: 'Vikram@123',
        role: 'organizer',
        department: 'AI & Data Science'
      }
    });
    assert.equal(newOrg.status, 201);
    assert.equal(newOrg.json.data.user.role, 'organizer');

    // Admin suspends student1 and verifies token is immediately blocked
    const usersList = await req('/api/admin/users?search=teststudent1@college.edu', { token: adminToken });
    const stu1Id = usersList.json.data.users[0].id;

    const suspend = await req(`/api/admin/users/${stu1Id}/status`, {
      method: 'PATCH',
      token: adminToken,
      body: { isActive: false }
    });
    assert.equal(suspend.status, 200);
    assert.equal(suspend.json.data.user.isActive, false);

    const blockedMe = await req('/api/auth/me', { token: studentToken });
    assert.equal(blockedMe.status, 403);
    assert.equal(blockedMe.json.error.code, 'ACCOUNT_SUSPENDED');

    // Admin cancels event
    const cancelEv = await req(`/api/events/${createdEventId}/cancel`, {
      method: 'PATCH',
      token: adminToken
    });
    assert.equal(cancelEv.status, 200);
    assert.equal(cancelEv.json.data.event.status, 'cancelled');

    // Admin views audit logs
    const logs = await req('/api/admin/audit-logs', { token: adminToken });
    assert.equal(logs.status, 200);
    assert.ok(logs.json.data.logs.some((l) => l.action === 'ADMIN_USER_SUSPENDED'));
  });

  it('8. Serves the frontend and API health check for deployment', async () => {
    const home = await fetch(baseUrl);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /text\/html/);

    const frontendModule = await fetch(`${baseUrl}/js/app.js`);
    assert.equal(frontendModule.status, 200);
    assert.match(frontendModule.headers.get('content-type'), /javascript/);

    const health = await req('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.data.status, 'ok');
  });
});

describe('Production bootstrap', () => {
  it('creates only the explicitly configured administrator, not demo accounts', () => {
    const productionDb = createDatabase(':memory:');
    try {
      assert.equal(seedDatabase(productionDb, {
        environment: 'production',
        bootstrapAdmin: {
          name: 'Render Administrator',
          email: 'ADMIN@COLLEGE.EDU',
          password: 'long-password'.repeat(3)
        }
      }), true);

      const users = productionDb.prepare('SELECT name, email, role, password_hash FROM users').all();
      assert.equal(users.length, 1);
      assert.equal(users[0].email, 'admin@college.edu');
      assert.equal(users[0].role, 'admin');
      assert.notEqual(users[0].password_hash, 'StrongAdmin@123');
      assert.ok(users[0].password_hash.startsWith('$2'));
      assert.equal(productionDb.prepare('SELECT COUNT(*) AS count FROM events').get().count, 0);
    } finally {
      productionDb.close();
    }
  });

  it('fails clearly when bootstrap administrator credentials are missing or weak', () => {
    const productionDb = createDatabase(':memory:');
    try {
      assert.throws(
        () => seedDatabase(productionDb, { environment: 'production', bootstrapAdmin: {} }),
        /BOOTSTRAP_ADMIN_NAME/
      );
      assert.equal(productionDb.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
    } finally {
      productionDb.close();
    }
  });
});
