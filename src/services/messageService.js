// Centralized service for Contact Form Submissions, Customization Settings & Admin Credentials

const MESSAGES_KEY = 'portfolio_messages_v1';
const SETTINGS_KEY = 'portfolio_form_settings_v1';
const CREDS_KEY = 'portfolio_admin_creds_v1';
const SESSION_KEY = 'portfolio_admin_session_v1';
const LOCKOUT_KEY = 'portfolio_admin_lockout_v1';

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 20 * 60 * 1000; // 20 minutes

export const DEFAULT_FORM_SETTINGS = {
  titleTop: 'READY TO',
  titleHighlight: 'BUILD',
  titleSub: '& SCALE YOUR BRAND IN INDIA?',
  badgeTitle: "LET'S TALK (INDIA)",
  badgeDesc: 'Direct response on WhatsApp or Email within 24 hours.',
  submitButtonText: 'Send Inquiry',
  successTitle: 'Dhanyavaad! Inquiry Received',
  successMessage:
    'Thank you for reaching out. We have received your project details and will connect with you within 24 hours.',
  whatsappNumber: '+91 98765 43210',
  receiverEmail: 'rishirajyadav@example.com',
  web3formsKey: '',
  webhookUrl: '',
  showCityField: true,
  showBudgetField: true,
  showStageField: true,
  showPreferredContact: true,
  budgetOptions: [
    'Under ₹25,000',
    '₹25,000 – ₹75,000',
    '₹75,000 – ₹2,00,000',
    '₹2,00,000 – ₹5,00,000',
    '₹5,00,000+',
  ],
  challengeOptions: [
    'Brand Identity & Positioning',
    'Website / React App Development',
    'E-Commerce / D2C Store Optimization',
    'UI/UX Design System',
    'Performance Marketing & Paid Ads',
  ],
};

export function getFormSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_FORM_SETTINGS;
    return { ...DEFAULT_FORM_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_FORM_SETTINGS;
  }
}

export function saveFormSettings(settings) {
  const merged = { ...DEFAULT_FORM_SETTINGS, ...settings };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
  return merged;
}

export function resetFormSettings() {
  localStorage.removeItem(SETTINGS_KEY);
  return DEFAULT_FORM_SETTINGS;
}

export function getDefaultCredentials() {
  const envUser = import.meta.env.VITE_ADMIN_USERNAME || 'admin';
  const envPass = import.meta.env.VITE_ADMIN_PASSWORD || 'rishi@2026';
  try {
    const raw = localStorage.getItem(CREDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        username: parsed.username || envUser,
        password: parsed.password || envPass,
      };
    }
  } catch {
    // ignore parse errors
  }
  return { username: envUser, password: envPass };
}

export function saveAdminCredentials({ username, password }) {
  localStorage.setItem(
    CREDS_KEY,
    JSON.stringify({
      username: username.trim(),
      password: password.trim(),
    })
  );
}

export function getLoginLockoutState() {
  try {
    const raw = localStorage.getItem(LOCKOUT_KEY);
    if (!raw) return { attempts: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw);
    const now = Date.now();
    if (parsed.lockedUntil && parsed.lockedUntil <= now) {
      localStorage.removeItem(LOCKOUT_KEY);
      return { attempts: 0, lockedUntil: 0 };
    }
    return {
      attempts: Number(parsed.attempts) || 0,
      lockedUntil: Number(parsed.lockedUntil) || 0,
    };
  } catch {
    return { attempts: 0, lockedUntil: 0 };
  }
}

function recordFailedAttempt(serverLockedUntil = 0) {
  const current = getLoginLockoutState();
  const nextAttempts = current.attempts + 1;
  const lockedUntil =
    serverLockedUntil > Date.now()
      ? serverLockedUntil
      : nextAttempts >= MAX_LOGIN_ATTEMPTS
        ? Date.now() + LOCKOUT_DURATION_MS
        : 0;
  const state = { attempts: nextAttempts, lockedUntil };
  localStorage.setItem(LOCKOUT_KEY, JSON.stringify(state));
  return state;
}

export function clearLoginLockout() {
  localStorage.removeItem(LOCKOUT_KEY);
}

export async function loginAdmin(username, password) {
  const lockState = getLoginLockoutState();
  if (lockState.lockedUntil && lockState.lockedUntil > Date.now()) {
    return {
      ok: false,
      locked: true,
      lockedUntil: lockState.lockedUntil,
      error: 'Too many invalid attempts. Please wait until the 20-minute timer expires.',
    };
  }

  // First try server verification (if deployed on Vercel with /api/messages)
  try {
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login', username, password }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.ok && data.token) {
        clearLoginLockout();
        sessionStorage.setItem(
          SESSION_KEY,
          JSON.stringify({ username, token: data.token, mode: 'server' })
        );
        return { ok: true, mode: 'server' };
      }
    } else if (res.status === 401 || res.status === 429) {
      const data = await res.json().catch(() => ({}));
      const nextState = recordFailedAttempt(data.lockedUntil || 0);
      const remaining = Math.max(0, MAX_LOGIN_ATTEMPTS - nextState.attempts);
      return {
        ok: false,
        locked: Boolean(nextState.lockedUntil),
        lockedUntil: nextState.lockedUntil,
        remainingAttempts: remaining,
        error: nextState.lockedUntil
          ? '5 invalid attempts reached. Login locked for 20 minutes.'
          : `Invalid username or password. ${remaining} attempt(s) remaining.`,
      };
    }
  } catch {
    // /api/messages not reachable (local Vite dev without Vercel CLI) -> fallback to local credentials
  }

  const creds = getDefaultCredentials();
  if (username.trim() === creds.username && password === creds.password) {
    clearLoginLockout();
    const token = btoa(`${username.trim()}:${password}`);
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ username: username.trim(), token, mode: 'local' })
    );
    return { ok: true, mode: 'local' };
  }

  const nextState = recordFailedAttempt();
  const remaining = Math.max(0, MAX_LOGIN_ATTEMPTS - nextState.attempts);
  return {
    ok: false,
    locked: Boolean(nextState.lockedUntil),
    lockedUntil: nextState.lockedUntil,
    remainingAttempts: remaining,
    error: nextState.lockedUntil
      ? '5 invalid attempts reached. Login locked for 20 minutes.'
      : `Invalid username or password. ${remaining} attempt(s) remaining.`,
  };
}

export function getAdminSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function logoutAdmin() {
  sessionStorage.removeItem(SESSION_KEY);
}

function getLocalMessages() {
  try {
    const raw = localStorage.getItem(MESSAGES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalMessages(list) {
  localStorage.setItem(MESSAGES_KEY, JSON.stringify(list));
}

export async function submitContactMessage(formData) {
  const settings = getFormSettings();
  const record = {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ...formData,
    status: 'new',
    createdAt: new Date().toISOString(),
  };

  // Always persist locally so the user can test & view in /admin immediately
  const local = getLocalMessages();
  saveLocalMessages([record, ...local]);

  const delivery = { local: true, api: false, web3forms: false, webhook: false };

  // 1. Send to Vercel Serverless Function (/api/messages)
  try {
    const apiRes = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    if (apiRes.ok) delivery.api = true;
  } catch {
    // Running pure static/vite dev without /api
  }

  // 2. Send via Web3Forms if configured in Admin Credentials/Settings
  if (settings.web3formsKey) {
    try {
      const w3Res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          access_key: settings.web3formsKey,
          subject: `New India Portfolio Inquiry from ${record.name}`,
          from_name: record.name,
          email: record.email,
          phone: record.phone,
          city: record.city,
          budget: record.budget,
          challenge: record.challenge,
          stage: record.stage,
          preferred_contact: record.preferredContact,
          message: record.message,
        }),
      });
      if (w3Res.ok) delivery.web3forms = true;
    } catch {
      // ignore network error
    }
  }

  // 3. Send via Custom Webhook (Slack / Discord / Zapier / Make) if configured
  if (settings.webhookUrl) {
    try {
      const whRes = await fetch(settings.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `New Portfolio Inquiry from ${record.name} (${record.phone}) - ${record.budget}\n${record.message}`,
          inquiry: record,
        }),
      });
      if (whRes.ok) delivery.webhook = true;
    } catch {
      // ignore network error
    }
  }

  return { ok: true, record, delivery };
}

export async function fetchAllMessages() {
  const session = getAdminSession();
  const localMessages = getLocalMessages();

  if (session?.token) {
    try {
      const res = await fetch('/api/messages', {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const serverMessages = Array.isArray(data.messages) ? data.messages : [];
        // Merge server & local messages without duplicates
        const map = new Map();
        [...serverMessages, ...localMessages].forEach((m) => {
          if (m && m.id && !map.has(m.id)) map.set(m.id, m);
        });
        return {
          messages: Array.from(map.values()).sort(
            (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
          ),
          storage: data.storage || 'api',
        };
      }
    } catch {
      // fallback to local
    }
  }

  return { messages: localMessages, storage: 'localStorage' };
}

export async function updateMessageStatus(id, status) {
  const session = getAdminSession();
  const local = getLocalMessages().map((m) => (m.id === id ? { ...m, status } : m));
  saveLocalMessages(local);

  if (session?.token) {
    try {
      await fetch('/api/messages', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ id, status }),
      });
    } catch {
      // ignore
    }
  }
}

export async function deleteMessageById(id) {
  const session = getAdminSession();
  const local = getLocalMessages().filter((m) => m.id !== id);
  saveLocalMessages(local);

  if (session?.token) {
    try {
      await fetch(`/api/messages?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.token}` },
      });
    } catch {
      // ignore
    }
  }
}
