import { apiFetch } from '../api.js';
import { escapeHtml, formatDate, formatTimeRange, formatCountdown, showToast } from '../utils.js';

export function renderEventCard(ev, user, { onChanged, navigate }) {
  const catClass = `cat-${String(ev.category || 'tech').toLowerCase().replace(/[^a-z]/g, '')}`;
  const initials = String(ev.category || ev.title || 'EV').slice(0, 2).toUpperCase();
  const isStudent = user?.role === 'student';

  let statusChip = '';
  if (ev.status === 'cancelled') {
    statusChip = '<span class="chip chip-red">Cancelled</span>';
  } else if (ev.isPast) {
    statusChip = '<span class="chip chip-gray">Completed</span>';
  } else if (ev.isFull) {
    statusChip = '<span class="chip chip-red">Full Capacity</span>';
  } else if (ev.isDeadlinePassed) {
    statusChip = '<span class="chip chip-amber">Deadline Passed</span>';
  } else {
    statusChip = '<span class="chip chip-green">Open</span>';
  }

  let actionBtn = '';
  if (isStudent) {
    if (ev.isRegistered) {
      actionBtn = `
        <span class="chip chip-green" style="padding:6px 12px;font-size:12.5px;">✓ Registered</span>
        ${
          !ev.isPast && ev.status === 'upcoming'
            ? `<button class="btn btn-danger btn-sm" data-cancel-event="${ev.id}">Cancel</button>`
            : ''
        }
      `;
    } else if (ev.canRegister) {
      actionBtn = `<button class="btn btn-primary btn-sm" data-register-event="${ev.id}">Register Now</button>`;
    } else {
      actionBtn = `<button class="btn btn-outline btn-sm" disabled>${ev.isFull ? 'Event Full' : ev.isDeadlinePassed ? 'Deadline Passed' : 'Unavailable'}</button>`;
    }
  } else {
    actionBtn = `<button class="btn btn-outline btn-sm" data-view-event="${ev.id}">View Details</button>`;
  }

  const tagsHtml = (ev.tags || [])
    .map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`)
    .join('');

  return `
    <div class="event-card">
      <div class="event-card-top">
        <div class="event-avatar ${catClass}">${escapeHtml(initials)}</div>
        <div class="event-body">
          <div class="event-title-row">
            <h4 class="event-title" data-view-event="${ev.id}">${escapeHtml(ev.title)}</h4>
            <div class="badge-group">
              ${statusChip}
              <span class="chip chip-gray">${ev.registeredCount}/${ev.maxCapacity} seats</span>
            </div>
          </div>
          <p class="event-desc">${escapeHtml(ev.description)}</p>
          <div class="event-meta-row">
            <span>📅 ${escapeHtml(formatDate(ev.eventDate))}</span>
            <span>🕒 ${escapeHtml(formatTimeRange(ev.eventDate, ev.endDate))}</span>
            <span>📍 ${escapeHtml(ev.venue)}</span>
            <span>⏳ Deadline: ${escapeHtml(formatDate(ev.registrationDeadline))}</span>
            ${!ev.isPast && ev.status === 'upcoming' ? `<span>⏱️ ${escapeHtml(formatCountdown(ev.eventDate))}</span>` : ''}
          </div>
          <div class="event-badges-row">
            <div class="badge-group">
              <span class="chip chip-blue">${escapeHtml(ev.category)}</span>
              <span class="chip chip-purple">${ev.learningHours || 2}h Credit</span>
              ${tagsHtml}
            </div>
          </div>
          <div class="event-footer">
            <span class="organizer-attr">By <strong>${escapeHtml(ev.organizer?.name || 'Campus Organizer')}</strong></span>
            <div class="badge-group">
              <button class="btn btn-outline btn-sm" data-view-event="${ev.id}">Details</button>
              ${actionBtn}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function wireEventCardActions(container, { navigate, onChanged }) {
  container.querySelectorAll('[data-view-event]').forEach((el) => {
    el.addEventListener('click', () => navigate(`/events/${el.dataset.viewEvent}`));
  });

  container.querySelectorAll('[data-register-event]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.registerEvent;
      btn.disabled = true;
      btn.textContent = 'Registering...';
      try {
        await apiFetch(`/api/events/${id}/register`, { method: 'POST' });
        showToast('Successfully registered for the event!', 'success');
        await onChanged();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Register Now';
      }
    });
  });

  container.querySelectorAll('[data-cancel-event]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.cancelEvent;
      btn.disabled = true;
      try {
        await apiFetch(`/api/events/${id}/register`, { method: 'DELETE' });
        showToast('Registration cancelled.', 'info');
        await onChanged();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
      }
    });
  });
}

export async function renderDashboardView(root, { user, stats, navigate, refreshSession }) {
  root.innerHTML = `<div class="panel">Loading dashboard...</div>`;
  const data = await apiFetch('/api/events?timeframe=upcoming&limit=10');
  const events = data.events || [];
  const categories = data.categories || [];

  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div>
          <div class="kpi-label">Registered Events</div>
          <div class="kpi-value">${stats.registeredEvents ?? 0}</div>
        </div>
        <div class="kpi-icon blue">📅</div>
      </div>
      <div class="kpi-card">
        <div>
          <div class="kpi-label">Completed Events</div>
          <div class="kpi-value">${stats.completedEvents ?? 0}</div>
        </div>
        <div class="kpi-icon green">✓</div>
      </div>
      <div class="kpi-card">
        <div>
          <div class="kpi-label">Learning Hours</div>
          <div class="kpi-value">${stats.learningHours ?? 0}h</div>
        </div>
        <div class="kpi-icon orange">◷</div>
      </div>
      <div class="kpi-card">
        <div>
          <div class="kpi-label">Certificates</div>
          <div class="kpi-value">${stats.certificates ?? 0}</div>
        </div>
        <div class="kpi-icon purple">★</div>
      </div>
    </div>

    <div class="hero-banner">
      <div>
        <h2 class="hero-title">Discover Amazing Events! ✨</h2>
        <p class="hero-sub">Expand your knowledge and connect with fellow students across campus.</p>
        <div class="hero-pills">
          <button class="hero-pill" id="banner-upcoming-btn">${events.length} Active Events Available</button>
          ${categories.slice(0, 3).map((c) => `<button class="hero-pill" data-cat-jump="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')}
        </div>
      </div>
      <div class="hero-bolt">⚡</div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h3 class="panel-title">🗓️ Featured Upcoming Events</h3>
        <button class="btn btn-outline btn-sm" id="view-all-events-btn">Browse All Events →</button>
      </div>
      <div class="event-list" id="featured-events-list">
        ${
          events.length
            ? events.map((ev) => renderEventCard(ev, user, { navigate })).join('')
            : '<div class="empty-state">No upcoming events right now. Check back soon!</div>'
        }
      </div>
    </div>
  `;

  root.querySelector('#view-all-events-btn').addEventListener('click', () => navigate('/events'));
  root.querySelector('#banner-upcoming-btn').addEventListener('click', () => navigate('/events'));
  root.querySelectorAll('[data-cat-jump]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(`/events?category=${encodeURIComponent(btn.dataset.catJump)}`));
  });

  wireEventCardActions(root.querySelector('#featured-events-list'), {
    navigate,
    onChanged: async () => {
      const updated = await refreshSession();
      await renderDashboardView(root, { user: updated.user, stats: updated.stats, navigate, refreshSession });
    }
  });
}
