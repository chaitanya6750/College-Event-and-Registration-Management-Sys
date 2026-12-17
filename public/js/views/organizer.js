import { apiFetch } from '../api.js';
import { escapeHtml, formatDate, formatDateTimeLocalValue, showToast, downloadCsv } from '../utils.js';

export function openEventModal(existingEvent, onSaved) {
  const modalRoot = document.getElementById('modal-root');
  const isEdit = Boolean(existingEvent);

  const defaultStart = existingEvent
    ? formatDateTimeLocalValue(existingEvent.eventDate)
    : formatDateTimeLocalValue(new Date(Date.now() + 7 * 86400000).toISOString());
  const defaultEnd = existingEvent
    ? formatDateTimeLocalValue(existingEvent.endDate)
    : formatDateTimeLocalValue(new Date(Date.now() + 7 * 86400000 + 3 * 3600000).toISOString());
  const defaultDeadline = existingEvent
    ? formatDateTimeLocalValue(existingEvent.registrationDeadline)
    : formatDateTimeLocalValue(new Date(Date.now() + 5 * 86400000).toISOString());

  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="ev-modal-backdrop">
      <div class="modal-card">
        <div class="modal-header">
          <h3>${isEdit ? 'Edit Event' : 'Create New Event'}</h3>
          <button type="button" class="btn btn-outline btn-sm" id="close-ev-modal">✕</button>
        </div>
        <div id="ev-modal-err" class="alert alert-error" style="display:none;"></div>
        <form id="ev-modal-form">
          <div class="form-group">
            <label class="form-label">Event Title</label>
            <input name="title" class="input" required value="${escapeHtml(existingEvent?.title || '')}" placeholder="e.g. Cloud Native Architecture Workshop" />
          </div>
          <div class="form-group">
            <label class="form-label">Description</label>
            <textarea name="description" class="textarea" rows="3" required placeholder="Describe what students will learn or experience...">${escapeHtml(existingEvent?.description || '')}</textarea>
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Category</label>
              <select name="category" class="select">
                ${['Technology', 'Cultural', 'Workshop', 'Entrepreneurship', 'Academic', 'Sports']
                  .map(
                    (c) => `<option value="${c}" ${existingEvent?.category === c ? 'selected' : ''}>${c}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Venue</label>
              <input name="venue" class="input" required value="${escapeHtml(existingEvent?.venue || '')}" placeholder="e.g. Main Auditorium" />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Event Start Date &amp; Time</label>
              <input name="eventDate" type="datetime-local" class="input" required value="${defaultStart}" />
            </div>
            <div class="form-group">
              <label class="form-label">Event End Date &amp; Time</label>
              <input name="endDate" type="datetime-local" class="input" required value="${defaultEnd}" />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Registration Deadline</label>
              <input name="registrationDeadline" type="datetime-local" class="input" required value="${defaultDeadline}" />
            </div>
            <div class="form-group">
              <label class="form-label">Maximum Capacity</label>
              <input name="maxCapacity" type="number" min="1" max="10000" class="input" required value="${existingEvent?.maxCapacity || 50}" />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Learning Hours Credit</label>
              <input name="learningHours" type="number" min="1" max="100" class="input" value="${existingEvent?.learningHours || 3}" />
            </div>
            <div class="form-group">
              <label class="form-label">Tags (comma separated)</label>
              <input name="tags" class="input" value="${escapeHtml((existingEvent?.tags || []).join(', '))}" placeholder="AI, Cloud, Hands-on" />
            </div>
          </div>
          ${
            isEdit
              ? `<div class="form-group">
                  <label class="form-label">Event Status</label>
                  <select name="status" class="select">
                    <option value="upcoming" ${existingEvent.status === 'upcoming' ? 'selected' : ''}>upcoming</option>
                    <option value="completed" ${existingEvent.status === 'completed' ? 'selected' : ''}>completed</option>
                    <option value="cancelled" ${existingEvent.status === 'cancelled' ? 'selected' : ''}>cancelled</option>
                  </select>
                </div>`
              : ''
          }
          <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">
            <button type="button" class="btn btn-outline" id="cancel-ev-modal">Cancel</button>
            <button type="submit" class="btn btn-emerald">${isEdit ? 'Save Changes' : 'Create Event'}</button>
          </div>
        </form>
      </div>
    </div>
  `;

  const close = () => {
    modalRoot.innerHTML = '';
  };
  modalRoot.querySelector('#close-ev-modal').addEventListener('click', close);
  modalRoot.querySelector('#cancel-ev-modal').addEventListener('click', close);

  modalRoot.querySelector('#ev-modal-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = modalRoot.querySelector('#ev-modal-err');
    errEl.style.display = 'none';
    const fd = new FormData(e.target);

    const payload = {
      title: fd.get('title'),
      description: fd.get('description'),
      category: fd.get('category'),
      venue: fd.get('venue'),
      eventDate: new Date(fd.get('eventDate')).toISOString(),
      endDate: new Date(fd.get('endDate')).toISOString(),
      registrationDeadline: new Date(fd.get('registrationDeadline')).toISOString(),
      maxCapacity: Number(fd.get('maxCapacity')),
      learningHours: Number(fd.get('learningHours')) || 2,
      tags: String(fd.get('tags') || '')
    };
    if (isEdit && fd.get('status')) {
      payload.status = fd.get('status');
    }

    try {
      if (isEdit) {
        await apiFetch(`/api/events/${existingEvent.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        showToast('Event updated successfully.', 'success');
      } else {
        await apiFetch('/api/events', { method: 'POST', body: JSON.stringify(payload) });
        showToast('Event created successfully!', 'success');
      }
      close();
      await onSaved();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  });
}

export async function renderOrganizerView(root, { user }) {
  root.innerHTML = `<div class="panel">Loading organizer studio...</div>`;

  let selectedEventId = null;

  async function render() {
    const scopeParam = user.role === 'admin' ? '?scope=all' : '';
    const data = await apiFetch(`/api/organizer/events${scopeParam}`);
    const events = data.events || [];
    const summary = data.summary || { totalEvents: 0, openEvents: 0, totalRegistrations: 0, totalCapacity: 0 };
    const fillPct = summary.totalCapacity > 0 ? Math.round((summary.totalRegistrations / summary.totalCapacity) * 100) : 0;

    if (!selectedEventId && events.length) {
      selectedEventId = events[0].id;
    }

    root.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div><div class="kpi-label">Managed Events</div><div class="kpi-value">${summary.totalEvents}</div></div>
          <div class="kpi-icon blue">📋</div>
        </div>
        <div class="kpi-card">
          <div><div class="kpi-label">Open for Registration</div><div class="kpi-value">${summary.openEvents}</div></div>
          <div class="kpi-icon green">✓</div>
        </div>
        <div class="kpi-card">
          <div><div class="kpi-label">Total Registrations</div><div class="kpi-value">${summary.totalRegistrations}</div></div>
          <div class="kpi-icon orange">👥</div>
        </div>
        <div class="kpi-card">
          <div><div class="kpi-label">Capacity Utilization</div><div class="kpi-value">${fillPct}%</div></div>
          <div class="kpi-icon purple">📊</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">🎯 Managed Events</h3>
          <button id="org-create-btn" class="btn btn-emerald">+ Create Event</button>
        </div>

        ${
          events.length
            ? `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Date &amp; Venue</th>
                      <th>Registrations</th>
                      <th>Available Seats</th>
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
                          <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(ev.category)} • By ${escapeHtml(ev.organizerName)}</div>
                        </td>
                        <td>
                          <div>${escapeHtml(formatDate(ev.eventDate))}</div>
                          <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(ev.venue)}</div>
                        </td>
                        <td><strong>${ev.totalRegistrations}</strong> / ${ev.maxCapacity} (${ev.fillRate}%)</td>
                        <td>${ev.availableSeats} seats left</td>
                        <td>
                          <span class="chip ${
                            ev.registrationStatus === 'Open'
                              ? 'chip-green'
                              : ev.registrationStatus === 'Cancelled'
                                ? 'chip-red'
                                : ev.registrationStatus === 'Full'
                                  ? 'chip-amber'
                                  : 'chip-gray'
                          }">${escapeHtml(ev.registrationStatus)}</span>
                        </td>
                        <td>
                          <div class="badge-group">
                            <button class="btn btn-primary btn-sm" data-view-regs="${ev.id}">Attendees</button>
                            <button class="btn btn-outline btn-sm" data-edit-ev="${ev.id}">Edit</button>
                            ${
                              ev.status !== 'cancelled'
                                ? `<button class="btn btn-danger btn-sm" data-cancel-ev="${ev.id}">Cancel</button>`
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
              </div>`
            : `<div class="empty-state">You have not created any events yet. Click "+ Create Event" to launch your first event.</div>`
        }
      </div>

      <div class="panel" id="attendees-panel">
        <div class="panel-header">
          <h3 class="panel-title" id="attendees-heading">👥 Registered Students</h3>
          <div class="badge-group">
            <input id="student-search" class="input" style="width:240px;" type="search" placeholder="Search student name or email..." />
            <select id="student-status" class="select" style="width:140px;">
              <option value="confirmed">Confirmed</option>
              <option value="cancelled">Cancelled</option>
              <option value="all">All</option>
            </select>
            <button id="export-csv-btn" class="btn btn-outline btn-sm">Export CSV</button>
          </div>
        </div>
        <div id="attendees-content">Select an event above to inspect registered students.</div>
      </div>
    `;

    root.querySelector('#org-create-btn').addEventListener('click', () => openEventModal(null, render));

    root.querySelectorAll('[data-edit-ev]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ev = events.find((item) => item.id === Number(btn.dataset.editEv));
        if (ev) openEventModal(ev, render);
      });
    });

    root.querySelectorAll('[data-cancel-ev]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!window.confirm('Cancel this event and notify all registered students?')) return;
        try {
          await apiFetch(`/api/events/${btn.dataset.cancelEv}/cancel`, { method: 'PATCH' });
          showToast('Event cancelled.', 'info');
          await render();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    root.querySelectorAll('[data-view-regs]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedEventId = Number(btn.dataset.viewRegs);
        loadAttendees();
      });
    });

    let lastLoadedStudents = [];
    let lastEventTitle = 'event';

    async function loadAttendees() {
      const contentEl = root.querySelector('#attendees-content');
      const headingEl = root.querySelector('#attendees-heading');
      if (!selectedEventId) {
        contentEl.innerHTML = `<div class="empty-state">No event selected.</div>`;
        return;
      }

      const search = root.querySelector('#student-search').value.trim();
      const status = root.querySelector('#student-status').value;
      const qs = new URLSearchParams({ status });
      if (search) qs.set('search', search);

      const res = await apiFetch(`/api/organizer/events/${selectedEventId}/registrations?${qs.toString()}`);
      lastLoadedStudents = res.students || [];
      lastEventTitle = res.event.title;

      headingEl.textContent = `👥 Registered Students — ${res.event.title} (${res.event.totalRegistrations}/${res.event.maxCapacity} seats • ${res.event.availableSeats} available)`;

      if (!lastLoadedStudents.length) {
        contentEl.innerHTML = `<div class="empty-state">No registered students matched this filter.</div>`;
        return;
      }

      contentEl.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Student Name</th>
                <th>Email</th>
                <th>Department &amp; ID</th>
                <th>Status</th>
                <th>Registered At</th>
              </tr>
            </thead>
            <tbody>
              ${lastLoadedStudents
                .map(
                  (s) => `
                <tr>
                  <td><strong>${escapeHtml(s.name)}</strong></td>
                  <td>${escapeHtml(s.email)}</td>
                  <td>${escapeHtml(s.department || '-')} ${s.studentId ? `(${escapeHtml(s.studentId)})` : ''}</td>
                  <td><span class="chip ${s.status === 'confirmed' ? 'chip-green' : 'chip-red'}">${escapeHtml(s.status)}</span></td>
                  <td>${escapeHtml(formatDate(s.registeredAt))}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    let searchTimer;
    root.querySelector('#student-search').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadAttendees, 200);
    });
    root.querySelector('#student-status').addEventListener('change', loadAttendees);
    root.querySelector('#export-csv-btn').addEventListener('click', () => {
      if (!lastLoadedStudents.length) {
        showToast('No attendee rows to export.', 'error');
        return;
      }
      downloadCsv(
        `${lastEventTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-attendees.csv`,
        ['Name', 'Email', 'Department', 'Student ID', 'Status', 'Registered At'],
        lastLoadedStudents.map((s) => [s.name, s.email, s.department, s.studentId || '', s.status, s.registeredAt])
      );
    });

    if (selectedEventId) {
      await loadAttendees();
    }
  }

  await render();
}
