import { apiFetch, setStoredToken } from './api.js';
import { escapeHtml, getInitials, showToast } from './utils.js';
import { renderLoginView, renderSignupView, renderLogoutView } from './views/auth.js';
import { renderDashboardView } from './views/dashboard.js';
import { renderEventsView, renderEventDetailView } from './views/events.js';
import { renderRegistrationsView } from './views/registrations.js';
import { renderOrganizerView } from './views/organizer.js';
import { renderAdminView } from './views/admin.js';
import { renderNotificationsView, renderProfileView } from './views/profile.js';

const appRoot = document.getElementById('app');

const state = {
  user: null,
  stats: {}
};

function navigate(path) {
  if (window.location.pathname + window.location.search !== path) {
    window.history.pushState({}, '', path);
  }
  renderRoute();
}

async function refreshSession() {
  try {
    const data = await apiFetch('/api/auth/me');
    state.user = data.user;
    state.stats = data.stats || {};
    return data;
  } catch {
    state.user = null;
    state.stats = {};
    setStoredToken(null);
    return null;
  }
}

function getPageMeta(pathname) {
  if (pathname === '/events') return { title: 'Browse Events', sub: 'Search and filter upcoming and past campus events' };
  if (pathname.startsWith('/events/')) return { title: 'Event Details', sub: 'Schedule, capacity, deadline, and registration' };
  if (pathname === '/registrations') return { title: 'My Registrations', sub: 'Track your confirmed and cancelled event seats' };
  if (pathname === '/notifications') return { title: 'Notifications', sub: 'Registration confirmations and event alerts' };
  if (pathname === '/profile') return { title: 'Profile & Security', sub: 'Manage account details and active sessions' };
  if (pathname === '/organizer') return { title: 'Organizer Studio', sub: 'Create events, monitor seats, and search attendees' };
  if (pathname === '/admin') return { title: 'Admin Panel', sub: 'Manage users, roles, all events, and security audit logs' };
  return {
    title: state.user?.role === 'admin' ? 'Campus Overview' : 'Student Dashboard',
    sub: `Welcome back, ${state.user?.name || 'Student'}! Manage your events and activities.`
  };
}

function renderShell(pathname) {
  const user = state.user;
  const meta = getPageMeta(pathname);
  const unread = state.stats.unreadNotifications || 0;
  const isOrgOrAdmin = user.role === 'organizer' || user.role === 'admin';
  const isAdmin = user.role === 'admin';

  appRoot.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar" id="sidebar">
        <div>
          <div class="sidebar-brand">
            <div class="brand-icon">🎓</div>
            <div>
              <div class="brand-title">CampusPulse</div>
              <div class="brand-sub">Event System</div>
            </div>
          </div>

          <nav class="sidebar-nav">
            <button class="nav-item ${pathname === '/dashboard' || pathname === '/' ? 'active' : ''}" data-nav="/dashboard">
              <span class="nav-item-left">🏠 Dashboard</span>
            </button>
            <button class="nav-item ${pathname.startsWith('/events') ? 'active' : ''}" data-nav="/events">
              <span class="nav-item-left">📅 Browse Events</span>
            </button>
            ${
              user.role === 'student'
                ? `<button class="nav-item ${pathname === '/registrations' ? 'active' : ''}" data-nav="/registrations">
                    <span class="nav-item-left">🎟️ My Registrations</span>
                   </button>`
                : ''
            }
            <button class="nav-item ${pathname === '/notifications' ? 'active' : ''}" data-nav="/notifications">
              <span class="nav-item-left">🔔 Notifications</span>
              ${unread > 0 ? `<span class="nav-badge">${unread}</span>` : ''}
            </button>
            <button class="nav-item ${pathname === '/profile' ? 'active' : ''}" data-nav="/profile">
              <span class="nav-item-left">👤 Profile</span>
            </button>

            ${
              isOrgOrAdmin
                ? `
                  <div class="nav-section-label">Management</div>
                  <button class="nav-item ${pathname === '/organizer' ? 'active' : ''}" data-nav="/organizer">
                    <span class="nav-item-left">🎯 Organizer Studio</span>
                  </button>
                `
                : ''
            }
            ${
              isAdmin
                ? `
                  <button class="nav-item ${pathname === '/admin' ? 'active' : ''}" data-nav="/admin">
                    <span class="nav-item-left">🛡️ Admin Panel</span>
                  </button>
                `
                : ''
            }
          </nav>
        </div>

        <div class="sidebar-footer">
          <div class="user-pill">
            <div class="user-pill-left">
              <div class="avatar-circle">${escapeHtml(getInitials(user.name))}</div>
              <div class="user-meta">
                <div class="user-name">${escapeHtml(user.name)}</div>
                <div class="user-role">${escapeHtml(user.role)}</div>
              </div>
            </div>
            <button class="icon-btn" id="sidebar-logout-btn" title="Sign Out">↪</button>
          </div>
        </div>
      </aside>

      <div class="main-content">
        <header class="topbar">
          <div class="topbar-left">
            <button class="mobile-menu-btn" id="mobile-menu-btn">☰</button>
            <div>
              <h1 class="page-title">${escapeHtml(meta.title)}</h1>
              <p class="page-subtitle">${escapeHtml(meta.sub)}</p>
            </div>
          </div>
          <div class="topbar-actions">
            <button class="notif-bell" id="topbar-notif-btn">
              🔔 <span class="notif-dot">${unread}</span>
            </button>
            <button class="btn btn-outline btn-sm" id="topbar-logout-btn">Sign Out</button>
          </div>
        </header>

        <main class="page-body" id="page-body"></main>
      </div>
    </div>
  `;

  const sidebar = appRoot.querySelector('#sidebar');
  appRoot.querySelector('#mobile-menu-btn').addEventListener('click', () => sidebar.classList.toggle('open'));

  appRoot.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sidebar.classList.remove('open');
      navigate(btn.dataset.nav);
    });
  });

  appRoot.querySelector('#topbar-notif-btn').addEventListener('click', () => navigate('/notifications'));
  appRoot.querySelector('#sidebar-logout-btn').addEventListener('click', () => navigate('/logout'));
  appRoot.querySelector('#topbar-logout-btn').addEventListener('click', () => navigate('/logout'));

  return appRoot.querySelector('#page-body');
}

async function renderRoute() {
  const pathname = window.location.pathname || '/';
  const queryParams = new URLSearchParams(window.location.search);

  if (pathname === '/login') {
    if (state.user) {
      navigate('/dashboard');
      return;
    }
    renderLoginView(appRoot, {
      navigate,
      onAuthSuccess: async () => {
        await refreshSession();
      }
    });
    return;
  }

  if (pathname === '/signup') {
    if (state.user) {
      navigate('/dashboard');
      return;
    }
    renderSignupView(appRoot, {
      navigate,
      onAuthSuccess: async () => {
        await refreshSession();
      }
    });
    return;
  }

  if (pathname === '/logout') {
    renderLogoutView(appRoot, {
      user: state.user,
      navigate,
      onSignedOut: () => {
        state.user = null;
        state.stats = {};
      }
    });
    return;
  }

  if (!state.user) {
    navigate('/login');
    return;
  }

  const body = renderShell(pathname);

  try {
    if (pathname === '/' || pathname === '/dashboard') {
      await renderDashboardView(body, {
        user: state.user,
        stats: state.stats,
        navigate,
        refreshSession
      });
    } else if (pathname === '/events') {
      await renderEventsView(body, {
        user: state.user,
        navigate,
        refreshSession,
        queryParams
      });
    } else if (pathname.startsWith('/events/')) {
      const id = pathname.split('/')[2];
      await renderEventDetailView(body, {
        eventId: id,
        user: state.user,
        navigate,
        refreshSession
      });
    } else if (pathname === '/registrations') {
      if (state.user.role !== 'student') {
        navigate('/organizer');
        return;
      }
      await renderRegistrationsView(body, { navigate, refreshSession });
    } else if (pathname === '/notifications') {
      await renderNotificationsView(body, { refreshSession });
    } else if (pathname === '/profile') {
      await renderProfileView(body, { user: state.user, refreshSession, navigate });
    } else if (pathname === '/organizer') {
      if (!['organizer', 'admin'].includes(state.user.role)) {
        showToast('Access restricted to organizers and admins.', 'error');
        navigate('/dashboard');
        return;
      }
      await renderOrganizerView(body, { user: state.user });
    } else if (pathname === '/admin') {
      if (state.user.role !== 'admin') {
        showToast('Access restricted to administrators.', 'error');
        navigate('/dashboard');
        return;
      }
      await renderAdminView(body, { user: state.user });
    } else {
      navigate('/dashboard');
    }
  } catch (err) {
    if (err.status === 401) {
      state.user = null;
      setStoredToken(null);
      navigate('/login');
      return;
    }
    body.innerHTML = `<div class="panel"><div class="alert alert-error">${escapeHtml(err.message)}</div></div>`;
  }
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-link]');
  if (link) {
    e.preventDefault();
    navigate(link.dataset.link);
  }
});

window.addEventListener('popstate', renderRoute);

(async function init() {
  await refreshSession();
  await renderRoute();
})();
