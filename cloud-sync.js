(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const local = window.UMHLocalVault;
  const merge = window.UMHCloudMerge;
  const panel = byId('sync-panel');
  const pullInterval = 20000;
  const pendingMessage = 'Đã lưu trên máy. Đang chờ đồng bộ…';
  let active = null, timer, busy = false, retryDelay = 3000;
  let revision = 0;
  function feedback(message) {
    for (const id of ['sync-status','write-sync-status','history-sync-status']) {
      const node = byId(id);
      if (node.textContent !== message) node.textContent = message;
    }
  }
  function localAccount() {
    const account = local.current();
    if (!account?.envelope) throw new Error('Hãy mở tài khoản trên máy đã nâng cấp lên v2.');
    return account;
  }
  function refresh() {
    const available = Boolean(window.UMHEmailSession && local.current()?.unified);
    byId('sync-nav').hidden = !available;
    byId('write-sync-status').hidden = !available;
    byId('history-sync').hidden = !available;
    if (!available) panel.hidden = true;
    byId('sync-now').disabled = busy || !active;
    byId('history-sync-now').disabled = busy || !active;
    byId('sync-off').disabled = !active;
    byId('sync-erase').disabled = busy;
    byId('sync-connect-button').disabled = busy || !!active;
    byId('sync-connect').hidden = !!active;
  }
  function stop() {
    revision++;
    clearTimeout(timer);
    active = null;
    retryDelay = 3000;
    byId('sync-connect').reset();
    byId('sync-legacy-label').hidden = true;
    byId('sync-legacy-password').required = false;
    feedback('Đồng bộ đang tắt trên thiết bị này.');
    refresh();
  }
  function current(context) {
    return active === context && local.current()?.id === context.localId;
  }
  async function emailSession() {
    const session = await window.UMHEmailSession?.forSync();
    if (!session) throw new Error('Hãy đăng nhập tài khoản email ở trang Tài khoản.');
    return session;
  }
  const authorised = async (email, send) => {
    const check = await emailSession();
    if (check.uid !== email.uid) throw new Error('Tài khoản email đã thay đổi.');
    return send(check.client);
  };
  async function read(email) {
    return authorised(email, async client => {
      const { data, error } = await client.from('umh_vaults').select('generation,version,blob').eq('user_id', email.uid).maybeSingle();
      if (error) throw error;
      return data;
    });
  }
  async function change(email, action, row, blob, stillAllowed) {
    return authorised(email, async client => {
      if (!stillAllowed()) return false;
      const { data, error } = await client.rpc('umh_vault_change', {
        action, expected_generation: row?.generation ?? null, expected_version: row?.version ?? null,
        next_blob: blob
      });
      if (error?.code === '23514') throw new RangeError('Vault size');
      if (error) throw error;
      return data === true;
    });
  }
  const emptyBinding = context => ({
    uid: context.email.uid, generation: context.generation,
    device: crypto.randomUUID(), counter: 0, refs: []
  });
  function schedule(delay = 3000) {
    clearTimeout(timer);
    if (active) timer = setTimeout(() => busy ? schedule() : void runSync(), delay);
  }
  function reportSynced(conflicts) {
    feedback('Đã đồng bộ lúc ' + new Date().toLocaleTimeString('vi-VN', { hour:'2-digit', minute:'2-digit' }) +
      (conflicts ? '. Đã giữ riêng ' + conflicts + ' bản xung đột trong Lịch sử.' : '.'));
  }
  async function apply(context, row) {
    const account = localAccount();
    const binding = account.data.cloudSync || emptyBinding(context);
    if (binding.uid !== context.email.uid || binding.generation !== row.generation) return false;
    const remote = await local.openCloud(context.cloud, row.blob);
    const changed = await merge.localChanges(account.data.entries, binding);
    const cells = merge.merge(changed.cells, remote.cells);
    const material = await merge.materialize(cells);
    const cloudSync = { ...binding, refs: material.refs, counter: changed.counter };
    const push = JSON.stringify(cells) !== JSON.stringify(remote.cells);
    const differs = JSON.stringify(account.data.entries) !== JSON.stringify(material.entries) ||
      JSON.stringify(cloudSync) !== JSON.stringify(account.data.cloudSync);
    if (!current(context) || local.current() !== account) return false;
    if (differs) {
      // Persist merged entries and their revision metadata together before publishing.
      const saved = await local.persist(account, { entries: material.entries, cloudSync }, () => current(context));
      if (!saved) return false;
    }
    if (!current(context)) return false;
    if (push) {
      const blob = await local.sealCloud({ ...context.cloud, envelope: { ...context.cloud.envelope, password: row.blob.password } }, { cells });
      if (!await change(context.email, 'save', row, blob, () => current(context))) return false;
    }
    if (differs && current(context)) local.redraw();
    if (!current(context)) return false;
    context.lastVersion = push ? null : row.version;
    context.lastEntries = differs ? material.entries : account.data.entries;
    context.conflicts = material.conflicts;
    return true;
  }
  async function runSync() {
    const context = active;
    if (!context || busy) return;
    busy = true;
    refresh();
    if (!context.lastEntries || local.current().data.entries !== context.lastEntries) feedback('Đang đồng bộ…');
    try {
      if (navigator.onLine === false) throw new Error('offline');
      for (let attempt = 0; attempt < 3 && current(context); attempt++) {
        const row = await read(context.email);
        if (!current(context)) return;
        if (!row?.blob || row.generation !== context.generation) {
          stop();
          feedback('Bản đám mây đã bị xóa hoặc thay thế. Nhật ký trên máy vẫn còn. Hãy chủ động kết nối lại nếu muốn.');
          return;
        }
        if (row.version === context.lastVersion && local.current()?.data.entries === context.lastEntries) {
          reportSynced(context.conflicts || 0);
          retryDelay = 3000;
          if (!document.hidden) schedule(pullInterval);
          return;
        }
        if (await apply(context, row)) {
          if (!current(context)) return;
          retryDelay = 3000;
          // The user can save again while the previous cloud write is in flight.
          if (local.current().data.entries !== context.lastEntries) {
            feedback(pendingMessage);
            schedule(0);
          } else {
            reportSynced(context.conflicts);
            if (!document.hidden) schedule(pullInterval);
          }
          return;
        }
      }
      if (current(context)) throw new Error('Retry');
    } catch (error) {
      if (current(context)) {
        if (error instanceof RangeError) {
          feedback('Bản mã vượt dung lượng kho đồng bộ. Nhật ký vẫn được giữ trên máy.');
          return;
        }
        feedback(navigator.onLine === false ? 'Ngoại tuyến. UMH sẽ thử lại khi có mạng.' :
          'Đồng bộ chưa hoàn tất. Nhật ký vẫn ở trên máy. UMH sẽ thử lại.');
        schedule(retryDelay);
        retryDelay = Math.min(retryDelay * 2, 120000);
      }
    } finally { busy = false; refresh(); }
  }
  async function connect(password, { automatic = false, legacyPassword = '' } = {}) {
    if (busy || active) return;
    busy = true;
    refresh();
    feedback('Đang mở kho đồng bộ…');
    const request = revision;
    byId('sync-legacy-label').hidden = true;
    byId('sync-legacy-password').required = false;
    try {
      const account = localAccount();
      if (!account.unified) throw new Error('Local-only account');
      const stillAllowed = () => revision === request && local.current()?.id === account.id;
      const email = await emailSession();
      let row = await read(email);
      if (!stillAllowed()) return;
      const previous = local.current().data.cloudSync;
      if (previous && previous.uid !== email.uid) throw new Error('Different owner');
      let cloud;
      if (row?.blob) {
        try { cloud = await local.unlockCloud(email.uid, row.blob, password); }
        catch {
          if (!legacyPassword) {
            byId('sync-legacy-label').hidden = false;
            byId('sync-legacy-password').required = true;
            feedback('Kho S3 cũ cần mật khẩu kho đã đặt trước đây. Nhập mật khẩu kho cũ và mật khẩu UMH để chuyển đổi một lần.');
            return;
          }
          const original = await local.unlockCloud(email.uid, row.blob, legacyPassword);
          cloud = await local.rewrapCloud(original, legacyPassword, password);
          const wrapped = { ...row.blob, password: cloud.envelope.password };
          if (!await change(email, 'save', row, wrapped, stillAllowed)) throw new Error('Changed');
          row = await read(email);
          if (!row?.blob) throw new Error('Missing');
          cloud = await local.unlockCloud(email.uid, row.blob, password);
        }
      } else {
        if (automatic && row) {
          feedback('Kho đám mây đã bị xóa. Bạn có thể bật lại đồng bộ khi muốn tạo kho mới.');
          return;
        }
        if (!automatic && !confirm('Tạo kho đồng bộ từ nhật ký trên máy này?')) {
          feedback('Đã hủy kết nối kho.');
          return;
        }
        cloud = await local.createCloud(email.uid, password);
        // Two devices can open a fresh account at once. Read the winner's vault either way.
        await change(email, 'init', row, JSON.parse(cloud.raw), stillAllowed);
        const expectedGeneration = row?.generation;
        row = await read(email);
        if (!row?.blob) throw new Error('Missing');
        if (expectedGeneration && row.generation !== expectedGeneration) throw new Error('Generation changed');
        cloud = await local.unlockCloud(email.uid, row.blob, password);
      }
      if (!stillAllowed()) return;
      const { id, secret, envelope } = cloud;
      const context = { cloud: { id, secret, envelope }, email, generation: row.generation, localId: account.id };
      if (previous && previous.generation !== row.generation) {
        if (automatic || !confirm('Kho đám mây đã thay đổi. Dùng kho này và gộp với nhật ký còn trên máy?')) {
          feedback('Kho đã thay đổi. Hãy bật lại đồng bộ nếu bạn muốn gộp nhật ký trên máy.');
          return;
        }
        if (!await local.persist(local.current(), { cloudSync: emptyBinding(context) }, stillAllowed)) throw new Error('Changed');
      }
      if (!stillAllowed()) return;
      active = context;
      byId('sync-connect').reset();
      schedule(0);
    } catch {
      if (revision === request) feedback('Chưa mở được kho đồng bộ. Kiểm tra mật khẩu và kết nối. Bạn vẫn có thể viết nhật ký trên máy.');
    } finally { busy = false; refresh(); }
  }
  window.UMHSync = Object.freeze({
    async open(password) {
      byId('sync-nav').click();
      if (local.current()?.data.syncPaused) {
        feedback('Đồng bộ đang tắt trên thiết bị này.');
        return;
      }
      await connect(password, { automatic: true });
    }
  });
  byId('sync-connect').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || active || !event.currentTarget.reportValidity()) return;
    const password = byId('sync-password').value;
    const legacyPassword = byId('sync-legacy-password').value;
    byId('sync-password').value = '';
    byId('sync-legacy-password').value = '';
    const account = local.current();
    try {
      if (!await local.verifyPassword(account, password)) {
        feedback('Mật khẩu tài khoản UMH chưa đúng.');
        return;
      }
      if (account.data.syncPaused && !await local.persist(account, { syncPaused: false }, () => local.current()===account)) return;
      await connect(password, { legacyPassword });
    } catch {
      feedback('Chưa mở được kho đồng bộ. Hãy thử lại.');
    }
  });
  const syncNow = () => { clearTimeout(timer); void runSync(); };
  byId('sync-now').onclick = syncNow;
  byId('history-sync-now').onclick = syncNow;
  byId('sync-off').onclick = async () => {
    stop();
    const account = local.current();
    if (!account) return;
    try { await local.persist(account, { syncPaused: true }, () => local.current() === account); }
    catch { feedback('Đã tắt đồng bộ trong phiên này. Chưa lưu được lựa chọn cho lần sau.'); }
  };
  byId('sync-erase').onclick = async () => {
    if (busy || !confirm('Xóa bản mã nhật ký trên đám mây? Nhật ký trên các thiết bị vẫn được giữ.')) return;
    stop();
    busy = true;
    refresh();
    feedback('Đang xóa bản đám mây…');
    const request = revision;
    try {
      const account = localAccount();
      const email = await emailSession();
      if (account.data.cloudSync && account.data.cloudSync.uid !== email.uid) throw new Error();
      const row = await read(email);
      if (row?.blob && !await change(email, 'erase', row, null, () => revision === request && local.current()?.id === account.id)) {
        throw new Error();
      }
      if (revision === request) feedback('Đám mây hiện không giữ bản mã. Nhật ký vẫn ở trên máy.');
    } catch { if (revision === request) feedback('Chưa xác nhận được việc xóa. Hãy thử lại khi có mạng.'); }
    finally { busy = false; refresh(); }
  };
  for (const type of ['umh-local-lock', 'umh-email-session', 'pagehide']) window.addEventListener(type, stop);
  window.addEventListener('umh-local-open', refresh);
  window.addEventListener('umh-local-entry', () => {
    if (!active) return;
    feedback(pendingMessage);
    schedule(0);
  });
  window.addEventListener('online', () => schedule(0));
  window.addEventListener('offline', () => {
    if (!active) return;
    clearTimeout(timer);
    feedback('Ngoại tuyến. Nhật ký vẫn lưu trên máy.');
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && navigator.onLine !== false) schedule(0);
  });
  refresh();
})();
