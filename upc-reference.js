(() => {
  'use strict';

  const i18n = window.UMHI18n;
  const t = i18n.t;
  const byId = id => document.getElementById(id);
  const panel = byId('upc-reference');
  const rangeButtons = [...panel.querySelectorAll('[data-range]')];
  const dateInput = byId('upc-ref-date');
  const note = byId('upc-ref-note');
  const journal = byId('upc-ref-journal');
  const summary = byId('upc-ref-summary');
  const chartOnly = byId('upc-ref-chart-only');
  const withNotes = byId('upc-ref-with-notes');
  const includeChart = byId('upc-ref-include-chart');
  const plot = byId('upc-ref-plot');
  const payload = byId('upc-ref-payload');
  const status = byId('upc-ref-export-status');
  const formStatus = byId('upc-ref-form-status');
  const actions = ['upc-ref-html', 'upc-ref-copy', 'upc-ref-txt'].map(byId);
  const pdfButton = byId('upc-ref-pdf');
  const topics = ['Study', 'Stress', 'Future', 'Relationships'];
  const selectedTopics = new Set();
  const selectedEntries = new Map();
  let range = '7';
  let previewVersion = 0;
  let hasContents = false;
  let pdfBusy = false;

  function canSeeJournal() {
    const privacy = document.documentElement.dataset.screenPrivacy;
    return (!member || member.data.allowPreview) && privacy !== 'locked' && privacy !== 'blurred';
  }

  function visibleEntries() {
    if (!canSeeJournal()) {
      selectedEntries.clear();
      return [];
    }
    if (range === 'none') return [];
    const today = localDay();
    const earliest = plusDays(today, 1 - Number(range));
    return records().filter(item => item.day >= earliest && item.day <= today);
  }

  function choices() {
    return {
      topics: topics.filter(item => selectedTopics.has(item)).map(item => t('upcRef.topic' + item)),
      entries: visibleEntries().filter(item => selectedEntries.get(item.id) === item.raw)
    };
  }

  function option(labelText, detail, checked, update) {
    const label = element('label', '');
    label.className = 'ref-check';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = checked;
    const labelBody = element('span', '');
    labelBody.append(element('strong', labelText), element('small', detail));
    label.append(check, labelBody);
    check.onchange = () => {
      update(check.checked);
      renderPreview();
    };
    return label;
  }

  function renderTopics() {
    const heading = element('strong', t('upcRef.topics'));
    const list = element('div', '');
    list.className = 'ref-options';
    list.append(...topics.map(item => option(
      t('upcRef.topic' + item), t('upcRef.topic' + item + 'Help'), selectedTopics.has(item),
      checked => {
        if (checked) selectedTopics.add(item);
        else selectedTopics.delete(item);
      }
    )));
    byId('upc-ref-topics').replaceChildren(heading, list);
  }

  function entryTitle(entry) {
    return upcDate(entry.day) + ' · ' + clock.format(entry.time) + ' — ' + moods[entry.mood - 1] + ' (' + entry.mood + '/5)';
  }

  function renderEntries() {
    const list = byId('upc-ref-entries');
    list.replaceChildren();
    for (const button of rangeButtons) button.setAttribute('aria-pressed', String(button.dataset.range === range));
    if (range === 'none') return;
    const entries = visibleEntries();
    const bar = element('div', '');
    bar.className = 'ref-entry-head';
    bar.append(element('strong', t('upcRef.journalRange', { n: Number(range) })));
    list.append(bar);
    if (!entries.length) {
      const message = element('p', t(canSeeJournal() ? 'upcRef.empty' : 'upcRef.private'));
      message.className = 'ref-muted';
      list.append(message);
      return;
    }
    const options = element('div', '');
    options.className = 'ref-options';
    options.append(...entries.map(entry => option(
      entryTitle(entry), entry.note ? (entry.note.length > 120 ? entry.note.slice(0, 120) + '…' : entry.note) : t('upcRef.noNotes'),
      selectedEntries.get(entry.id) === entry.raw,
      checked => {
        if (checked) selectedEntries.set(entry.id, entry.raw);
        else selectedEntries.delete(entry.id);
      }
    )));
    const controls = element('div', '');
    controls.className = 'ref-tools';
    for (const [select, title] of [[true, t('upcRef.selectAll', { n: entries.length })], [false, t('upcRef.clearAll')]]) {
      const button = element('button', title);
      button.type = 'button';
      button.className = 'ref-link-button';
      button.onclick = () => {
        for (const entry of entries) {
          if (select) selectedEntries.set(entry.id, entry.raw);
          else selectedEntries.delete(entry.id);
        }
        for (const check of options.querySelectorAll('input')) check.checked = select;
        renderPreview();
      };
      controls.append(button);
    }
    bar.append(controls);
    list.append(options);
  }

  const formatScore = score => new Intl.NumberFormat(i18n.locale(), { maximumFractionDigits: 1 }).format(score);
  const chartAverage = report => t('upcRef.moodAverage', { score: formatScore(report.average) });

  function svgNode(kind, attrs, label) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', kind);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (label !== undefined) node.textContent = label;
    return node;
  }

  function chartSvg(report) {
    const svg = svgNode('svg', { viewBox: '0 0 680 215', role: 'img', 'aria-label': t('upcRef.chart'),
      'font-size': 13 });
    const x = index => report.points.length < 2 ? 374 : 104 + 544 * index / (report.points.length - 1);
    const y = score => 172 - 34 * (score - 1);
    for (let score = 1; score <= 5; score++) {
      svg.append(svgNode('line', { x1: 104, x2: 648, y1: y(score), y2: y(score), class: 'ref-chart-grid', stroke: '#d9cdb8' }),
        svgNode('text', { x: 0, y: y(score) + 4, fill: 'currentColor' }, score + ' · ' + moods[score - 1]));
    }
    svg.append(svgNode('polyline', { points: report.points.map((point, index) => x(index) + ',' + y(point.score)).join(' '),
      fill: 'none', class: 'ref-chart-trend', stroke: '#315449', 'stroke-width': 3 }));
    const last = report.points.length - 1;
    const tickStep = Math.max(1, Math.ceil(last / 4));
    report.points.forEach((point, index) => {
      const marker = svgNode('circle', { cx: x(index), cy: y(point.score), r: 5, class: 'ref-chart-point', fill: '#315449', stroke: '#fbf7ed', 'stroke-width': 1 });
      marker.append(svgNode('title', {}, point.label + ' · ' + formatScore(point.score) + '/5'));
      svg.append(marker);
      if (index === last || (index % tickStep === 0 && last - index >= tickStep)) {
        svg.append(svgNode('text', { x: x(index), y: 201, 'text-anchor': 'middle', fill: 'currentColor' }, point.label));
      }
    });
    return svg;
  }

  function card(heading, lines) {
    const article = element('article', '');
    article.append(element('strong', heading), ...lines.map(line => element('p', line)));
    return article;
  }

  function showChart() {
    return chartOnly.checked || includeChart.checked;
  }

  function reportFor(entries) {
    return showChart() && entries.length ? window.UMHJournalExport.buildReport(entries) : null;
  }

  function renderPreview() {
    previewVersion++;
    const { topics: chosenTopics, entries } = choices();
    const report = reportFor(entries);
    const message = note.value.trim();
    const includesText = withNotes.checked && entries.some(entry => entry.note.trim());
    hasContents = entries.length > 0 || chosenTopics.length > 0 || !!message;
    pdfButton.disabled = pdfBusy || !hasContents;
    byId('upc-ref-required').hidden = hasContents;
    for (const button of actions) button.disabled = !hasContents;
    summary.hidden = !hasContents;
    const details = [
      t('upcRef.summaryTopics', { n: chosenTopics.length }),
      t('upcRef.summaryDays', { n: new Set(entries.map(entry => entry.day)).size }),
      t(report ? 'upcRef.summaryChart' : 'upcRef.summaryNoChart'),
      t(includesText ? 'upcRef.summaryText' : 'upcRef.summaryNoText'),
    ];
    if (message) details.push(t('upcRef.summaryMessage'));
    byId('upc-ref-export-summary').textContent = details.join(' · ');
    byId('upc-ref-chart').hidden = !report;
    byId('upc-ref-chart-option').hidden = chartOnly.checked;
    byId('upc-ref-share-help').hidden = !chartOnly.checked;
    const badge = byId('upc-ref-average');
    badge.textContent = report ? chartAverage(report) : '';
    byId('upc-ref-chart-help').textContent = report?.method ?? '';
    plot.replaceChildren(...(report ? [chartSvg(report)] : []));

    const date = dateInput.value ? upcDate(dateInput.value) : t('upcRef.flexible');
    const parts = [card(t('upcRef.sheet'), [t('upcRef.payloadDate', { date })])];
    if (chosenTopics.length) parts.push(card(t('upcRef.topics'), chosenTopics));
    if (withNotes.checked && entries.length) {
      parts.push(...entries.map(entry => card(entryTitle(entry), [entry.note || t('upcRef.noNotes')])));
    }
    if (message) parts.push(card(t('upcRef.note'), [message]));
    payload.replaceChildren(...parts);
    i18n.write(status, '');
    return hasContents;
  }

  function plainText() {
    const { entries } = choices();
    const report = reportFor(entries);
    const lines = [];
    for (const article of payload.children) {
      lines.push([...article.children].map(line => line.textContent).join('\n'));
    }
    if (report) lines.push([t('upcRef.chart'), chartAverage(report), report.method,
      ...report.points.map(point => point.label + ': ' + formatScore(point.score) + '/5')].join('\n'));
    return lines.join('\n\n') + '\n';
  }

  function standaloneHtml() {
    const doc = document.implementation.createHTMLDocument(t('upcRef.sheet'));
    doc.documentElement.lang = document.documentElement.lang;
    const meta = doc.createElement('meta');
    meta.setAttribute('charset', 'UTF-8');
    doc.head.prepend(meta);
    const viewport = doc.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1';
    doc.head.append(viewport);
    const style = doc.createElement('style');
    style.textContent = 'body{margin:2rem auto;padding:0 1rem;max-width:720px;color:#302b24;background:#fbf7ed;font:16px/1.55 Georgia,serif} article{margin-bottom:1rem;border-left:3px solid #315449;background:#f4f0e6;padding:1rem} p{white-space:pre-wrap;overflow-wrap:anywhere} svg{display:block;width:100%;height:auto;margin:1rem 0}';
    doc.head.append(style);
    doc.body.append(...[...payload.children].map(node => doc.importNode(node, true)));
    if (plot.firstElementChild) {
      doc.body.append(element('h2', t('upcRef.chart')), element('p', byId('upc-ref-average').textContent),
        doc.importNode(plot.firstElementChild, true), element('p', byId('upc-ref-chart-help').textContent));
    }
    return '<!doctype html>\n' + doc.documentElement.outerHTML;
  }

  function download(content, type, extension) {
    const file = content instanceof Blob ? content : new Blob([content], { type });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'UMH-UPC-' + localDay() + '.' + extension;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    i18n.write(status, 'upcRef.downloaded');
  }

  function render() {
    renderTopics();
    renderEntries();
    renderPreview();
  }

  function reset() {
    selectedTopics.clear();
    selectedEntries.clear();
    range = '7';
    journal.open = false;
    dateInput.value = '';
    note.value = '';
    chartOnly.checked = true;
    includeChart.checked = true;
    i18n.write(formStatus, '');
    render();
  }

  function goTo(id) {
    const target = byId(id);
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  }

  byId('upc-ref-prepare').onclick = () => goTo('upc-ref-choose');
  byId('upc-ref-preview-jump').onclick = () => goTo('upc-ref-review-title');
  byId('upc-ref-edit').onclick = () => {
    journal.open = true;
    goTo('upc-ref-journal-summary');
  };

  for (const button of rangeButtons) button.onclick = () => {
    range = button.dataset.range;
    renderEntries();
    renderPreview();
  };
  dateInput.onchange = renderPreview;
  note.oninput = renderPreview;
  chartOnly.onchange = withNotes.onchange = includeChart.onchange = renderPreview;
  actions[0].onclick = () => {
    if (renderPreview()) download(standaloneHtml(), 'text/html;charset=utf-8', 'html');
  };
  actions[1].onclick = async () => {
    if (!renderPreview()) return;
    try {
      await navigator.clipboard.writeText(plainText());
      if (location.hash === '#upc') i18n.write(status, 'upcRef.copied');
    } catch {
      if (location.hash === '#upc') i18n.write(status, 'upcRef.copyError');
    }
  };
  actions[2].onclick = () => {
    if (renderPreview()) download(plainText(), 'text/plain;charset=utf-8', 'txt');
  };

  pdfButton.onclick = async () => {
    if (pdfBusy || !renderPreview()) return;
    const version = previewVersion;
    const articles = [...payload.children].map(article => [...article.children].map(line => line.textContent));
    const svg = plot.firstElementChild;
    const chart = svg ? {
      svg: svg.cloneNode(true),
      title: t('upcRef.chart'),
      average: byId('upc-ref-average').textContent,
      caption: byId('upc-ref-chart-help').textContent,
    } : null;
    pdfBusy = true;
    pdfButton.disabled = true;
    i18n.write(status, 'upcRef.pdfBusy');
    try {
      const { makeUpcPdf } = await import('./upc-pdf.js');
      const file = await makeUpcPdf({ articles, chart });
      if (location.hash !== '#upc') return;
      if (version === previewVersion) download(file, 'application/pdf', 'pdf');
      else i18n.write(status, 'upcRef.pdfChanged');
    } catch {
      if (location.hash === '#upc' && version === previewVersion) i18n.write(status, 'upcRef.pdfFailed');
    } finally {
      pdfBusy = false;
      pdfButton.disabled = !hasContents;
    }
  };

  byId('upc-ref-copy-form').onclick = async () => {
    try {
      await navigator.clipboard.writeText(byId('upc-ref-form').href);
      if (location.hash === '#upc') i18n.write(formStatus, 'upc.linkCopied');
    } catch {
      if (location.hash === '#upc') i18n.write(formStatus, 'upcRef.formCopyError');
    }
  };

  window.addEventListener('hashchange', event => {
    if (event.oldURL.endsWith('#upc') || location.hash === '#upc') reset();
  });
  for (const name of ['umh-local-open', 'umh-local-lock', 'pagehide']) window.addEventListener(name, reset);
  for (const name of ['umh-language-change', 'umh-local-entry', 'storage']) {
    window.addEventListener(name, () => { if (location.hash === '#upc') render(); });
  }
  new MutationObserver(() => {
    if (location.hash === '#upc') {
      renderEntries();
      renderPreview();
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-screen-privacy'] });
  if (location.hash === '#upc') render();
})();
