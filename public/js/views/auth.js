import { apiFetch, setStoredToken } from '../api.js';
import { escapeHtml, checkPasswordStrength, showToast } from '../utils.js';

function renderAuthHero() {
  return `
    <div class="auth-hero">
      <div>
        <div style="display:flex;align-items:center;gap:12px;">
          <div class="brand-icon">CP</div>
          <div>
            <div style="font-weight:800;font-size:17px;">CampusPulse</div>
            <div style="font-size:12px;opacity:.75;">College Event &amp; Registration Platform</div>
          </div>
        </div>
        <h1>Discover, register, and manage campus events securely.</h1>
        <p>
          A unified role-based platform for students, event organizers, and college administrators
          with hardened authentication, atomic seat reservations, and full auditability.
        </p>
        <div class="security-list">
          <div class="security-item">🔐 <strong>bcrypt (12 rounds)</strong> password hashing &amp; complexity enforcement</div>
          <div class="security-item">🛡️ <strong>JWT + HttpOnly Cookie</strong> with server-side token revocation on Sign Out</div>
          <div class="security-item">🚦 <strong>Brute-force lockout</strong> &amp; rate-limited authentication endpoints</div>
          <div class="security-item">👥 <strong>Strict RBAC</strong> across Student, Organizer, and Admin panels</div>
        </div>
      </div>
      <div style="font-size:12px;opacity:.7;">
        Assignment 3 • College Event &amp; Registration Management System
      </div>
    </div>
  `;
}

export function renderLoginView(root, { navigate, onAuthSuccess }) {
  root.innerHTML = `
    <div class="auth-page">
      ${renderAuthHero()}
      <div class="auth-panel">
        <div class="auth-card">
          <h2>Sign In</h2>
          <p class="auth-card-sub">Welcome back. Sign in to access your CampusPulse portal.</p>
          <div id="login-error" class="alert alert-error" style="display:none;"></div>
          <form id="login-form" novalidate>
            <div class="form-group">
              <label class="form-label" for="login-email">College Email</label>
              <input id="login-email" type="email" class="input" placeholder="you@college.edu" required autocomplete="email" />
            </div>
            <div class="form-group">
              <label class="form-label" for="login-password">Password</label>
              <div class="password-wrap">
                <input id="login-password" type="password" class="input" placeholder="Enter your password" required autocomplete="current-password" />
                <button type="button" id="toggle-login-pw" class="password-toggle">Show</button>
              </div>
            </div>
            <button type="submit" id="login-submit" class="btn btn-emerald" style="width:100%;padding:11px;margin-top:6px;">
              Sign In Securely
            </button>
          </form>

          <p style="text-align:center;font-size:13px;color:var(--text-muted);margin:16px 0 0;">
            New student on campus?
            <a href="/signup" data-link="/signup" style="color:var(--blue);font-weight:700;">Create an account (Sign Up)</a>
          </p>

          <div class="demo-box">
            <div class="demo-box-title">Quick Demo Accounts (Seeded Credentials)</div>
            <div class="demo-btns">
              <button type="button" class="btn btn-outline btn-sm" data-demo="student">Student</button>
              <button type="button" class="btn btn-outline btn-sm" data-demo="organizer">Organizer</button>
              <button type="button" class="btn btn-outline btn-sm" data-demo="admin">Admin</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const emailEl = root.querySelector('#login-email');
  const pwEl = root.querySelector('#login-password');
  const errEl = root.querySelector('#login-error');
  const submitBtn = root.querySelector('#login-submit');

  root.querySelector('#toggle-login-pw').addEventListener('click', (e) => {
    const isPw = pwEl.type === 'password';
    pwEl.type = isPw ? 'text' : 'password';
    e.target.textContent = isPw ? 'Hide' : 'Show';
  });

  const demos = {
    student: { email: 'student@college.edu', pw: 'Student@123' },
    organizer: { email: 'sarah.johnson@college.edu', pw: 'Organizer@123' },
    admin: { email: 'admin@college.edu', pw: 'Admin@1234' }
  };

  root.querySelectorAll('[data-demo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cred = demos[btn.dataset.demo];
      emailEl.value = cred.email;
      pwEl.value = cred.pw;
    });
  });

  root.querySelector('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.style.display = 'none';
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';

    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: emailEl.value.trim(),
          password: pwEl.value
        })
      });
      setStoredToken(data.token);
      showToast(`Signed in as ${data.user.name}`, 'success');
      await onAuthSuccess(data.user);
      if (data.user.role === 'admin') navigate('/admin');
      else if (data.user.role === 'organizer') navigate('/organizer');
      else navigate('/dashboard');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In Securely';
    }
  });
}

export function renderSignupView(root, { navigate, onAuthSuccess }) {
  root.innerHTML = `
    <div class="auth-page">
      ${renderAuthHero()}
      <div class="auth-panel">
        <div class="auth-card">
          <h2>Student Sign Up</h2>
          <p class="auth-card-sub">Create your student account to discover and register for campus events.</p>
          <div id="signup-error" class="alert alert-error" style="display:none;"></div>
          <form id="signup-form" novalidate>
            <div class="form-group">
              <label class="form-label" for="su-name">Full Name</label>
              <input id="su-name" type="text" class="input" placeholder="e.g. Aarav Sharma" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="su-email">College Email</label>
              <input id="su-email" type="email" class="input" placeholder="aarav@college.edu" required />
            </div>
            <div class="form-grid-2">
              <div class="form-group">
                <label class="form-label" for="su-dept">Department</label>
                <input id="su-dept" type="text" class="input" value="Computer Science" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="su-id">Student ID (Optional)</label>
                <input id="su-id" type="text" class="input" placeholder="CS2026099" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="su-password">Password</label>
              <div class="password-wrap">
                <input id="su-password" type="password" class="input" placeholder="Create a strong password" required />
                <button type="button" id="toggle-su-pw" class="password-toggle">Show</button>
              </div>
              <div class="strength-meter">
                <div class="strength-bar"><div id="strength-fill" class="strength-fill" style="width:0%;background:#ef4444;"></div></div>
                <div class="strength-rules" id="strength-rules">
                  <span class="rule-no" data-rule="length">8+ chars</span> •
                  <span class="rule-no" data-rule="upper">Uppercase</span> •
                  <span class="rule-no" data-rule="lower">Lowercase</span> •
                  <span class="rule-no" data-rule="digit">Number</span> •
                  <span class="rule-no" data-rule="special">Symbol</span>
                </div>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="su-confirm">Confirm Password</label>
              <input id="su-confirm" type="password" class="input" placeholder="Re-enter password" required />
            </div>
            <button type="submit" id="signup-submit" class="btn btn-emerald" style="width:100%;padding:11px;">
              Create Student Account
            </button>
          </form>

          <p style="text-align:center;font-size:13px;color:var(--text-muted);margin:16px 0 0;">
            Already have an account?
            <a href="/login" data-link="/login" style="color:var(--blue);font-weight:700;">Sign In</a>
          </p>
        </div>
      </div>
    </div>
  `;

  const pwEl = root.querySelector('#su-password');
  const confirmEl = root.querySelector('#su-confirm');
  const fillEl = root.querySelector('#strength-fill');
  const errEl = root.querySelector('#signup-error');
  const submitBtn = root.querySelector('#signup-submit');

  root.querySelector('#toggle-su-pw').addEventListener('click', (e) => {
    const isPw = pwEl.type === 'password';
    pwEl.type = isPw ? 'text' : 'password';
    e.target.textContent = isPw ? 'Hide' : 'Show';
  });

  pwEl.addEventListener('input', () => {
    const { rules, score } = checkPasswordStrength(pwEl.value);
    const pct = (score / 5) * 100;
    fillEl.style.width = `${pct}%`;
    fillEl.style.background = score <= 2 ? '#ef4444' : score <= 4 ? '#f59e0b' : '#10b981';
    for (const [k, ok] of Object.entries(rules)) {
      const span = root.querySelector(`[data-rule="${k}"]`);
      if (span) span.className = ok ? 'rule-ok' : 'rule-no';
    }
  });

  root.querySelector('#signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.style.display = 'none';

    if (pwEl.value !== confirmEl.value) {
      errEl.textContent = 'Passwords do not match.';
      errEl.style.display = 'block';
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating account...';

    try {
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: root.querySelector('#su-name').value.trim(),
          email: root.querySelector('#su-email').value.trim(),
          department: root.querySelector('#su-dept').value.trim(),
          studentId: root.querySelector('#su-id').value.trim() || null,
          password: pwEl.value
        })
      });
      setStoredToken(data.token);
      showToast('Account created! Welcome to CampusPulse.', 'success');
      await onAuthSuccess(data.user);
      navigate('/dashboard');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Create Student Account';
    }
  });
}

export function renderLogoutView(root, { user, navigate, onSignedOut }) {
  const isSignedIn = Boolean(user);

  root.innerHTML = `
    <div class="auth-page">
      ${renderAuthHero()}
      <div class="auth-panel">
        <div class="auth-card" style="text-align:center;">
          <div style="width:56px;height:56px;border-radius:50%;background:${isSignedIn ? '#fef2f2' : '#ecfdf5'};color:${isSignedIn ? '#dc2626' : '#059669'};display:flex;align-items:center;justify-content:center;font-size:24px;margin:0 auto 14px;">
            ${isSignedIn ? '🔓' : '✅'}
          </div>
          <h2>${isSignedIn ? 'Sign Out of CampusPulse' : 'You Are Signed Out'}</h2>
          <p class="auth-card-sub">
            ${
              isSignedIn
                ? `Currently signed in as <strong>${escapeHtml(user.email)}</strong> (${escapeHtml(user.role)}). Signing out revokes your JWT token server-side and clears your session cookie.`
                : 'Your session token has been revoked and your browser cookie has been cleared.'
            }
          </p>
          <div id="logout-msg" class="alert alert-success" style="display:none;"></div>
          ${
            isSignedIn
              ? `
                <div style="display:flex;flex-direction:column;gap:10px;">
                  <button id="btn-logout-one" class="btn btn-danger-solid" style="width:100%;padding:11px;">
                    Sign Out Current Session
                  </button>
                  <button id="btn-logout-all" class="btn btn-danger" style="width:100%;padding:10px;">
                    Sign Out From All Devices
                  </button>
                  <button id="btn-cancel-logout" class="btn btn-outline" style="width:100%;padding:10px;">
                    Return to Portal
                  </button>
                </div>
              `
              : `
                <div style="display:flex;flex-direction:column;gap:10px;">
                  <a href="/login" data-link="/login" class="btn btn-emerald" style="width:100%;padding:11px;">
                    Sign In Again
                  </a>
                  <a href="/signup" data-link="/signup" class="btn btn-outline" style="width:100%;padding:10px;">
                    Create a New Student Account
                  </a>
                </div>
              `
          }
        </div>
      </div>
    </div>
  `;

  if (!isSignedIn) return;

  const doSignOut = async (endpoint) => {
    try {
      await apiFetch(endpoint, { method: 'POST' });
    } catch {
      // Clear local session even if token was already expired
    }
    setStoredToken(null);
    onSignedOut();
    showToast('Signed out securely.', 'success');
    navigate('/logout');
  };

  root.querySelector('#btn-logout-one').addEventListener('click', () => doSignOut('/api/auth/logout'));
  root.querySelector('#btn-logout-all').addEventListener('click', () => doSignOut('/api/auth/logout-all'));
  root.querySelector('#btn-cancel-logout').addEventListener('click', () => {
    if (user.role === 'admin') navigate('/admin');
    else if (user.role === 'organizer') navigate('/organizer');
    else navigate('/dashboard');
  });
}
