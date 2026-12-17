import { apiFetch } from '../api.js';
import { escapeHtml, formatDate, formatTimeRange, formatCountdown, showToast } from '../utils.js';
import { renderEventCard, wireEventCardActions } from './dashboard.js';

export async function renderEventsView(root, { user, navigate, refreshSession, queryParams }) {
  const initialCategory = queryParams.get('category') || 'all';
  const initialTimeframe = queryParams.get('timeframe') || 'upcoming';

  root.innerHTML = `
    <div class="panel">
      <div class="panel-header">
        <h3 class="panel-title">🔍 Browse &amp; Search Events</h3>
        <div class="tabs" id="timeframe-tabs" style="margin-bottom:0;">
          <button class="tab-btn ${initialTimeframe === 'upcoming' ? 'active' : ''}" data-tf="upcoming">Upcoming</button>
          <button class="tab-btn ${initialTimeframe === 'past' ? 'active' : ''}" data-tf="past">Past Events</button>
          <button class="tab-btn ${initialTimeframe === 'all' ? 'active' : ''}" data-tf="all">All Events</button>
        </div>
      </div>

      <div class="filters-bar">
        <input id="ev-search" class="input" type="search" placeholder="Search by title, description, venue, or tag..." />
        <select id="ev-category" class="select">
          <option value="all">All Categories</option>
        </select>
        <input id="ev-date" class="input" type="date" aria-label="Filter by event date" />
        <button id="ev-reset" class="btn btn-outline">Reset</button>
      </div>

      <div id="events-results" class="event-list">Loading events...</div>
    </div>
  `;

  let timeframe = initialTimeframe;
  const searchEl = root.querySelector('#ev-search');
  const catEl = root.querySelector('#ev-category');
  const dateEl = root.querySelector('#ev-date');
  const resultsEl = root.querySelector('#events-results');

  async function loadEvents() {
    const qs = new URLSearchParams();
    if (searchEl.value.trim()) qs.set('search', searchEl.value.trim());
    if (catEl.value && catEl.value !== 'all') qs.set('category', catEl.value);
    if (dateEl.value) qs.set('date', dateEl.value);
    qs.set('timeframe', timeframe);

    const data = await apiFetch(`/api/events?${qs.toString()}`);
    const categories = data.categories || [];
    const currentCat = catEl.value || initialCategory;
    catEl.innerHTML =
      `<option value="all">All Categories</option>` +
      categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if ([...catEl.options].some((o) => o.value === currentCat)) {
      catEl.value = currentCat;
    }

    const events = data.events || [];
    if (!events.length) {
      resultsEl.innerHTML = `<div class="empty-state">No events matched your filters. Try adjusting your search or timeframe.</div>`;
      return;
    }

    resultsEl.innerHTML = events.map((ev) => renderEventCard(ev, user, { navigate })).join('');
    wireEventCardActions(resultsEl, {
      navigate,
      onChanged: async () => {
        await refreshSession();
        await loadEvents();
      }
    });
  }

  let debounceTimer;
  searchEl.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(loadEvents, 220);
  });
  catEl.addEventListener('change', loadEvents);
  dateEl.addEventListener('change', loadEvents);

  root.querySelector('#ev-reset').addEventListener('click', () => {
    searchEl.value = '';
    catEl.value = 'all';
    dateEl.value = '';
    loadEvents();
  });

  root.querySelectorAll('[data-tf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      timeframe = btn.dataset.tf;
      root.querySelectorAll('[data-tf]').forEach((b) => b.classList.toggle('active', b === btn));
      loadEvents();
    });
  });

  await loadEvents();
}

export async function renderEventDetailView(root, { eventId, user, navigate, refreshSession }) {
  root.innerHTML = `<div class="panel">Loading event details...</div>`;
  try {
    const data = await apiFetch(`/api/events/${eventId}`);
    const ev = data.event;
    const pct = ev.maxCapacity > 0 ? Math.round((ev.registeredCount / ev.maxCapacity) * 100) : 0;
    const isStudent = user?.role === 'student';

    root.innerHTML = `
      <div style="margin-bottom:14px;">
        <button id="back-events-btn" class="btn btn-outline btn-sm">← Back to Events</button>
      </div>
      <div class="panel">
        <div class="panel-header">
          <div>
            <div class="badge-group" style="margin-bottom:8px;">
              <span class="chip chip-blue">${escapeHtml(ev.category)}</span>
              <span class="chip ${ev.status === 'cancelled' ? 'chip-red' : ev.isPast ? 'chip-gray' : 'chip-green'}">${escapeHtml(ev.effectiveStatus)}</span>
              <span class="chip chip-purple">${ev.learningHours}h Credit</span>
            </div>
            <h2 style="margin:0;font-size:24px;font-weight:800;">${escapeHtml(ev.title)}</h2>
          </div>
          <div>
            ${
              isStudent
                ? ev.isRegistered
                  ? `<div class="badge-group">
                      <span class="chip chip-green" style="padding:7px 14px;font-size:13px;">✓ Registered</span>
                      ${!ev.isPast && ev.status === 'upcoming' ? `<button id="detail-cancel-btn" class="btn btn-danger">Cancel Registration</button>` : ''}
                    </div>`
                  : ev.canRegister
                    ? `<button id="detail-register-btn" class="btn btn-primary">Register Now</button>`
                    : `<button class="btn btn-outline" disabled>${ev.isFull ? 'Event Full' : ev.isDeadlinePassed ? 'Deadline Passed' : 'Registration Closed'}</button>`
                : ''
            }
          </div>
        </div>

        <p style="font-size:14.5px;line-height:1.7;color:#334155;margin-bottom:20px;">${escapeHtml(ev.description)}</p>

        <div class="form-grid-2" style="margin-bottom:20px;">
          <div style="background:var(--surface-subtle);border:1px solid var(--border);border-radius:12px;padding:16px;">
            <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:10px;">Schedule &amp; Venue</div>
            <div style="display:flex;flex-direction:column;gap:8px;font-size:13.5px;">
              <div>📅 <strong>Date:</strong> ${escapeHtml(formatDate(ev.eventDate))}</div>
              <div>🕒 <strong>Time:</strong> ${escapeHtml(formatTimeRange(ev.eventDate, ev.endDate))}</div>
              <div>📍 <strong>Venue:</strong> ${escapeHtml(ev.venue)}</div>
              <div>⏳ <strong>Registration Deadline:</strong> ${escapeHtml(formatDate(ev.registrationDeadline))}</div>
              <div>👤 <strong>Organizer:</strong> ${escapeHtml(ev.organizer.name)} (${escapeHtml(ev.organizer.email)})</div>
            </div>
          </div>

          <div style="background:var(--surface-subtle);border:1px solid var(--border);border-radius:12px;padding:16px;">
            <div style="font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:10px;">Capacity &amp; Availability</div>
            <div style="font-size:26px;font-weight:800;margin-bottom:4px;">${ev.availableSeats} <span style="font-size:14px;font-weight:600;color:var(--text-muted);">seats left</span></div>
            <div style="font-size:13px;color:var(--text-muted);margin-bottom:8px;">${ev.registeredCount} of ${ev.maxCapacity} seats filled (${pct}%)</div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
            ${!ev.isPast && ev.status === 'upcoming' ? `<div style="margin-top:12px;font-size:13px;">⏱️ Starts in: <strong>${escapeHtml(formatCountdown(ev.eventDate))}</strong></div>` : ''}
          </div>
        </div>

        ${
          ev.tags?.length
            ? `<div class="badge-group">${ev.tags.map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join('')}</div>`
            : ''
        }
      </div>
    `;

    root.querySelector('#back-events-btn').addEventListener('click', () => navigate('/events'));

    const regBtn = root.querySelector('#detail-register-btn');
    if (regBtn) {
      regBtn.addEventListener('click', async () => {
        regBtn.disabled = true;
        try {
          await apiFetch(`/api/events/${ev.id}/register`, { method: 'POST' });
          showToast('Registered successfully!', 'success');
          await refreshSession();
          await renderEventDetailView(root, { eventId, user, navigate, refreshSession });
        } catch (err) {
          showToast(err.message, 'error');
          regBtn.disabled = false;
        }
      });
    }

    const cancelBtn = root.querySelector('#detail-cancel-btn');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', async () => {
        cancelBtn.disabled = true;
        try {
          await apiFetch(`/api/events/${ev.id}/register`, { method: 'DELETE' });
          showToast('Registration cancelled.', 'info');
          await refreshSession();
          await renderEventDetailView(root, { eventId, user, navigate, refreshSession });
        } catch (err) {
          showToast(err.message, 'error');
          cancelBtn.disabled = false;
        }
      });
    }
  } catch (err) {
    root.innerHTML = `<div class="panel"><div class="alert alert-error">${escapeHtml(err.message)}</div><button id="back-btn" class="btn btn-outline">Back to Events</button></div>`;
    root.querySelector('#back-btn').addEventListener('click', () => navigate('/events'));
  }
}
