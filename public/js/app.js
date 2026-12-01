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

// Helper pentru cereri din ecranele de personal/admin (atașează x-staff-token dacă este salvat)
async function staffFetch(url, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  const savedToken = localStorage.getItem('kt_staff_token');
  if (savedToken) {
    headers['x-staff-token'] = savedToken;
  }
  let res = await fetch(url, Object.assign({}, options, { headers }));
  if (res.status === 403) {
    const entered = window.prompt('Introduceți token-ul de acces pentru personal (STAFF_ACCESS_TOKEN):');
    if (entered && entered.trim()) {
      const cleanToken = entered.trim();
      localStorage.setItem('kt_staff_token', cleanToken);
      headers['x-staff-token'] = cleanToken;
      res = await fetch(url, Object.assign({}, options, { headers }));
    }
  }
  return res;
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
