// Vercel Serverless Function: /api/messages
// Supports:
//   POST   /api/messages -> Public form submission (stores in Supabase / Upstash / memory & notifies via Resend/Web3Forms)
//   GET    /api/messages -> Admin: list all messages (requires Authorization: Bearer <token>)
//   PATCH  /api/messages -> Admin: update message status
//   DELETE /api/messages -> Admin: delete message by id

const memoryStore = globalThis.__portfolioMessages || (globalThis.__portfolioMessages = []);
const loginAttemptsStore = globalThis.__portfolioLoginAttempts || (globalThis.__portfolioLoginAttempts = new Map());

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 20 * 60 * 1000; // 20 minutes

const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'rishi@2026';

function getClientKey(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function getExpectedToken() {
  return Buffer.from(`${ADMIN_USERNAME}:${ADMIN_PASSWORD}`).toString('base64');
}

function isAuthorized(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  return token && token === getExpectedToken();
}

async function supabaseRequest(path, options = {}) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;

  const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase error (${res.status}): ${text}`);
  }
  return res.status === 204 ? [] : res.json();
}

async function upstashCommand(commandArgs) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commandArgs),
  });
  if (!res.ok) throw new Error(`Upstash error (${res.status})`);
  const data = await res.json();
  return data.result;
}

async function sendNotifications(record) {
  const results = [];

  // 1. Resend email notification (if configured in Vercel env)
  if (process.env.RESEND_API_KEY && process.env.CONTACT_RECEIVER_EMAIL) {
    try {
      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL || 'Portfolio <onboarding@resend.dev>',
          to: [process.env.CONTACT_RECEIVER_EMAIL],
          reply_to: record.email,
          subject: `New Inquiry from ${record.name} (${record.city || 'India'})`,
          html: `
            <h2>New Portfolio Inquiry</h2>
            <p><strong>Name:</strong> ${record.name}</p>
            <p><strong>Email:</strong> ${record.email}</p>
            <p><strong>Phone / WhatsApp:</strong> ${record.phone}</p>
            <p><strong>City / State:</strong> ${record.city || '-'}</p>
            <p><strong>Service / Challenge:</strong> ${record.challenge || '-'}</p>
            <p><strong>Budget (INR):</strong> ${record.budget || '-'}</p>
            <p><strong>Business Stage:</strong> ${record.stage || '-'}</p>
            <p><strong>Preferred Contact:</strong> ${record.preferredContact || '-'}</p>
            <p><strong>Message:</strong><br/>${(record.message || '').replace(/\n/g, '<br/>')}</p>
          `,
        }),
      });
      results.push({ provider: 'resend', ok: emailRes.ok });
    } catch (err) {
      results.push({ provider: 'resend', ok: false, error: err.message });
    }
  }

  // 2. Web3Forms notification (if configured in Vercel env)
  if (process.env.WEB3FORMS_ACCESS_KEY) {
    try {
      const w3Res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          access_key: process.env.WEB3FORMS_ACCESS_KEY,
          subject: `New India Portfolio Inquiry: ${record.name}`,
          from_name: record.name,
          email: record.email,
          phone: record.phone,
          city: record.city,
          budget: record.budget,
          challenge: record.challenge,
          message: record.message,
        }),
      });
      results.push({ provider: 'web3forms', ok: w3Res.ok });
    } catch (err) {
      results.push({ provider: 'web3forms', ok: false, error: err.message });
    }
  }

  return results;
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');

  try {
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

      // Login verification endpoint via POST action=login with 5-attempt / 20-min lockout
      if (body.action === 'login') {
        const clientKey = getClientKey(req);
        const now = Date.now();
        const entry = loginAttemptsStore.get(clientKey) || { attempts: 0, lockedUntil: 0 };

        if (entry.lockedUntil && entry.lockedUntil > now) {
          return res.status(429).json({
            ok: false,
            locked: true,
            lockedUntil: entry.lockedUntil,
            error: 'Too many invalid login attempts. Please wait 20 minutes before trying again.',
          });
        }

        if (entry.lockedUntil && entry.lockedUntil <= now) {
          entry.attempts = 0;
          entry.lockedUntil = 0;
        }

        const { username, password } = body;
        if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
          loginAttemptsStore.delete(clientKey);
          return res.status(200).json({ ok: true, token: getExpectedToken() });
        }

        entry.attempts += 1;
        if (entry.attempts >= MAX_LOGIN_ATTEMPTS) {
          entry.lockedUntil = now + LOCKOUT_DURATION_MS;
        }
        loginAttemptsStore.set(clientKey, entry);

        return res.status(entry.lockedUntil ? 429 : 401).json({
          ok: false,
          locked: Boolean(entry.lockedUntil),
          lockedUntil: entry.lockedUntil || 0,
          attempts: entry.attempts,
          remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS - entry.attempts),
          error: entry.lockedUntil
            ? 'Too many invalid login attempts. Locked for 20 minutes.'
            : 'Invalid username or password.',
        });
      }

      if (!body.name || !body.email || !body.phone || !body.message) {
        return res.status(400).json({ ok: false, error: 'Missing required fields' });
      }

      const record = {
        id: body.id || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: String(body.name).trim(),
        email: String(body.email).trim(),
        phone: String(body.phone).trim(),
        city: String(body.city || '').trim(),
        challenge: String(body.challenge || '').trim(),
        budget: String(body.budget || '').trim(),
        stage: String(body.stage || '').trim(),
        preferredContact: String(body.preferredContact || 'WhatsApp').trim(),
        message: String(body.message).trim(),
        status: 'new',
        createdAt: body.createdAt || new Date().toISOString(),
      };

      let storage = 'memory';

      if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
        await supabaseRequest('contact_messages', {
          method: 'POST',
          body: JSON.stringify(record),
        });
        storage = 'supabase';
      } else if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
        await upstashCommand(['LPUSH', 'portfolio:messages', JSON.stringify(record)]);
        storage = 'upstash';
      } else {
        memoryStore.unshift(record);
      }

      const notifications = await sendNotifications(record);
      return res.status(201).json({ ok: true, storage, notifications, record });
    }

    // Protected Admin Routes
    if (!isAuthorized(req)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }

    if (req.method === 'GET') {
      if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
        const rows = await supabaseRequest('contact_messages?select=*&order=createdAt.desc');
        return res.status(200).json({ ok: true, storage: 'supabase', messages: rows || [] });
      }
      if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
        const raw = await upstashCommand(['LRANGE', 'portfolio:messages', 0, 200]);
        const messages = (raw || []).map((item) => JSON.parse(item));
        return res.status(200).json({ ok: true, storage: 'upstash', messages });
      }
      return res.status(200).json({ ok: true, storage: 'memory', messages: memoryStore });
    }

    if (req.method === 'PATCH') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      const { id, status } = body;
      if (!id || !status) return res.status(400).json({ ok: false, error: 'id and status required' });

      if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
        await supabaseRequest(`contact_messages?id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        });
      } else if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
        const raw = await upstashCommand(['LRANGE', 'portfolio:messages', 0, 200]);
        const updated = (raw || []).map((item) => {
          const parsed = JSON.parse(item);
          return parsed.id === id ? { ...parsed, status } : parsed;
        });
        await upstashCommand(['DEL', 'portfolio:messages']);
        for (const msg of updated.reverse()) {
          await upstashCommand(['LPUSH', 'portfolio:messages', JSON.stringify(msg)]);
        }
      } else {
        const idx = memoryStore.findIndex((m) => m.id === id);
        if (idx !== -1) memoryStore[idx].status = status;
      }

      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      const id = req.query?.id || (typeof req.body === 'object' ? req.body?.id : undefined);
      if (!id) return res.status(400).json({ ok: false, error: 'id required' });

      if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
        await supabaseRequest(`contact_messages?id=eq.${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
      } else if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
        const raw = await upstashCommand(['LRANGE', 'portfolio:messages', 0, 200]);
        const filtered = (raw || []).map((item) => JSON.parse(item)).filter((m) => m.id !== id);
        await upstashCommand(['DEL', 'portfolio:messages']);
        for (const msg of filtered.reverse()) {
          await upstashCommand(['LPUSH', 'portfolio:messages', JSON.stringify(msg)]);
        }
      } else {
        const idx = memoryStore.findIndex((m) => m.id === id);
        if (idx !== -1) memoryStore.splice(idx, 1);
      }

      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (error) {
    return res.status(500).json({ ok: false, error: error.message || 'Server error' });
  }
}
