(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const panel = byId('cloud-auth');
  const form = byId('cloud-form');
  const status = byId('cloud-status');
  const config = window.UMH_SUPABASE;
  let project;
  try { project = new URL(config?.url); } catch { return; }
  if (project.protocol !== 'https:' || !project.hostname.endsWith('.supabase.co') ||
      project.username || project.password || project.pathname !== '/' ||
      project.search || project.hash || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey)) return;

  panel.hidden = false;
  const legacy = byId('legacy-account');
  legacy.before(panel);
  legacy.open = false;
  const feedback = message => { status.textContent = message; };
  const storageKey = 'umh-cloud-auth:' + project.hostname;
  const verifierKey = storageKey + '-code-verifier';
  const sessionStore = new Map();
  function updateStorage(key, value) {
    if (key !== verifierKey) {
      if (value === null) sessionStore.delete(key);
      else sessionStore.set(key, value);
      return;
    }
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
  const storage = {
    getItem: key => key === verifierKey ? localStorage.getItem(key) : sessionStore.get(key) ?? null,
    setItem: updateStorage,
    removeItem: key => updateStorage(key, null)
  };

  let clientPromise, client, busy = false, registering = false, signedIn = false;
  let routeRevision = 0;
  function loadSdk() {
    if (window.supabase?.createClient) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.js';
      script.integrity = 'sha384-rwykjmWNwVxboyFmvK9OXN0wj9hnMHA2aAHtits54DuACyCq0M2PrSNxhRb+hvXT';
      script.crossOrigin = 'anonymous';
      const timer = setTimeout(fail, 10000);
      function fail() {
        clearTimeout(timer);
        script.remove();
        reject(new Error('SDK unavailable'));
      }
      script.onload = () => { clearTimeout(timer); resolve(); };
      script.onerror = fail;
      document.head.append(script);
    });
  }
  function getClient() {
    if (!clientPromise) clientPromise = loadSdk().then(() => {
      client = window.supabase.createClient(project.origin, config.publishableKey, {
        auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true,
          autoRefreshToken: false, storageKey, storage }
      });
      client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || (signedIn && !session)) showSignedIn(false);
      });
      return client;
    }).catch(error => { clientPromise = null; throw error; });
    return clientPromise;
  }

  async function deriveAuthSecret(email, password) {
    const utf8 = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveBits']);
    const derived = await crypto.subtle.deriveBits({
      name: 'PBKDF2', salt: utf8.encode('umh-auth-v1:' + email), iterations: 600000, hash: 'SHA-256'
    }, base, 256);
    return btoa(String.fromCharCode(...new Uint8Array(derived))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }

  function showSignedIn(active) {
    signedIn = active;
    form.hidden = active;
    byId('cloud-modes').hidden = active;
    byId('cloud-logout').hidden = !active;
    panel.hidden = active && !!window.UMHLocalVault?.current()?.unified;
    window.dispatchEvent(new Event('umh-email-session'));
  }
  function setMode(register) {
    registering = register;
    byId('cloud-login').setAttribute('aria-pressed', String(!register));
    byId('cloud-register').setAttribute('aria-pressed', String(register));
    byId('cloud-consent-row').hidden = !register;
    byId('cloud-consent').required = register;
    byId('cloud-password').autocomplete = register ? 'new-password' : 'current-password';
    byId('cloud-confirm-row').hidden = !register;
    byId('cloud-email-help').hidden = !register;
    byId('cloud-confirm').required = register;
    byId('cloud-submit').textContent = register ? 'Tạo tài khoản UMH' : 'Đăng nhập UMH';
    byId('cloud-password').value = '';
    byId('cloud-confirm').value = '';
    byId('cloud-consent').checked = false;
    feedback('');
  }
  byId('cloud-login').onclick = () => { if (!busy) setMode(false); };
  byId('cloud-register').onclick = () => { if (!busy) setMode(true); };

  function authFeedback(error) {
    if (navigator.onLine === false) return 'Bạn đang ngoại tuyến. Bạn vẫn có thể dùng chế độ khách hoặc tài khoản trên máy.';
    switch (error?.code) {
      case 'email_address_not_authorized':
        return 'Email này chưa được máy chủ gửi thư cho phép. Để thử UMH, hãy dùng email thuộc tổ chức UMH Lab.';
      case 'over_email_send_rate_limit':
      case 'over_request_rate_limit':
        return 'Supabase đang giới hạn số lần gửi hoặc thử đăng nhập. Hãy đợi rồi thử lại.';
      case 'email_not_confirmed':
        return 'Hãy mở thư xác nhận UMH rồi quay lại đăng nhập.';
      case 'invalid_credentials':
        return 'Email hoặc mật khẩu UMH chưa đúng. Nếu chưa có tài khoản, chọn Đăng ký.';
      case 'signup_disabled':
        return 'Đăng ký đang bị tắt trong dự án Supabase.';
      case 'email_address_invalid':
        return 'Địa chỉ email chưa hợp lệ. Hãy kiểm tra và nhập lại.';
      case 'otp_expired':
        return 'Liên kết xác nhận đã hết hạn hoặc đã dùng. Nếu đã xác nhận email, chọn Đăng nhập.';
      case 'umh_missing_verifier':
        return 'UMH không mở được phiên từ liên kết này. Nếu bạn đã xác nhận email, hãy đăng nhập bằng email và mật khẩu vừa đặt.';
      default:
        return 'Chưa thể xác thực qua email. Kiểm tra kết nối, thông tin đăng nhập và xác nhận email trước khi thử lại.';
    }
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    byId('cloud-submit').disabled = true;
    byId('cloud-logout').disabled = true;
    feedback('Đang xử lý…');
    try { await action(); }
    catch (error) { feedback(authFeedback(error)); }
    finally {
      busy = false;
      byId('cloud-submit').disabled = false;
      byId('cloud-logout').disabled = false;
    }
  }
  const onAccount = () => location.hash === '#tai-khoan';
  function acceptSession() {
    showSignedIn(true);
    feedback('Đã xác thực tài khoản email. Nhật ký vẫn lưu trên thiết bị này.');
  }
  async function openUnified(session, email, password, isCurrent) {
    const local = window.UMHLocalVault;
    await local.openUnified(session.user.id, email, password, isCurrent);
    if (!isCurrent()) return;
    form.reset();
    acceptSession();
    await window.UMHSync?.open(password);
  }
  async function signOut() {
    try {
      const result = await client?.auth.signOut({ scope: 'local' });
      if (result?.error) throw result.error;
    } finally {
      sessionStore.clear();
      showSignedIn(false);
    }
  }
  byId('cloud-logout').onclick = () => run(async () => {
    await signOut();
    feedback('Đã đăng xuất tài khoản email.');
  });
  window.UMHEmailSession = Object.freeze({
    async forSync() {
      if (!signedIn || !client) return null;
      const { data, error } = await client.auth.getSession();
      return !error && data.session?.user ? { client, uid: data.session.user.id } : null;
    }
  });
  window.addEventListener('umh-local-lock', () => {
    if (signedIn) void signOut().catch(() => {});
    else showSignedIn(false);
  });
  window.addEventListener('umh-local-open', () => {
    if (window.UMHLocalVault?.current()?.unified) panel.hidden = true;
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    const email = byId('cloud-email').value.trim().toLowerCase();
    const password = byId('cloud-password').value;
    const confirmation = byId('cloud-confirm').value;
    const revision = routeRevision;
    if (password.length < 10) {
      feedback('Mật khẩu email cần ít nhất 10 ký tự.');
      return;
    }
    if (registering && password !== confirmation) {
      feedback('Hai mật khẩu chưa trùng nhau.');
      return;
    }
    byId('cloud-password').value = '';
    byId('cloud-confirm').value = '';
    void run(async () => {
      if (!crypto.subtle) throw new Error();
      if (!registering && navigator.onLine === false) {
        await window.UMHLocalVault.openOffline(email, password, () => onAccount() && revision === routeRevision);
        form.reset();
        return;
      }
      const authSecret = await deriveAuthSecret(email, password);
      if (!onAccount() || revision !== routeRevision) { feedback(''); return; }
      const { auth } = await getClient();
      if (!onAccount() || revision !== routeRevision) { feedback(''); return; }
      const redirect = location.origin + location.pathname;
      const result = registering
        ? await auth.signUp({ email, password: authSecret, options: { emailRedirectTo: redirect } })
        : await auth.signInWithPassword({ email, password: authSecret });
      if (result.error) throw result.error;
      if (!onAccount() || revision !== routeRevision) {
        if (result.data.session) await signOut();
        feedback('');
        return;
      }
      if (registering && !result.data.session) {
        setMode(false);
        feedback('Nếu đây là tài khoản mới, hãy mở liên kết xác nhận trong email bằng trình duyệt đã đăng ký. Nếu email đã xác nhận, hãy đăng nhập bằng mật khẩu đã đặt.');
        return;
      }
      if (!result.data.session) throw new Error();
      try {
        await openUnified(result.data.session, email, password, () => onAccount() && revision === routeRevision);
        if (!onAccount() || revision !== routeRevision) await signOut();
      } catch {
        await signOut().catch(() => {});
        throw new Error();
      }
    });
  });

  window.addEventListener('hashchange', () => {
    if (!onAccount()) {
      routeRevision++;
      form.reset();
      if (signedIn && !window.UMHLocalVault?.current()) void signOut().catch(() => {});
    }
  });
  window.addEventListener('pagehide', () => {
    routeRevision++;
    sessionStore.clear();
    form.reset();
    showSignedIn(false);
    feedback('');
  });
  const url = new URL(location.href);
  const code = url.searchParams.get('code');
  const fragment = new URLSearchParams(url.hash.slice(1));
  const callbackError = url.searchParams.get('error_code') || fragment.get('error_code');
  if (code || callbackError) {
    url.hash = 'tai-khoan';
    for (const key of ['code', 'error', 'error_code', 'error_description']) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
    window.dispatchEvent(new Event('hashchange'));
    void run(async () => {
      const revision = routeRevision;
      if (callbackError) throw { code: callbackError };
      if (!code || !storage.getItem(verifierKey)) throw { code: 'umh_missing_verifier' };
      const { auth } = await getClient();
      const { data, error } = await auth.exchangeCodeForSession(code);
      if (error) throw error;
      if (!data.session) throw new Error();
      if (!onAccount() || routeRevision !== revision) { await signOut(); return; }
      // The PKCE callback has no password with which to unlock the encrypted vault.
      await auth.signOut({ scope: 'local' });
      setMode(false);
      feedback('Đã xác nhận email. Hãy đăng nhập UMH để mở nhật ký.');
    });
  }
})();
