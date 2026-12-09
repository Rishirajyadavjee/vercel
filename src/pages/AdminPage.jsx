import React, { useState, useEffect, useMemo } from 'react';
import {
  Shield,
  LogOut,
  Inbox,
  Settings,
  Search,
  Trash2,
  Mail,
  MessageSquare,
  Download,
  RefreshCw,
  Eye,
  EyeOff,
  CheckCircle2,
  RotateCcw,
  KeyRound,
  Clock,
} from 'lucide-react';
import {
  loginAdmin,
  logoutAdmin,
  getAdminSession,
  getLoginLockoutState,
  MAX_LOGIN_ATTEMPTS,
  fetchAllMessages,
  updateMessageStatus,
  deleteMessageById,
  getFormSettings,
  saveFormSettings,
  resetFormSettings,
  getDefaultCredentials,
  saveAdminCredentials,
} from '../services/messageService';

export default function AdminPage() {
  const [session, setSession] = useState(() => getAdminSession());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [lockState, setLockState] = useState(() => getLoginLockoutState());
  const [remainingMs, setRemainingMs] = useState(() => {
    const s = getLoginLockoutState();
    return s.lockedUntil > Date.now() ? s.lockedUntil - Date.now() : 0;
  });

  const [activeTab, setActiveTab] = useState('inbox');
  const [messages, setMessages] = useState([]);
  const [storageMode, setStorageMode] = useState('localStorage');
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [settings, setSettings] = useState(() => getFormSettings());
  const [budgetText, setBudgetText] = useState(() => (getFormSettings().budgetOptions || []).join('\n'));
  const [challengeText, setChallengeText] = useState(() => (getFormSettings().challengeOptions || []).join('\n'));
  const [adminCreds, setAdminCreds] = useState(() => getDefaultCredentials());
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const loadMessages = async () => {
    setLoadingMessages(true);
    try {
      const res = await fetchAllMessages();
      setMessages(res.messages || []);
      setStorageMode(res.storage || 'localStorage');
    } finally {
      setLoadingMessages(false);
    }
  };

  useEffect(() => {
    if (!lockState.lockedUntil) {
      setRemainingMs(0);
      return;
    }

    const tick = () => {
      const diff = lockState.lockedUntil - Date.now();
      if (diff <= 0) {
        setRemainingMs(0);
        setLockState({ attempts: 0, lockedUntil: 0 });
        setAuthError('');
      } else {
        setRemainingMs(diff);
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [lockState.lockedUntil]);

  const formatCountdown = (ms) => {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const isLocked = remainingMs > 0;

  useEffect(() => {
    if (session) {
      loadMessages();
    }
  }, [session]);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (isLocked) return;
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await loginAdmin(username, password);
      if (res.ok) {
        setSession(getAdminSession());
        setLockState({ attempts: 0, lockedUntil: 0 });
        setPassword('');
      } else {
        setLockState(getLoginLockoutState());
        setAuthError(res.error || 'Invalid credentials');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    logoutAdmin();
    setSession(null);
  };

  const handleStatusChange = async (id, nextStatus) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, status: nextStatus } : m)));
    await updateMessageStatus(id, nextStatus);
    showToast(`Marked as ${nextStatus}`);
  };

  const handleDelete = async (id) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
    await deleteMessageById(id);
    showToast('Inquiry deleted');
  };

  const handleSaveSettings = (e) => {
    e.preventDefault();
    const parsedBudgets = budgetText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedChallenges = challengeText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const updated = saveFormSettings({
      ...settings,
      budgetOptions: parsedBudgets,
      challengeOptions: parsedChallenges,
    });
    setSettings(updated);

    if (adminCreds.username && adminCreds.password) {
      saveAdminCredentials(adminCreds);
    }
    showToast('Form customization & credentials saved!');
  };

  const handleResetSettings = () => {
    const defaults = resetFormSettings();
    setSettings(defaults);
    setBudgetText(defaults.budgetOptions.join('\n'));
    setChallengeText(defaults.challengeOptions.join('\n'));
    showToast('Reset to default India form settings');
  };

  const exportCSV = () => {
    if (!messages.length) return;
    const headers = ['Date', 'Name', 'Email', 'Phone', 'City', 'Service', 'Budget (INR)', 'Stage', 'Preferred', 'Status', 'Message'];
    const escape = (val) => `"${String(val || '').replace(/"/g, '""')}"`;
    const rows = messages.map((m) =>
      [
        new Date(m.createdAt).toLocaleString('en-IN'),
        m.name,
        m.email,
        m.phone,
        m.city,
        m.challenge,
        m.budget,
        m.stage,
        m.preferredContact,
        m.status,
        m.message,
      ]
        .map(escape)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `inquiries_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const filteredMessages = useMemo(() => {
    return messages.filter((m) => {
      const matchesStatus = statusFilter === 'all' || m.status === statusFilter;
      const q = searchQuery.toLowerCase().trim();
      const matchesQuery =
        !q ||
        [m.name, m.email, m.phone, m.city, m.challenge, m.budget, m.message]
          .filter(Boolean)
          .some((field) => field.toLowerCase().includes(q));
      return matchesStatus && matchesQuery;
    });
  }, [messages, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    return {
      total: messages.length,
      new: messages.filter((m) => m.status === 'new').length,
      replied: messages.filter((m) => m.status === 'replied').length,
      archived: messages.filter((m) => m.status === 'archived').length,
    };
  }, [messages]);

  const formatIndianPhoneForWa = (phone) => {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10) return `91${digits}`;
    return digits;
  };

  if (!session) {
    return (
      <section className="admin-section">
        <div className="admin-login-card">
          <div className="admin-login-icon">
            <Shield size={28} color="#ff5c28" />
          </div>
          <h1 className="admin-login-title">Admin Dashboard</h1>
          <p className="admin-login-subtitle">
            Sign in with your admin credentials to view client inquiries, customize the India contact form, and manage delivery keys.
          </p>

          {isLocked ? (
            <div className="admin-lockout-banner" role="alert">
              <Clock size={20} color="#f87171" />
              <div>
                <strong>Login Temporarily Locked</strong>
                <p>
                  {MAX_LOGIN_ATTEMPTS} invalid login attempts detected. Try again in{' '}
                  <span className="admin-lockout-timer">{formatCountdown(remainingMs)}</span>.
                </p>
              </div>
            </div>
          ) : (
            authError && <div className="form-error-banner">{authError}</div>
          )}

          <form className="admin-login-form" onSubmit={handleLogin}>
            <div className="form-group">
              <label htmlFor="admin-user">ADMIN USERNAME</label>
              <input
                id="admin-user"
                type="text"
                placeholder="admin"
                required
                disabled={isLocked}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="admin-pass">PASSWORD</label>
              <div className="password-input-wrap">
                <input
                  id="admin-pass"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter password"
                  required
                  disabled={isLocked}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowPassword((v) => !v)}
                  disabled={isLocked}
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn-pill btn-pill-orange admin-login-submit"
              disabled={authLoading || isLocked}
            >
              <KeyRound size={16} />
              <span>
                {isLocked
                  ? `Locked (${formatCountdown(remainingMs)})`
                  : authLoading
                    ? 'Verifying...'
                    : 'Sign In to Dashboard'}
              </span>
            </button>
          </form>

          <p className="admin-login-hint">
            Default local credentials: <code>admin</code> / <code>rishi@2026</code> (override via <code>.env</code> or update inside Settings).
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="admin-section">
      <div className="admin-container">
        {toast && (
          <div className="admin-toast">
            <CheckCircle2 size={16} color="#22c55e" />
            <span>{toast}</span>
          </div>
        )}

        {/* Header */}
        <div className="admin-header">
          <div>
            <span className="admin-kicker">PORTFOLIO CONTROL CENTER</span>
            <h1 className="admin-title">Inquiries & Customization</h1>
            <p className="admin-meta">
              Signed in as <strong>{session.username}</strong> • Storage: <code>{storageMode}</code>
            </p>
          </div>

          <div className="admin-header-actions">
            <button
              type="button"
              className={`admin-tab-btn ${activeTab === 'inbox' ? 'active' : ''}`}
              onClick={() => setActiveTab('inbox')}
            >
              <Inbox size={16} />
              <span>Inbox ({counts.total})</span>
            </button>
            <button
              type="button"
              className={`admin-tab-btn ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <Settings size={16} />
              <span>Customization & Credentials</span>
            </button>
            <button type="button" className="admin-logout-btn" onClick={handleLogout}>
              <LogOut size={16} />
              <span>Logout</span>
            </button>
          </div>
        </div>

        {activeTab === 'inbox' ? (
          <>
            {/* KPI Stats */}
            <div className="admin-stats-grid">
              <div className="admin-stat-card">
                <span className="admin-stat-label">Total Inquiries</span>
                <strong className="admin-stat-value">{counts.total}</strong>
              </div>
              <div className="admin-stat-card">
                <span className="admin-stat-label">New / Unread</span>
                <strong className="admin-stat-value" style={{ color: '#ff5c28' }}>{counts.new}</strong>
              </div>
              <div className="admin-stat-card">
                <span className="admin-stat-label">Replied</span>
                <strong className="admin-stat-value" style={{ color: '#22c55e' }}>{counts.replied}</strong>
              </div>
              <div className="admin-stat-card">
                <span className="admin-stat-label">Archived</span>
                <strong className="admin-stat-value">{counts.archived}</strong>
              </div>
            </div>

            {/* Toolbar */}
            <div className="admin-toolbar">
              <div className="admin-search-box">
                <Search size={16} />
                <input
                  type="text"
                  placeholder="Search by name, city, phone, budget, or message..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="admin-filter-pills">
                {['all', 'new', 'reviewed', 'replied', 'archived'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`admin-filter-pill ${statusFilter === st ? 'active' : ''}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st.charAt(0).toUpperCase() + st.slice(1)}
                  </button>
                ))}
              </div>

              <div className="admin-toolbar-right">
                <button type="button" className="admin-icon-btn" onClick={loadMessages} title="Refresh">
                  <RefreshCw size={16} className={loadingMessages ? 'spin' : ''} />
                  <span>Refresh</span>
                </button>
                <button type="button" className="admin-icon-btn" onClick={exportCSV} disabled={!messages.length}>
                  <Download size={16} />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {/* Messages List */}
            {filteredMessages.length === 0 ? (
              <div className="admin-empty-state">
                <Inbox size={40} color="var(--text-dim)" />
                <h3>No inquiries found</h3>
                <p>
                  {messages.length === 0
                    ? 'When someone submits the contact form on the homepage, their response will appear right here.'
                    : 'Try clearing your search or status filter.'}
                </p>
              </div>
            ) : (
              <div className="admin-messages-list">
                {filteredMessages.map((msg) => (
                  <article key={msg.id} className={`admin-message-card status-${msg.status}`}>
                    <div className="admin-msg-top">
                      <div>
                        <div className="admin-msg-title-row">
                          <h3>{msg.name}</h3>
                          <span className={`admin-status-badge badge-${msg.status}`}>{msg.status}</span>
                        </div>
                        <p className="admin-msg-sub">
                          {msg.email} • {msg.phone} {msg.city ? `• ${msg.city}` : ''}
                        </p>
                      </div>
                      <span className="admin-msg-date">
                        {new Date(msg.createdAt).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>

                    <div className="admin-msg-tags">
                      {msg.challenge && <span className="admin-tag">Service: {msg.challenge}</span>}
                      {msg.budget && <span className="admin-tag">Budget: {msg.budget}</span>}
                      {msg.stage && <span className="admin-tag">Stage: {msg.stage}</span>}
                      {msg.preferredContact && <span className="admin-tag">Prefer: {msg.preferredContact}</span>}
                    </div>

                    <p className="admin-msg-body">{msg.message}</p>

                    <div className="admin-msg-actions">
                      <div className="admin-msg-reply-links">
                        <a
                          href={`https://wa.me/${formatIndianPhoneForWa(msg.phone)}?text=${encodeURIComponent(`Hi ${msg.name}, thanks for reaching out via my portfolio!`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="admin-reply-btn whatsapp"
                        >
                          <MessageSquare size={14} />
                          <span>WhatsApp</span>
                        </a>
                        <a
                          href={`mailto:${msg.email}?subject=${encodeURIComponent(`Re: Your Project Inquiry (${msg.challenge || 'Portfolio'})`)}`}
                          className="admin-reply-btn email"
                        >
                          <Mail size={14} />
                          <span>Email</span>
                        </a>
                      </div>

                      <div className="admin-msg-controls">
                        <select
                          aria-label="Update status"
                          value={msg.status}
                          onChange={(e) => handleStatusChange(msg.id, e.target.value)}
                          className="admin-status-select"
                        >
                          <option value="new">New</option>
                          <option value="reviewed">Reviewed</option>
                          <option value="replied">Replied</option>
                          <option value="archived">Archived</option>
                        </select>
                        <button
                          type="button"
                          className="admin-delete-btn"
                          onClick={() => handleDelete(msg.id)}
                          aria-label="Delete inquiry"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        ) : (
          /* Settings & Credentials Tab */
          <form className="admin-settings-form" onSubmit={handleSaveSettings}>
            <div className="admin-settings-grid">
              {/* Card 1: Form Copy & India Localization */}
              <div className="admin-settings-card">
                <h2>Form Copy & Branding</h2>
                <div className="form-group">
                  <label htmlFor="s-titleTop">HEADLINE TOP</label>
                  <input
                    id="s-titleTop"
                    type="text"
                    value={settings.titleTop}
                    onChange={(e) => setSettings({ ...settings, titleTop: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-titleHighlight">HEADLINE HIGHLIGHT</label>
                  <input
                    id="s-titleHighlight"
                    type="text"
                    value={settings.titleHighlight}
                    onChange={(e) => setSettings({ ...settings, titleHighlight: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-titleSub">HEADLINE SUBTEXT</label>
                  <input
                    id="s-titleSub"
                    type="text"
                    value={settings.titleSub}
                    onChange={(e) => setSettings({ ...settings, titleSub: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-badgeTitle">BADGE TITLE</label>
                  <input
                    id="s-badgeTitle"
                    type="text"
                    value={settings.badgeTitle}
                    onChange={(e) => setSettings({ ...settings, badgeTitle: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-badgeDesc">BADGE DESCRIPTION</label>
                  <input
                    id="s-badgeDesc"
                    type="text"
                    value={settings.badgeDesc}
                    onChange={(e) => setSettings({ ...settings, badgeDesc: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-submitBtn">SUBMIT BUTTON LABEL</label>
                  <input
                    id="s-submitBtn"
                    type="text"
                    value={settings.submitButtonText}
                    onChange={(e) => setSettings({ ...settings, submitButtonText: e.target.value })}
                  />
                </div>
              </div>

              {/* Card 2: Fields & Indian Currency Options */}
              <div className="admin-settings-card">
                <h2>Fields & INR Options</h2>
                <div className="admin-toggles-list">
                  <label className="admin-checkbox-row">
                    <input
                      type="checkbox"
                      checked={settings.showCityField}
                      onChange={(e) => setSettings({ ...settings, showCityField: e.target.checked })}
                    />
                    <span>Show Indian City / State Dropdown</span>
                  </label>
                  <label className="admin-checkbox-row">
                    <input
                      type="checkbox"
                      checked={settings.showBudgetField}
                      onChange={(e) => setSettings({ ...settings, showBudgetField: e.target.checked })}
                    />
                    <span>Show Project Budget (₹ INR)</span>
                  </label>
                  <label className="admin-checkbox-row">
                    <input
                      type="checkbox"
                      checked={settings.showStageField}
                      onChange={(e) => setSettings({ ...settings, showStageField: e.target.checked })}
                    />
                    <span>Show Monthly Revenue / Business Stage</span>
                  </label>
                  <label className="admin-checkbox-row">
                    <input
                      type="checkbox"
                      checked={settings.showPreferredContact}
                      onChange={(e) => setSettings({ ...settings, showPreferredContact: e.target.checked })}
                    />
                    <span>Show Preferred Way to Connect</span>
                  </label>
                </div>

                <div className="form-group">
                  <label htmlFor="s-budgets">BUDGET OPTIONS (ONE PER LINE)</label>
                  <textarea
                    id="s-budgets"
                    rows={4}
                    value={budgetText}
                    onChange={(e) => setBudgetText(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="s-challenges">SERVICE / CHALLENGE OPTIONS (ONE PER LINE)</label>
                  <textarea
                    id="s-challenges"
                    rows={4}
                    value={challengeText}
                    onChange={(e) => setChallengeText(e.target.value)}
                  />
                </div>
              </div>

              {/* Card 3: Delivery Credentials (Web3Forms, Webhook, WhatsApp) */}
              <div className="admin-settings-card">
                <h2>Notification & Delivery Credentials</h2>
                <div className="form-group">
                  <label htmlFor="s-wa">YOUR WHATSAPP NUMBER (+91)</label>
                  <input
                    id="s-wa"
                    type="text"
                    placeholder="+91 98765 43210"
                    value={settings.whatsappNumber}
                    onChange={(e) => setSettings({ ...settings, whatsappNumber: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-email">RECEIVER EMAIL</label>
                  <input
                    id="s-email"
                    type="email"
                    placeholder="you@domain.in"
                    value={settings.receiverEmail}
                    onChange={(e) => setSettings({ ...settings, receiverEmail: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-w3">WEB3FORMS ACCESS KEY (INSTANT EMAIL)</label>
                  <input
                    id="s-w3"
                    type="text"
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                    value={settings.web3formsKey}
                    onChange={(e) => setSettings({ ...settings, web3formsKey: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-wh">WEBHOOK URL (SLACK / DISCORD / ZAPIER)</label>
                  <input
                    id="s-wh"
                    type="url"
                    placeholder="https://hooks.slack.com/services/..."
                    value={settings.webhookUrl}
                    onChange={(e) => setSettings({ ...settings, webhookUrl: e.target.value })}
                  />
                </div>
              </div>

              {/* Card 4: Admin Credentials & Success Message */}
              <div className="admin-settings-card">
                <h2>Admin Login Credentials & Confirmation</h2>
                <div className="form-group">
                  <label htmlFor="c-user">ADMIN USERNAME</label>
                  <input
                    id="c-user"
                    type="text"
                    value={adminCreds.username}
                    onChange={(e) => setAdminCreds({ ...adminCreds, username: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="c-pass">ADMIN PASSWORD</label>
                  <input
                    id="c-pass"
                    type="text"
                    value={adminCreds.password}
                    onChange={(e) => setAdminCreds({ ...adminCreds, password: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-sucTitle">SUCCESS TITLE</label>
                  <input
                    id="s-sucTitle"
                    type="text"
                    value={settings.successTitle}
                    onChange={(e) => setSettings({ ...settings, successTitle: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="s-sucMsg">SUCCESS MESSAGE</label>
                  <textarea
                    id="s-sucMsg"
                    rows={3}
                    value={settings.successMessage}
                    onChange={(e) => setSettings({ ...settings, successMessage: e.target.value })}
                  />
                </div>
              </div>
            </div>

            <div className="admin-settings-actions">
              <button type="button" className="admin-icon-btn" onClick={handleResetSettings}>
                <RotateCcw size={16} />
                <span>Reset Defaults</span>
              </button>
              <button type="submit" className="btn-pill btn-pill-orange btn-submit">
                <span>Save All Settings</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
