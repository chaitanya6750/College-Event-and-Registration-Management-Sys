import { apiFetch } from '../api.js';
import { escapeHtml, formatDate, showToast } from '../utils.js';
import { openEventModal } from './organizer.js';

function openCreateUserModal(onCreated) {
  const modalRoot = document.getElementById('modal-root');
  modalRoot.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-card" style="max-width:480px;">
        <div class="modal-header">
          <h3>Create User / Assign Role</h3>
          <button type="button" class="btn btn-outline btn-sm" id="close-user-modal">✕</button>
        </div>
        <div id="user-modal-err" class="alert alert-error" style="display:none;"></div>
        <form id="admin-user-form">
          <div class="form-group">
            <label class="form-label">Full Name</label>
            <input name="name" class="input" required placeholder="e.g. Prof. Meera Nair" />
          </div>
          <div class="form-group">
            <label class="form-label">Email Address</label>
            <input name="email" type="email" class="input" required placeholder="meera@college.edu" />
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Role</label>
              <select name="role" class="select">
                <option value="student">student</option>
                <option value="organizer" selected>organizer</option>
                <option value="admin">admin</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Department</label>
              <input name="department" class="input" value="Computer Science" required />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Temporary Password (8+ chars, Upper/Lower/Num/Symbol)</label>
            <input name="password" type="password" class="input" required placeholder="StrongPass@123" />
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
            <button type="button" class="btn btn-outline" id="cancel-user-modal">Cancel</button>
            <button type="submit" class="btn btn-emerald">Create User</button>
          </div>
        </form>
      </div>
    </div>
  `;

  const close = () => {
    modalRoot.innerHTML = '';
  };
  modalRoot.querySelector('#close-user-modal').addEventListener('click', close);
  modalRoot.querySelector('#cancel-user-modal').addEventListener('click', close);

  modalRoot.querySelector('#admin-user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = modalRoot.querySelector('#user-modal-err');
    errEl.style.display = 'none';
    const fd = new FormData(e.target);
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: fd.get('name'),
          email: fd.get('email'),
          role: fd.get('role'),
          department: fd.get('department'),
          password: fd.get('password')
        })
      });
      showToast('User account created!', 'success');
      close();
      await onCreated();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  });
}

export async function renderAdminView(root, { user }) {
  root.innerHTML = `<div class="panel">Loading Admin Panel...</div>`;
  let activeTab = 'users';

  async function render() {
    const overview = await apiFetch('/api/admin/overview');
    const m = overview.metrics;

    root.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div><div class="kpi-label">Total Users</div><div class="kpi-value">${m.totalUsers}</div></div>
          <div class="kpi-icon blue">👤</div>
        </div>
        <div class="kpi-card">
          <div><div class="kpi-label">Total Events</div><div class="kpi-value">${m.totalEvents}</div></div>
          <div class="kpi-icon green">📅</div>
        </div>
        <div class="kpi-card">
          <div><div class="kpi-label">Confirmed Registrations</div><div class="kpi-value">${m.confirmedRegistrations}</div></div>
          <div class="kpi-icon orange">🎟️</div>
        </div>
        <div class="kpi-card">
          <div><div class="kpi-label">Seat Utilization</div><div class="kpi-value">${m.capacityUtilization}%</div></div>
          <div class="kpi-icon purple">🛡️</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <div class="tabs" style="margin-bottom:0;">
            <button class="tab-btn ${activeTab === 'users' ? 'active' : ''}" data-admin-tab="users">Users &amp; Roles (${m.totalUsers})</button>
            <button class="tab-btn ${activeTab === 'events' ? 'active' : ''}" data-admin-tab="events">All Events (${m.totalEvents})</button>
            <button class="tab-btn ${activeTab === 'audit' ? 'active' : ''}" data-admin-tab="audit">Security Audit Log</button>
          </div>
          <div class="badge-group">
            <button id="admin-new-user" class="btn btn-outline btn-sm">+ Add User</button>
            <button id="admin-new-event" class="btn btn-emerald btn-sm">+ Create Event</button>
          </div>
        </div>
        <div id="admin-tab-body">Loading...</div>
      </div>
    `;

    root.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.adminTab;
        root.querySelectorAll('[data-admin-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        loadTabBody();
      });
    });

    root.querySelector('#admin-new-user').addEventListener('click', () => openCreateUserModal(render));
    root.querySelector('#admin-new-event').addEventListener('click', () => openEventModal(null, render));

    await loadTabBody();
  }

  async function loadTabBody() {
    const body = root.querySelector('#admin-tab-body');

    if (activeTab === 'users') {
      const data = await apiFetch('/api/admin/users');
      const users = data.users || [];
      body.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name &amp; Email</th>
                <th>Department</th>
                <th>Role</th>
                <th>Activity</th>
                <th>Account Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${users
                .map(
                  (u) => `
                <tr>
                  <td>
                    <strong>${escapeHtml(u.name)}</strong>
                    <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(u.email)}</div>
                  </td>
                  <td>${escapeHtml(u.department)}</td>
                  <td>
                    <select class="select" style="width:130px;padding:5px 8px;" data-role-select="${u.id}" ${u.id === user.id ? 'disabled' : ''}>
                      <option value="student" ${u.role === 'student' ? 'selected' : ''}>student</option>
                      <option value="organizer" ${u.role === 'organizer' ? 'selected' : ''}>organizer</option>
                      <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
                    </select>
                  </td>
                  <td style="font-size:12px;color:var(--text-muted);">
                    ${u.registrationsCount} reg • ${u.organizedEventsCount} hosted
                  </td>
                  <td>
                    <span class="chip ${u.isActive ? 'chip-green' : 'chip-red'}">${u.isActive ? 'Active' : 'Suspended'}</span>
                  </td>
                  <td>
                    ${
                      u.id !== user.id
                        ? `<button class="btn btn-sm ${u.isActive ? 'btn-danger' : 'btn-emerald'}" data-toggle-status="${u.id}" data-next-active="${!u.isActive}">
                            ${u.isActive ? 'Suspend' : 'Activate'}
                           </button>`
                        : '<span class="chip chip-gray">Current Admin</span>'
                    }
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;

      body.querySelectorAll('[data-role-select]').forEach((sel) => {
        sel.addEventListener('change', async () => {
          try {
            await apiFetch(`/api/admin/users/${sel.dataset.roleSelect}/role`, {
              method: 'PATCH',
              body: JSON.stringify({ role: sel.value })
            });
            showToast('User role updated.', 'success');
            await render();
          } catch (err) {
            showToast(err.message, 'error');
            await loadTabBody();
          }
        });
      });

      body.querySelectorAll('[data-toggle-status]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await apiFetch(`/api/admin/users/${btn.dataset.toggleStatus}/status`, {
              method: 'PATCH',
              body: JSON.stringify({ isActive: btn.dataset.nextActive === 'true' })
            });
            showToast('User account status updated.', 'success');
            await render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    } else if (activeTab === 'events') {
      const data = await apiFetch('/api/admin/events');
      const events = data.events || [];
      body.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Event Title</th>
                <th>Organizer</th>
                <th>Date &amp; Venue</th>
                <th>Seats</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${events
                .map(
                  (ev) => `
                <tr>
                  <td>
                    <strong>${escapeHtml(ev.title)}</strong>
                    <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(ev.category)}</div>
                  </td>
                  <td>
                    <div>${escapeHtml(ev.organizerName)}</div>
                    <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(ev.organizerEmail)}</div>
                  </td>
                  <td>
                    <div>${escapeHtml(formatDate(ev.eventDate))}</div>
                    <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(ev.venue)}</div>
                  </td>
                  <td><strong>${ev.totalRegistrations}</strong> / ${ev.maxCapacity}</td>
                  <td><span class="chip ${ev.status === 'upcoming' ? 'chip-green' : ev.status === 'cancelled' ? 'chip-red' : 'chip-gray'}">${escapeHtml(ev.status)}</span></td>
                  <td>
                    <div class="badge-group">
                      <button class="btn btn-outline btn-sm" data-admin-edit-ev="${ev.id}">Edit</button>
                      ${
                        ev.status !== 'cancelled'
                          ? `<button class="btn btn-danger btn-sm" data-admin-cancel-ev="${ev.id}">Cancel</button>`
                          : ''
                      }
                    </div>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;

      body.querySelectorAll('[data-admin-edit-ev]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const detail = await apiFetch(`/api/events/${btn.dataset.adminEditEv}`);
          openEventModal(detail.event, render);
        });
      });

      body.querySelectorAll('[data-admin-cancel-ev]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!window.confirm('Cancel this event across the platform?')) return;
          try {
            await apiFetch(`/api/events/${btn.dataset.adminCancelEv}/cancel`, { method: 'PATCH' });
            showToast('Event cancelled.', 'info');
            await render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    } else if (activeTab === 'audit') {
      const data = await apiFetch('/api/admin/audit-logs?limit=50');
      const logs = data.logs || [];
      body.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time (UTC)</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Resource</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              ${logs
                .map(
                  (l) => `
                <tr>
                  <td style="white-space:nowrap;font-size:12px;">${escapeHtml(l.created_at)}</td>
                  <td><span class="chip chip-blue">${escapeHtml(l.action)}</span></td>
                  <td>${escapeHtml(l.actor_email || 'Anonymous')}</td>
                  <td><code>${escapeHtml(l.resource)}</code></td>
                  <td style="font-size:12px;color:var(--text-muted);">${escapeHtml(l.details || '-')}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }
  }

  await render();
}
