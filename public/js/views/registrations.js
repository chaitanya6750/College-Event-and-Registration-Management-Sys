import { apiFetch } from '../api.js';
import { escapeHtml, formatDate, formatTimeRange, showToast } from '../utils.js';

export async function renderRegistrationsView(root, { navigate, refreshSession }) {
  root.innerHTML = `
    <div class="panel">
      <div class="panel-header">
        <h3 class="panel-title">🎟️ My Event Registrations</h3>
        <div class="tabs" style="margin-bottom:0;">
          <button class="tab-btn active" data-reg-filter="all">All</button>
          <button class="tab-btn" data-reg-filter="confirmed">Confirmed</button>
          <button class="tab-btn" data-reg-filter="cancelled">Cancelled</button>
        </div>
      </div>
      <div id="my-regs-list">Loading your registrations...</div>
    </div>
  `;

  let statusFilter = 'all';
  const listEl = root.querySelector('#my-regs-list');

  async function loadRegs() {
    const data = await apiFetch(`/api/registrations/my?status=${statusFilter}`);
    const regs = data.registrations || [];

    if (!regs.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <p>No registrations found in this view.</p>
          <button class="btn btn-primary btn-sm" id="browse-empty-btn">Browse Upcoming Events</button>
        </div>
      `;
      listEl.querySelector('#browse-empty-btn')?.addEventListener('click', () => navigate('/events'));
      return;
    }

    listEl.innerHTML = `
      <div class="event-list">
        ${regs
          .map(
            (r) => `
          <div class="event-card">
            <div class="event-title-row">
              <div>
                <h4 class="event-title" data-open-ev="${r.event.id}">${escapeHtml(r.event.title)}</h4>
                <div class="event-meta-row" style="margin-top:6px;margin-bottom:0;">
                  <span>📅 ${escapeHtml(formatDate(r.event.eventDate))}</span>
                  <span>🕒 ${escapeHtml(formatTimeRange(r.event.eventDate, r.event.endDate))}</span>
                  <span>📍 ${escapeHtml(r.event.venue)}</span>
                  <span>👤 ${escapeHtml(r.event.organizerName)}</span>
                </div>
              </div>
              <div class="badge-group">
                <span class="chip ${r.status === 'confirmed' ? 'chip-green' : 'chip-red'}">${r.status === 'confirmed' ? '✓ Confirmed' : 'Cancelled'}</span>
                <span class="chip chip-gray">${r.event.registeredCount}/${r.event.maxCapacity} seats</span>
              </div>
            </div>
            <div class="event-footer" style="margin-top:12px;">
              <span style="font-size:12px;color:var(--text-muted);">
                Registered on ${escapeHtml(formatDate(r.registeredAt))}
                ${r.cancelledAt ? ` • Cancelled on ${escapeHtml(formatDate(r.cancelledAt))}` : ''}
              </span>
              <div class="badge-group">
                <button class="btn btn-outline btn-sm" data-open-ev="${r.event.id}">View Event</button>
                ${
                  r.canCancel
                    ? `<button class="btn btn-danger btn-sm" data-cancel-reg="${r.id}">Cancel Registration</button>`
                    : ''
                }
              </div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    listEl.querySelectorAll('[data-open-ev]').forEach((el) => {
      el.addEventListener('click', () => navigate(`/events/${el.dataset.openEv}`));
    });

    listEl.querySelectorAll('[data-cancel-reg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await apiFetch(`/api/registrations/${btn.dataset.cancelReg}`, { method: 'DELETE' });
          showToast('Registration cancelled.', 'info');
          await refreshSession();
          await loadRegs();
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  root.querySelectorAll('[data-reg-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      statusFilter = btn.dataset.regFilter;
      root.querySelectorAll('[data-reg-filter]').forEach((b) => b.classList.toggle('active', b === btn));
      loadRegs();
    });
  });

  await loadRegs();
}
