(() => {
  'use strict';

  const UPC_SEND_MODE = 'manual';
  if (UPC_SEND_MODE !== 'manual') return;

  const byId = id => document.getElementById(id);
  const form = byId('upc-compose');
  const api = window.UMHJournalExport;
  const word = byId('compose-word');
  const chart = byId('compose-chart');
  const png = byId('compose-png');
  const totals = byId('compose-summary');
  const scope = byId('compose-scope');
  const consent = byId('compose-consent');
  const status = byId('compose-status');
  const preview = byId('upc-compose-preview');
  const previewBody = byId('compose-preview-body');
  const mail = byId('compose-mail');
  const share = byId('compose-share');
  const dayFilter = new Set();
  const excludedDays = new Set();
  const excludedEntries = new Set();
  const urls = new Set();
  const canMakeWord = !!window.docx?.Packer && !!api;
  let revision = 0;
  let approved = null;
  let prepared = [];
  let previewOpen = false;
  let busy = false;

  for (const id of ['compose-word-label', 'compose-chart-label', 'compose-summary-label']) byId(id).hidden = !canMakeWord;
  byId('compose-library').hidden = canMakeWord;
  byId('compose-official').href = byId('upc-official').href;
  const recipient = byId('upc-email-address').getAttribute('href');

  const active = () => location.hash === '#upc' && !byId('upc-booking').hidden;
  const wantsFiles = () => word.checked || png.checked;
  const wantsNotes = () => word.checked && !totals.checked;
  const wantsChart = () => chart.checked || totals.checked;
  const modes = () => ({
    word: word.checked, png: png.checked, includeChart: wantsChart(), includeNotes: wantsNotes()
  });
  const fields = () => ({
    fullName: byId('upc-name').value.trim(),
    studentCode: byId('upc-student').value.trim(),
    contact: byId('upc-contact').value.trim(),
    availability: byId('upc-availability').value.trim(),
    message: byId('upc-message').value.trim()
  });
  const range = () => ({ from: byId('compose-from').value, to: byId('compose-to').value });

  function selection() {
    if (!wantsFiles() || !api) return { report: null };
    const { from, to } = range();
    if (scope.value === 'range' && (!from || !to || from > to)) {
      return { report: null, issue: 'Hãy chọn đủ hai ngày theo thứ tự bắt đầu đến kết thúc.' };
    }
    const entries = records().filter(entry => !excludedDays.has(entry.day) && !excludedEntries.has(entry.id) &&
      (scope.value !== 'days' || dayFilter.has(entry.day)));
    const report = api.buildReport(entries, scope.value === 'range' ? { from, to } : undefined);
    return { report, issue: report ? '' : 'Chưa có bài nhật ký trong phạm vi đã chọn.' };
  }

  function snapshot(report) {
    return {
      revision,
      entries: report.entries.map(entry => [entry.id, entry.raw]),
      options: { ...fields(), ...modes(), exportedDay: localDay() }
    };
  }

  function matchesApproval(report) {
    return !!(active() && consent.checked && approved && report &&
      approved.revision === revision && approved.options.exportedDay === localDay() &&
      approved.entries.length === report.entries.length &&
      report.entries.every((entry, i) => entry.id === approved.entries[i][0] && entry.raw === approved.entries[i][1]));
  }

  function smartphoneCanShare() {
    if (!prepared.length || typeof navigator.share !== 'function') return false;
    try {
      return navigator.canShare?.({ files: prepared }) === true;
    } catch {
      return false;
    }
  }

  function clearFiles() {
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
    prepared = [];
    byId('compose-files').replaceChildren();
    byId('upc-compose-files').hidden = true;
    share.hidden = true;
  }

  function invalidate() {
    revision++;
    approved = null;
    consent.checked = false;
    clearFiles();
    status.textContent = '';
  }

  function renderCalendar() {
    const grouped = new Map();
    for (const entry of records()) {
      if (!grouped.has(entry.day)) grouped.set(entry.day, []);
      grouped.get(entry.day).push(entry);
    }
    renderUpcDayPicker(byId('compose-days'), byId('compose-date'), grouped, (group, day) => {
      const label = element('label', '');
      label.className = 'upc-check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = dayFilter.has(day);
      input.addEventListener('change', () => {
        if (input.checked) {
          dayFilter.add(day);
          excludedDays.delete(day);
        } else dayFilter.delete(day);
        invalidate();
        refresh();
      });
      label.append(input, element('span', 'Chọn ngày ' + upcDate(day)));
      group.append(label);
    });
  }

  function previewTable(headers, rows) {
    const viewport = element('div', '');
    viewport.className = 'upc-export-table';
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const value of headers) {
      const cell = element('th', value);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = table.createTBody();
    for (const values of rows) {
      const tr = body.insertRow();
      for (const value of values) tr.insertCell().textContent = value;
    }
    viewport.append(table);
    return viewport;
  }

  function skipButton(label, action) {
    const button = element('button', label);
    button.type = 'button';
    button.className = 'secondary';
    button.addEventListener('click', () => {
      action();
      invalidate();
      refresh();
      if (preview.hidden) scope.focus();
      else {
        const heading = byId('compose-preview-heading');
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    });
    return button;
  }

  function renderPreview(report) {
    previewBody.replaceChildren();
    preview.hidden = !previewOpen || !report;
    if (preview.hidden) return;
    const text = api.reportText(report, fields());
    if (word.checked) {
      previewBody.append(element('h4', text.title), ...text.metadata.map(value => element('p', value)),
        element('h4', 'Tổng quan'), ...text.summary.map(value => element('p', value)),
        previewTable(['Mức cảm xúc', 'Số ngày'], text.counts));
    }
    if (wantsChart() || png.checked) {
      const figure = element('figure', '');
      figure.className = 'chart';
      const svg = element('div', '');
      svg.innerHTML = api.chartSvg(report).replaceAll('umh-export-', 'umh-compose-');
      figure.append(svg, element('figcaption', report.method));
      previewBody.append(element('h4', 'Biểu đồ tâm trạng'), figure);
      if (wantsChart() && word.checked) previewBody.append(element('p', text.scale),
        previewTable(['Ngày hoặc khoảng ngày', 'Mức / 5', 'Số ngày có ghi'], text.points));
    }
    const canReadNotes = wantsNotes();
    previewBody.append(element('h4', canReadNotes ? 'Nhật ký chi tiết' : 'Điều chỉnh phạm vi dữ liệu'));
    for (const [day, entries] of report.days) {
      const group = element('details', '');
      group.append(element('summary', api.entryDate(day) + ' (' + entries.length + ' bài)'),
        skipButton('Bỏ ngày ' + upcDate(day), () => {
          excludedDays.add(day);
          dayFilter.delete(day);
          if (scope.value === 'days') renderCalendar();
        }));
      for (const entry of entries) {
        const article = element('article', '');
        article.append(element('b', api.entryTitle(entry)));
        if (canReadNotes) article.append(element('p', entry.note || 'Chỉ ghi cảm xúc.'));
        article.append(skipButton('Bỏ bài này', () => excludedEntries.add(entry.id)));
        group.append(article);
      }
      previewBody.append(group);
    }
    if (word.checked) previewBody.append(element('p', 'Tài liệu do người dùng tự nguyện chia sẻ, tạo bởi UMH. Đây không phải chẩn đoán.'));
  }

  function sizeEstimate(report) {
    const noteBytes = wantsNotes() ? report.entries.reduce((sum, entry) => sum + new Blob([entry.note]).size, 0) : 0;
    const wordSize = word.checked ? 24 + (wantsChart() ? 30 : 0) + noteBytes / 1024 + report.entries.length * .12 : 0;
    return Math.ceil(wordSize + (png.checked ? 30 : 0));
  }

  function refresh() {
    const selected = wantsFiles();
    const { report, issue } = selection();
    const isApproved = matchesApproval(report);
    byId('compose-scope-panel').hidden = !selected;
    byId('compose-range').hidden = scope.value !== 'range';
    byId('compose-calendar').hidden = scope.value !== 'days';
    byId('compose-consent-label').hidden = !selected;
    byId('compose-consent-text').textContent = word.checked
      ? 'Tôi hiểu file Word KHÔNG được mã hóa và UPC sẽ đọc được nội dung tôi đã chọn.'
      : 'Tôi hiểu ảnh PNG không được mã hóa và UPC sẽ đọc được biểu đồ tôi đã chọn.';
    consent.disabled = !report || busy;
    byId('compose-preview').disabled = !report || busy;
    byId('compose-download-preview').hidden = !word.checked;
    byId('compose-download-preview').disabled = !isApproved || busy;
    byId('compose-create').hidden = !selected;
    byId('compose-create').disabled = !isApproved || busy;
    mail.disabled = busy || (selected && (!isApproved || !prepared.length));
    share.hidden = !isApproved || !smartphoneCanShare();
    share.disabled = busy;
    byId('compose-selection').textContent = report
      ? 'Bạn sẽ chia sẻ dữ liệu từ ' + report.days.size + ' ngày, ' + report.entries.length + ' bài, từ ' +
        upcDate(report.start.day) + ' đến ' + upcDate(report.end.day) + '. Dung lượng ước tính ~' + sizeEstimate(report) + ' KB.'
        + (wantsNotes() ? ' Bản Word có nội dung chữ nhật ký.' : ' Tệp chỉ chứa biểu đồ hoặc số liệu.')
      : issue || 'Bạn chưa chọn dữ liệu nhật ký.';
    renderPreview(report);
  }

  function reset() {
    invalidate();
    form.reset();
    previewOpen = false;
    dayFilter.clear();
    excludedDays.clear();
    excludedEntries.clear();
    byId('compose-date').replaceChildren();
    byId('compose-days').replaceChildren();
    refresh();
  }

  function approvedReport() {
    const { report } = selection();
    if (matchesApproval(report)) return report;
    invalidate();
    refresh();
    status.textContent = 'Dữ liệu hoặc bản soạn đã thay đổi. Hãy xem lại và xác nhận trước khi tiếp tục.';
    return null;
  }

  function launch(url, filename) {
    const link = document.createElement('a');
    link.href = url;
    if (filename) link.download = filename;
    document.body.append(link);
    try { link.click(); } finally { link.remove(); }
  }

  function download(file) {
    if (!approvedReport() || !prepared.includes(file)) return;
    const url = URL.createObjectURL(file);
    urls.add(url);
    launch(url, file.name);
    setTimeout(() => {
      if (urls.delete(url)) URL.revokeObjectURL(url);
    }, 1500);
  }

  function showFiles() {
    byId('compose-files').replaceChildren(...prepared.map(file => {
      const li = element('li', '');
      const button = element('button', 'Tải về ' + file.name + ' (' + Math.ceil(file.size / 1024) + ' KB)');
      button.type = 'button';
      button.className = 'secondary';
      button.onclick = () => download(file);
      li.append(button);
      return li;
    }));
    byId('upc-compose-files').hidden = !prepared.length;
  }

  async function createFiles(downloadWord = false) {
    if (busy || !active()) return;
    const report = approvedReport();
    if (!report) return;
    const expected = revision;
    const options = approved.options;
    const result = [];
    busy = true;
    refresh();
    status.textContent = 'Đang tạo tệp…';
    try {
      const image = options.includeChart || options.png ? await api.chartPng(report) : null;
      if (expected !== revision || !active()) return;
      if (options.word) {
        const document = await api.createWord(report, { ...options, png: image });
        result.push(new File([document], 'UMH-nhat-ky_' + options.exportedDay + '.docx', {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        }));
      }
      if (options.png) result.push(new File([image], 'UMH-bieu-do_' + options.exportedDay + '.png', { type: 'image/png' }));
      if (expected !== revision || !active() || !approvedReport()) return;
      clearFiles();
      prepared = result;
      showFiles();
      status.textContent = 'Tệp đã sẵn sàng. Bạn có thể tải về và tự đính kèm.';
      if (downloadWord) download(prepared.find(file => file.name.endsWith('.docx')));
    } catch {
      if (expected === revision && active()) status.textContent = 'Chưa tạo được tệp. Bạn có thể thử lại hoặc bỏ đính kèm để tiếp tục.';
    } finally {
      busy = false;
      if (active()) refresh();
    }
  }

  function mailDraft() {
    const data = fields();
    const lead = [
      'Em chào anh/chị UPC,',
      'Em muốn đăng ký một buổi tham vấn cá nhân.',
      data.fullName && 'Họ tên: ' + data.fullName,
      data.studentCode && 'Mã sinh viên: ' + data.studentCode,
      data.contact && 'Liên hệ: ' + data.contact,
      data.availability && 'Thời gian thuận tiện: ' + data.availability,
      data.message && 'Điều muốn trao đổi:'
    ].filter(Boolean).join('\n');
    const prefix = recipient + '?subject=' + encodeURIComponent('Đăng ký tham vấn cá nhân tại UPC') + '&body=';
    const tail = '\nEm cảm ơn anh/chị.';
    const encode = text => encodeURIComponent(text.toWellFormed?.() ?? text);
    let encoded = prefix + encode(lead + (data.message ? '\n' + data.message : '') + tail);
    if (encoded.length < 1800) return { url: encoded, shortened: false };
    let body = lead;
    const ending = '\n…\n' + tail;
    if ((prefix + encode(body + ending)).length >= 1800) body = 'Em muốn đăng ký một buổi tham vấn cá nhân.';
    for (const character of Array.from('\n' + data.message)) {
      if ((prefix + encode(body + character + ending)).length >= 1800) break;
      body += character;
    }
    encoded = prefix + encode(body + ending);
    return { url: encoded, shortened: true };
  }

  form.addEventListener('input', event => {
    if (event.target.matches('#upc-name,#upc-student,#upc-contact,#upc-availability,#upc-message')) {
      invalidate();
      refresh();
    }
  });
  for (const control of [word, chart, png, totals, scope, byId('compose-from'), byId('compose-to')]) {
    control.addEventListener('change', () => {
      if (control === word && !word.checked) chart.checked = totals.checked = false;
      if (chart.checked || totals.checked) word.checked = true;
      if (control === totals && totals.checked) chart.checked = true;
      if (control === scope) {
        excludedDays.clear();
        excludedEntries.clear();
        if (scope.value === 'days') renderCalendar();
      }
      invalidate();
      refresh();
    });
  }
  byId('compose-preview').onclick = () => {
    previewOpen = true;
    refresh();
    preview.scrollIntoView?.({ block: 'start' });
  };
  consent.onchange = () => {
    const { report } = selection();
    clearFiles();
    approved = consent.checked && report && active() ? snapshot(report) : null;
    refresh();
  };
  byId('compose-create').onclick = () => createFiles();
  byId('compose-download-preview').onclick = () => createFiles(true);
  byId('compose-clear').onclick = reset;
  byId('compose-done').onclick = reset;
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || !active() || (wantsFiles() && (!approvedReport() || !prepared.length))) return;
    const draft = mailDraft();
    launch(draft.url);
    status.textContent = draft.shortened
      ? 'Bản email đã rút gọn. Bạn có thể chép phần còn thiếu từ bản soạn trước khi gửi.'
      : 'Hãy kiểm tra bản email trong ứng dụng. Nếu có tệp, hãy tải về và đính kèm trước khi gửi.';
  });
  share.onclick = async () => {
    if (busy || !smartphoneCanShare() || !approvedReport()) return;
    const expected = revision;
    busy = true;
    share.disabled = true;
    try {
      await navigator.share({ files: prepared, title: 'Tệp đính kèm UMH', text: 'Tệp bạn đã chọn trong UMH. Hãy kiểm tra người nhận trước khi gửi.' });
      if (expected === revision) reset();
    } catch (error) {
      if (expected === revision && error.name !== 'AbortError') status.textContent = 'Chưa mở được chia sẻ tệp. Bạn có thể tải tệp và tự đính kèm.';
    } finally {
      busy = false;
      if (active()) refresh();
    }
  };
  for (const name of ['umh-local-lock', 'umh-local-open', 'pagehide']) window.addEventListener(name, reset);
  window.addEventListener('storage', event => {
    if (active() && wantsFiles() && (!event.key || event.key.startsWith(prefix))) {
      if (scope.value === 'days') renderCalendar();
      invalidate();
      refresh();
      status.textContent = 'Nhật ký vừa thay đổi. Hãy xem lại lựa chọn.';
    }
  });
  window.addEventListener('hashchange', event => {
    if (event.oldURL.endsWith('#upc') && !event.newURL.endsWith('#upc')) reset();
  });
  window.UMHUpcCompose = Object.freeze({ reset });
  refresh();
})();
