import { apiFetch, setStoredToken } from '../api.js';
import { escapeHtml, formatDate, showToast } from '../utils.js';

export async function renderNotificationsView(root, { refreshSession }) {
  root.innerHTML = `<div class="panel">Loading notifications...</div>`;

  async function render() {
    const data = await apiFetch('/api/notifications');
    const items = data.notifications || [];

    root.innerHTML = `
      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">🔔 Notifications (${data.unreadCount || 0} unread)</h3>
          ${
            data.unreadCount > 0
              ? `<button id="mark-all-read" class="btn btn-outline btn-sm">Mark All as Read</button>`
              : ''
          }
        </div>
        ${
          items.length
            ? `<div class="event-list">
                ${items
                  .map(
                    (n) => `
                  <div class="event-card" style="background:${n.isRead ? '#fff' : '#f8fafc'};border-left:4px solid ${
                    n.type === 'success' ? '#10b981' : n.type === 'warning' ? '#f59e0b' : '#2563eb'
                  };">
                    <div class="event-title-row">
                      <strong>${escapeHtml(n.title)}</strong>
                      <div class="badge-group">
                        <span style="font-size:12px;color:var(--text-muted);">${escapeHtml(formatDate(n.createdAt))}</span>
                        ${
                          !n.isRead
                            ? `<button class="btn btn-outline btn-sm" data-read-notif="${n.id}">Mark Read</button>`
                            : '<span class="chip chip-gray">Read</span>'
                        }
                      </div>
                    </div>
                    <p style="margin:6px 0 0;font-size:13.5px;color:var(--text-muted);">${escapeHtml(n.message)}</p>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : `<div class="empty-state">You have no notifications yet.</div>`
        }
      </div>
    `;

    root.querySelector('#mark-all-read')?.addEventListener('click', async () => {
      await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
      await refreshSession();
      await render();
    });

    root.querySelectorAll('[data-read-notif]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await apiFetch(`/api/notifications/${btn.dataset.readNotif}/read`, { method: 'PATCH' });
        await refreshSession();
        await render();
      });
    });
  }

  await render();
}

export async function renderProfileView(root, { user, refreshSession, navigate }) {
  root.innerHTML = `
    <div class="form-grid-2">
      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">👤 Profile Information</h3>
          <span class="chip chip-blue" style="text-transform:capitalize;">${escapeHtml(user.role)}</span>
        </div>
        <form id="profile-form">
          <div class="form-group">
            <label class="form-label">Full Name</label>
            <input name="name" class="input" value="${escapeHtml(user.name)}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Email Address</label>
            <input class="input" value="${escapeHtml(user.email)}" disabled />
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Department</label>
              <input name="department" class="input" value="${escapeHtml(user.department)}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Campus / Student ID</label>
              <input name="studentId" class="input" value="${escapeHtml(user.studentId || '')}" />
            </div>
          </div>
          <button type="submit" class="btn btn-emerald">Save Profile</button>
        </form>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">🔐 Security &amp; Password</h3>
        </div>
        <div id="pw-err" class="alert alert-error" style="display:none;"></div>
        <form id="password-form">
          <div class="form-group">
            <label class="form-label">Current Password</label>
            <input name="currentPassword" type="password" class="input" required />
          </div>
          <div class="form-group">
            <label class="form-label">New Password (8+ chars, Upper/Lower/Num/Symbol)</label>
            <input name="newPassword" type="password" class="input" required />
          </div>
          <button type="submit" class="btn btn-primary">Update Password</button>
        </form>

        <hr style="border:none;border-top:1px solid var(--border);margin:20px 0;" />
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <div>
            <strong style="font-size:13.5px;">Active Session Control</strong>
            <div style="font-size:12px;color:var(--text-muted);">Sign out securely or revoke all device tokens.</div>
          </div>
          <button id="profile-logout-btn" class="btn btn-danger btn-sm">Sign Out Page</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: fd.get('name'),
          department: fd.get('department'),
          studentId: fd.get('studentId') || null
        })
      });
      await refreshSession();
      showToast('Profile updated!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = root.querySelector('#pw-err');
    errEl.style.display = 'none';
    const fd = new FormData(e.target);
    try {
      const res = await apiFetch('/api/auth/password', {
        method: 'PUT',
        body: JSON.stringify({
          currentPassword: fd.get('currentPassword'),
          newPassword: fd.get('newPassword')
        })
      });
      if (res.token) setStoredToken(res.token);
      e.target.reset();
      showToast('Password updated! Other sessions signed out.', 'success');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  });

  root.querySelector('#profile-logout-btn').addEventListener('click', () => navigate('/logout'));
}
