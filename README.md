# CampusPulse — College Event & Registration Management System (Assignment 3)

A full-stack, security-hardened **College Event & Registration Management System** built with **Node.js**, **Express 5**, **SQLite (`node:sqlite`)**, **bcrypt**, **JWT**, and a modern role-based frontend portal featuring dedicated **Sign In**, **Sign Up**, **Sign Out**, **Student Dashboard**, **Organizer Studio**, and **Admin Panel** routes.

---

## Features & Functional Requirements Covered

### 1. Authentication, Security & Roles (`student`, `organizer`, `admin`)
- **Dedicated Auth Pages**: `/login` (Sign In), `/signup` (Student Sign Up with live 5-rule password strength meter), and `/logout` (Sign Out current session or all devices).
- **bcrypt Password Hashing**: 12-round salted `bcryptjs` password storage + complexity validation (8+ chars, uppercase, lowercase, number, symbol).
- **JWT + HttpOnly Cookies + Server-Side Token Revocation**: Signed JWTs with `jti` claim stored in `httpOnly` `SameSite=Lax` cookies (and `Authorization: Bearer` support). Logging out immediately revokes the token `jti` in `revoked_tokens`, preventing reuse.
- **Brute-Force Protection**: Rate-limited `/api/auth/*` endpoints + automatic 15-minute account lockout after 5 failed login attempts.
- **Security Headers & Validation**: `helmet` CSP/headers, `zod` schema validation, `audit_logs` trail for logins, signups, logouts, registrations, role changes, and event updates.

### 2. Event Management & Search
- Organizers and Admins can create events with title, description, category, venue, start/end dates, registration deadline, maximum capacity, learning hours, and tags.
- Update or cancel events (with automatic notifications to registered students).
- Filter & display **upcoming** and **past** events; search by **title**, **category**, **venue/tags**, or **date** (`YYYY-MM-DD`).
- Enforces date validation (`registrationDeadline <= eventDate < endDate`) and capacity rules (`maxCapacity` cannot drop below current confirmed registrations).

### 3. Event Registration
- Students can register for upcoming events inside an **atomic SQLite transaction** (`BEGIN IMMEDIATE`) to prevent race-condition overbooking.
- Blocks duplicate registrations (`409 DUPLICATE_REGISTRATION`), registrations after the deadline (`409 DEADLINE_PASSED`), full events (`409 EVENT_FULL`), and cancelled/past events.
- Students can view **only their own** registrations (`/registrations` / `GET /api/registrations/my`) and cancel registrations when permitted.

### 4. Organizer Studio (`/organizer`) & Admin Panel (`/admin`)
- **Organizer Studio**: Create/edit/cancel owned events, track total registrations, available seats, fill rate, and registration status (`Open`, `Full`, `Deadline Passed`, `Cancelled`, `Completed`), search registered students by **name or email**, and export attendee lists to CSV.
- **Admin Panel**: System-wide KPIs, create users with any role, promote/demote roles (`student`, `organizer`, `admin`), suspend/activate accounts (immediately invalidating active tokens), manage all events across organizers, and inspect security audit logs.

---

## Quick Start

### Prerequisites
- **Node.js v22.13+** (uses built-in `node:sqlite` — verified on Node v26.15.0)

### Installation & Run
```bash
npm install
npm run seed
npm start
```
Open **http://localhost:4000** in your browser.

### Run Automated Tests
```bash
npm test
```

---

## Seeded Demo Credentials

These credentials are for local development only. Production starts with no demo accounts or sample events; configure a bootstrap administrator as described in the Render section.

| Role | Email | Password |
| :--- | :--- | :--- |
| **Student** | `student@college.edu` | `Student@123` |
| **Organizer** | `sarah.johnson@college.edu` | `Organizer@123` |
| **Organizer** | `cultural@college.edu` | `Organizer@123` |
| **Admin** | `admin@college.edu` | `Admin@1234` |

---

## Deploy to Render

The included [`render.yaml`](./render.yaml) deploys the frontend and API together as one Node web service, so they share the same origin. It uses Render's free instance, which has an ephemeral filesystem: **the SQLite database and all user/event data can be lost whenever Render restarts or redeploys the service**, and the service may spin down when idle. Use this setup for demos only, not production data.

1. Push the project to a GitHub repository.
2. In Render, choose **New → Blueprint**, connect the repository, and apply the `render.yaml` blueprint.
3. The first production start creates a `CampusPulse Admin` account with email `admin@college.edu`. Render generates the initial admin password and stores it in the service's `BOOTSTRAP_ADMIN_PASSWORD` environment variable. Retrieve it from Render's Environment page; do not commit or share it.
4. Wait for the deploy to pass its `/api/health` check, then open the Render service URL and sign in. Change the generated password after signing in.

The blueprint generates a persistent `JWT_SECRET` and enables secure cookies. Production creates only this administrator; it does not create the publicly documented demo accounts.

For real use, switch to persistent storage before entering valuable data. A persistent SQLite file requires a Render plan that supports a persistent disk; alternatively, migrate the app to a managed database.

---

## Frontend Routes
- `/login` — Sign In page
- `/signup` — Student Sign Up page
- `/logout` — Secure Sign Out & All-Device Revocation page
- `/dashboard` — Student Dashboard (KPI cards, Discover banner, Featured Upcoming Events)
- `/events` — Browse & search upcoming/past events by title, category, or date
- `/events/:id` — Event detail, capacity progress, countdown, and registration
- `/registrations` — Student's own event registrations & cancellation
- `/notifications` — In-app notification center
- `/profile` — Profile editor & secure password change
- `/organizer` — Organizer Studio (`organizer` & `admin`)
- `/admin` — Admin Panel (`admin` only)

---

## API Endpoints

### Auth & Profile
- `POST /api/auth/register` — Student signup
- `POST /api/auth/login` — Sign in
- `POST /api/auth/logout` — Revoke current JWT & clear cookie
- `POST /api/auth/logout-all` — Invalidate all active sessions for user
- `GET /api/auth/me` — Current user & summary stats
- `PUT /api/auth/profile` — Update profile
- `PUT /api/auth/password` — Change password

### Events & Registrations
- `GET /api/events` — List/search events (`search`, `category`, `date`, `timeframe`, `status`)
- `GET /api/events/:id` — Event details
- `POST /api/events` — Create event (`organizer`, `admin`)
- `PUT /api/events/:id` — Update event (`owner organizer` or `admin`)
- `PATCH /api/events/:id/cancel` & `DELETE /api/events/:id` — Cancel event
- `POST /api/events/:id/register` — Student registers for event
- `DELETE /api/events/:id/register` & `DELETE /api/registrations/:id` — Student cancels registration
- `GET /api/registrations/my` — Student views own registrations

### Organizer & Admin Dashboards
- `GET /api/organizer/events` — Managed events with seat & registration metrics
- `GET /api/organizer/events/:id/registrations` — List & search registered students by name/email
- `GET /api/admin/overview` — Platform metrics & recent audit summary
- `GET /api/admin/users` | `POST /api/admin/users` — List or create users
- `PATCH /api/admin/users/:id/role` | `PATCH /api/admin/users/:id/status` — Change role or suspend/activate
- `GET /api/admin/events` — View all events across all organizers
- `GET /api/admin/audit-logs` — Security audit trail
