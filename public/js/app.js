/**
 * public/js/app.js
 * Modul comun pentru gestionarea temei (Light/Dark) și conexiunea SSE în timp real.
 */

// Utilitar de sanitizare XSS pentru inserții în DOM
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Utilitar debounce pentru a grupa actualizările SSE în rafale
function debounce(fn, delayMs = 180) {
  let timer = null;
  return function (...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);
    }, delayMs);
  };
}

// Helper pentru cereri din ecranele de personal/admin (folosește cookie HttpOnly și semnalizează 401/403 către poarta de rol)
async function staffFetch(url, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  const res = await fetch(url, Object.assign({}, options, { headers }));
  if ((res.status === 401 || res.status === 403) && typeof window._onRoleAuthRejected === 'function') {
    window._onRoleAuthRejected(res.status);
  }
  return res;
}

async function logoutStaffSession() {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch {}
  window.location.reload();
}

/**
 * Poartă comună de autentificare pe roluri (D-010, PATTERN-005) pentru ecranele de personal.
 * Ascunde zona operațională până când serverul confirmă sesiunea și rolul permis.
 */
function initRoleAuthGate({ allowedRoles, roleLabel, mainSelector, onAuthenticated }) {
  const mainEl = document.querySelector(mainSelector);
  let gateEl = document.getElementById('role-auth-gate');
  if (!gateEl) {
    gateEl = document.createElement('section');
    gateEl.id = 'role-auth-gate';
    gateEl.style.cssText = 'min-height:70vh; display:none; align-items:center; justify-content:center; padding:24px;';
    gateEl.innerHTML = `
      <div style="width:100%; max-width:460px; background:var(--color-surface); border:1px solid var(--color-border); border-radius:var(--radius-lg); box-shadow:var(--shadow-modal); padding:28px; display:flex; flex-direction:column; gap:16px;">
        <div>
          <h2 style="font-family:var(--font-heading); font-size:22px; color:var(--color-primary); margin:0 0 6px 0;">🔐 Autentificare Personal</h2>
          <p id="role-gate-subtitle" style="font-size:14px; color:var(--color-text-muted); margin:0;"></p>
        </div>
        <div id="role-gate-error" role="alert" style="display:none; padding:10px 12px; border-radius:var(--radius-sm); border:1px solid var(--color-danger); color:var(--color-danger); background:var(--color-surface-subtle); font-size:14px; font-weight:600;"></div>
        <form id="role-gate-form" style="display:flex; flex-direction:column; gap:12px;">
          <div>
            <label for="role-gate-username" style="display:block; font-size:13px; font-weight:700; margin-bottom:4px;">Nume utilizator</label>
            <input type="text" id="role-gate-username" autocomplete="username" placeholder="ex. staff sau admin" required style="width:100%; min-height:50px; padding:10px 12px; border-radius:var(--radius-sm); border:1px solid var(--color-border); background:var(--color-surface-subtle); color:var(--color-text); font-size:16px;">
          </div>
          <div>
            <label for="role-gate-password" style="display:block; font-size:13px; font-weight:700; margin-bottom:4px;">Parolă</label>
            <input type="password" id="role-gate-password" autocomplete="current-password" placeholder="Introduceți parola" required style="width:100%; min-height:50px; padding:10px 12px; border-radius:var(--radius-sm); border:1px solid var(--color-border); background:var(--color-surface-subtle); color:var(--color-text); font-size:16px;">
          </div>
          <button type="submit" class="btn btn-primary btn-kiosk-lg" style="width:100%;">🔑 Autentifică-te</button>
        </form>
        <button type="button" id="role-gate-switch-btn" class="btn btn-secondary" style="display:none; width:100%;" onclick="logoutStaffSession()">🚪 Deconectare / Schimbă contul</button>
      </div>
    `;
    if (mainEl && mainEl.parentNode) {
      mainEl.parentNode.insertBefore(gateEl, mainEl);
    } else {
      document.body.appendChild(gateEl);
    }
  }

  const subtitleEl = document.getElementById('role-gate-subtitle');
  if (subtitleEl) {
    subtitleEl.textContent = `Acces protejat pentru ${roleLabel || 'personal autorizat'} (${allowedRoles.join(', ')}).`;
  }

  let hasBootstrapped = false;

  function showGateError(msg, showSwitch = false) {
    const errEl = document.getElementById('role-gate-error');
    const switchBtn = document.getElementById('role-gate-switch-btn');
    if (errEl) {
      errEl.textContent = msg || '';
      errEl.style.display = msg ? 'block' : 'none';
    }
    if (switchBtn) {
      switchBtn.style.display = showSwitch ? 'inline-flex' : 'none';
    }
  }

  function updateNavbarUserBadge(session) {
    const nav = document.querySelector('.nav-links');
    if (!nav) return;
    let pill = document.getElementById('staff-role-pill');
    let logoutBtn = document.getElementById('staff-logout-btn');
    if (!pill) {
      pill = document.createElement('span');
      pill.id = 'staff-role-pill';
      pill.className = 'badge badge-info';
      nav.prepend(pill);
    }
    if (!logoutBtn) {
      logoutBtn = document.createElement('button');
      logoutBtn.id = 'staff-logout-btn';
      logoutBtn.type = 'button';
      logoutBtn.className = 'btn btn-secondary';
      logoutBtn.style.cssText = 'min-height:44px; padding:8px 12px; font-size:13px;';
      logoutBtn.textContent = '🚪 Ieșire';
      logoutBtn.onclick = logoutStaffSession;
      nav.appendChild(logoutBtn);
    }
    if (session && session.authenticated) {
      pill.textContent = `👤 ${session.username} (${session.role})`;
      pill.style.display = 'inline-flex';
      logoutBtn.style.display = 'inline-flex';
    } else {
      pill.style.display = 'none';
      logoutBtn.style.display = 'none';
    }
  }

  async function verifySession() {
    try {
      const res = await fetch('/api/auth/session');
      const data = await res.json();
      if (data.success && data.authenticated) {
        if (allowedRoles.includes(data.role)) {
          gateEl.style.display = 'none';
          if (mainEl) mainEl.style.display = '';
          showGateError('', false);
          updateNavbarUserBadge(data);
          if (!hasBootstrapped) {
            hasBootstrapped = true;
            if (typeof onAuthenticated === 'function') onAuthenticated(data);
          }
          return;
        }
        if (mainEl) mainEl.style.display = 'none';
        gateEl.style.display = 'flex';
        updateNavbarUserBadge(data);
        showGateError(`Acces restricționat (403): contul "${data.username}" are rolul "${data.role}", iar acest ecran necesită unul dintre rolurile: ${allowedRoles.join(', ')}.`, true);
        return;
      }
      if (mainEl) mainEl.style.display = 'none';
      gateEl.style.display = 'flex';
      updateNavbarUserBadge(null);
      if (data && data.configured === false && data.staff_configured === false) {
        showGateError('Nu există conturi configurate pe server. Setați STAFF_PASSWORD / ADMIN_PASSWORD sau creați conturi din Admin.', false);
      } else {
        showGateError('', false);
      }
    } catch {
      if (mainEl) mainEl.style.display = 'none';
      gateEl.style.display = 'flex';
      showGateError('Nu s-a putut verifica sesiunea pe server.', false);
    }
  }

  window._onRoleAuthRejected = () => {
    hasBootstrapped = false;
    verifySession();
  };

  const form = document.getElementById('role-gate-form');
  if (form && !form.dataset.bound) {
    form.dataset.bound = '1';
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      showGateError('', false);
      const username = (document.getElementById('role-gate-username').value || '').trim();
      const password = document.getElementById('role-gate-password').value || '';
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          document.getElementById('role-gate-password').value = '';
          await verifySession();
        } else {
          showGateError(data.error || 'Autentificare eșuată.', false);
        }
      } catch {
        showGateError('Eroare de rețea la autentificare.', false);
      }
    });
  }

  if (mainEl) mainEl.style.display = 'none';
  verifySession();
}

// 1. Gestiune Temă
(function initTheme() {
  const saved = localStorage.getItem('kt-theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
})();

function toggleTheme() {
  const html = document.documentElement;
  const current = html.getAttribute('data-theme') || 'light';
  const next = current === 'light' ? 'dark' : 'light';
  html.setAttribute('data-theme', next);
  localStorage.setItem('kt-theme', next);

  // Actualizare text buton dacă există
  const btn = document.getElementById('theme-toggle-label');
  if (btn) {
    btn.textContent = next === 'dark' ? '☀️ Mod Luminos' : '🌙 Mod Întunecat';
  }
}

// 2. Conexiune SSE în timp real (D-002)
class KonTikiSSE {
  constructor() {
    this.eventSource = null;
    this.listeners = new Map();
    this.connect();
  }

  connect() {
    this.eventSource = new EventSource('/api/events');

    this.eventSource.onopen = () => {
      console.log('✓ SSE conectat la serverul Kon Tiki');
      this.updateConnectionBadge(true);
    };

    this.eventSource.onerror = (err) => {
      console.warn('Conexiune SSE întreruptă, reîncercare automată...', err);
      this.updateConnectionBadge(false);
    };

    // Înregistrare evenimente uzuale
    const eventTypes = ['connected', 'order:new', 'order:status', 'table:status', 'table:bill_requested', 'stock:update', 'payment:done', 'system:reset', 'client:table_selected', 'ab:event', 'reservation:expired'];
    for (const type of eventTypes) {
      this.eventSource.addEventListener(type, (e) => {
        try {
          const data = JSON.parse(e.data);
          this.trigger(type, data);
        } catch (err) {
          console.error(`Eroare parsare SSE [${type}]:`, err);
        }
      });
    }
  }

  on(eventType, callback) {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, []);
    }
    this.listeners.get(eventType).push(callback);
  }

  trigger(eventType, data) {
    const callbacks = this.listeners.get(eventType) || [];
    for (const cb of callbacks) {
      try {
        cb(data);
      } catch (err) {
        console.error(`Eroare callback [${eventType}]:`, err);
      }
    }
  }

  updateConnectionBadge(connected) {
    const badge = document.getElementById('sse-status-badge');
    if (!badge) return;
    if (connected) {
      badge.textContent = '● Live';
      badge.className = 'badge badge-success';
    } else {
      badge.textContent = '○ Reconectare...';
      badge.className = 'badge badge-warning';
    }
  }
}

const sseClient = new KonTikiSSE();

// 3. Notificări Toast
function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = 'toast';
  if (type === 'success') toast.style.borderLeftColor = 'var(--color-success)';
  if (type === 'danger' || type === 'error') toast.style.borderLeftColor = 'var(--color-danger)';
  if (type === 'warning') toast.style.borderLeftColor = 'var(--color-warning)';

  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 300ms ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// 4. Utilitar comun pentru terminalul de plată cu cardul în ecranul Casier (D-009)
function formatCardNumberInput(input) {
  const digits = input.value.replace(/\D/g, '').slice(0, 16);
  input.value = digits.replace(/(.{4})/g, '$1 ').trim();
}

function formatCardExpiryInput(input) {
  const digits = input.value.replace(/\D/g, '').slice(0, 4);
  input.value = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

function validateCashierCardFields(prefix) {
  const holder = (document.getElementById(`${prefix}-card-holder`)?.value || '').trim();
  const number = (document.getElementById(`${prefix}-card-number`)?.value || '').replace(/\s+/g, '');
  const expiry = (document.getElementById(`${prefix}-card-expiry`)?.value || '').trim();
  const cvv = (document.getElementById(`${prefix}-card-cvv`)?.value || '').trim();

  if (holder.length < 3) {
    return { valid: false, error: 'Introduceți numele titularului de card (minim 3 caractere).' };
  }
  if (!/^\d{16}$/.test(number)) {
    return { valid: false, error: 'Numărul cardului trebuie să conțină exact 16 cifre.' };
  }
  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
    return { valid: false, error: 'Data expirării trebuie să fie în formatul LL/AA (ex. 08/28).' };
  }
  if (!/^\d{3,4}$/.test(cvv)) {
    return { valid: false, error: 'Codul CVV trebuie să conțină 3 sau 4 cifre.' };
  }
  return { valid: true, card_last4: number.slice(-4) };
}

function buildCashierCardFieldsHtml(prefix) {
  return `
    <div style="display:flex; flex-direction:column; gap:10px; background:var(--color-surface-subtle); border:1px solid var(--color-border); border-radius:var(--radius-md); padding:14px; text-align:left;">
      <div style="font-size:13px; color:var(--color-text-muted); font-weight:600;">
        💳 Introducere date card prin Casier (simulare POS — fără stocare date bancare)
      </div>
      <div>
        <label for="${prefix}-card-holder" style="display:block; font-size:13px; font-weight:700; margin-bottom:4px;">Titular card</label>
        <input type="text" id="${prefix}-card-holder" placeholder="Ex. POPESCU ION" autocomplete="cc-name" style="width:100%; min-height:48px; padding:10px 12px; border-radius:var(--radius-sm); border:1px solid var(--color-border); background:var(--color-surface); color:var(--color-text); font-size:16px;">
      </div>
      <div>
        <label for="${prefix}-card-number" style="display:block; font-size:13px; font-weight:700; margin-bottom:4px;">Număr card</label>
        <input type="text" id="${prefix}-card-number" inputmode="numeric" maxlength="19" placeholder="4111 2222 3333 4444" oninput="formatCardNumberInput(this)" style="width:100%; min-height:48px; padding:10px 12px; border-radius:var(--radius-sm); border:1px solid var(--color-border); background:var(--color-surface); color:var(--color-text); font-size:16px;">
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div>
          <label for="${prefix}-card-expiry" style="display:block; font-size:13px; font-weight:700; margin-bottom:4px;">Expirare (LL/AA)</label>
          <input type="text" id="${prefix}-card-expiry" inputmode="numeric" maxlength="5" placeholder="08/28" oninput="formatCardExpiryInput(this)" style="width:100%; min-height:48px; padding:10px 12px; border-radius:var(--radius-sm); border:1px solid var(--color-border); background:var(--color-surface); color:var(--color-text); font-size:16px;">
        </div>
        <div>
          <label for="${prefix}-card-cvv" style="display:block; font-size:13px; font-weight:700; margin-bottom:4px;">CVV</label>
          <input type="password" id="${prefix}-card-cvv" inputmode="numeric" maxlength="4" placeholder="123" style="width:100%; min-height:48px; padding:10px 12px; border-radius:var(--radius-sm); border:1px solid var(--color-border); background:var(--color-surface); color:var(--color-text); font-size:16px;">
        </div>
      </div>
    </div>
  `;
}
