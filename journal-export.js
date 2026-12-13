(() => {
  'use strict';
  const DAY = 86400000;
  const WIDTH = 840;
  const HEIGHT = 320;
  const LEVELS = ['Rất buồn', 'Hơi buồn', 'Bình thường', 'Khá vui', 'Rất vui'];
  const TITLE = 'Nhật ký tâm trạng, chia sẻ tự nguyện với UPC';
  const shortDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'UTC' });
  const fullDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeZone: 'UTC' });
  const time = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
  const dayLabel = day => shortDate.format(Date.parse(day));
  const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0));

  function buildReport(records, { from = '', to = '' } = {}) {
    const entries = records.filter(entry => (!from || entry.day >= from) && (!to || entry.day <= to))
      .sort((a, b) => a.day.localeCompare(b.day) || a.time - b.time);
    if (!entries.length) return null;
    const days = new Map();
    for (const entry of entries) {
      if (!days.has(entry.day)) days.set(entry.day, []);
      days.get(entry.day).push(entry);
    }
    const daily = Array.from(days, ([day, items]) => ({ day, score: items.at(-1).mood, stamp: Date.parse(day) }));
    const start = daily[0];
    const end = daily.at(-1);
    const anniversary = new Date(start.stamp);
    anniversary.setUTCFullYear(anniversary.getUTCFullYear() + 1);
    const group = end.stamp > +anniversary ? 'month' : daily.length > 60 ? 'week' : 'day';
    const method = group === 'day' ? 'Mỗi điểm là mức cảm xúc của bài cuối cùng trong ngày.'
      : 'Mỗi điểm là trung bình theo ' + (group === 'week' ? 'tuần' : 'tháng') + ' của mức cảm xúc cuối ngày. Chỉ tính ngày có ghi.';
    const counts = [0, 0, 0, 0, 0];
    const buckets = new Map();
    let total = 0;
    for (const day of daily) {
      counts[day.score - 1]++;
      total += day.score;
      const weekday = new Date(day.stamp).getUTCDay();
      const key = group === 'month' ? day.day.slice(0, 7)
        : group === 'week' ? day.stamp - (weekday + 6) % 7 * DAY : day.day;
      if (!buckets.has(key)) buckets.set(key, { first: day, last: day, total: 0, count: 0 });
      const bucket = buckets.get(key);
      bucket.last = day;
      bucket.total += day.score;
      bucket.count++;
    }
    const points = Array.from(buckets.values(), ({ first, last, total, count }) => ({
      label: first.day === last.day ? dayLabel(first.day) : dayLabel(first.day) + ' – ' + dayLabel(last.day),
      first: first.stamp, last: last.stamp, stamp: (first.stamp + last.stamp) / 2, score: total / count, count
    }));
    const lowest = counts.findIndex(Boolean) + 1;
    const highest = counts.findLastIndex(Boolean) + 1;
    return {
      entries, days, start, end, points, counts, method, group, lowest, highest,
      average: total / days.size,
      lowDay: daily.find(day => day.score === lowest).day,
      highDay: daily.find(day => day.score === highest).day
    };
  }

  function chartSvg(report) {
    const range = report.end.stamp - report.start.stamp;
    const x = stamp => range ? 70 + 700 * (stamp - report.start.stamp) / range : 420;
    const y = score => 34 + (5 - score) * 57;
    const marks = [];
    for (let mood = 1; mood <= 5; mood++) {
      marks.push('<path d="M70 '+y(mood)+'H770" stroke="#d6c8ae"/><text x="56" y="'+(y(mood)+5)+'" text-anchor="end">'+mood+'</text>');
    }
    const tickCount = Math.min(5, Math.round(range / DAY) + 1);
    for (let i = 0; i < tickCount; i++) {
      const stamp = report.start.stamp + (tickCount === 1 ? 0 : Math.round(range / DAY * i / (tickCount - 1)) * DAY);
      marks.push('<text x="'+x(stamp)+'" y="290" text-anchor="middle">'+shortDate.format(stamp)+'</text>');
    }
    let previous;
    for (const point of report.points) {
      if (previous && point.first - previous.last <= 7 * DAY) {
        marks.push('<path d="M'+x(previous.stamp)+' '+y(previous.score)+'L'+x(point.stamp)+' '+y(point.score)+'" stroke="#736745" stroke-width="2"/>');
      }
      marks.push('<circle cx="'+x(point.stamp)+'" cy="'+y(point.score)+'" r="4.5" fill="#315449" stroke="#fff9eb"><title>'+
        point.label+', '+number.format(point.score)+'/5</title></circle>');
      previous = point;
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="'+WIDTH+'" height="'+HEIGHT+'" viewBox="0 0 '+WIDTH+' '+HEIGHT+
      '" role="img" aria-labelledby="umh-export-title umh-export-desc" font-family="Georgia, Times New Roman, serif" font-size="16" fill="#302b24">'+
      '<title id="umh-export-title">Biểu đồ tâm trạng</title><desc id="umh-export-desc">'+report.method+' Thang 1 đến 5.</desc>'+
      '<rect width="'+WIDTH+'" height="'+HEIGHT+'" fill="#fbf5e7"/>'+marks.join('')+'</svg>';
  }

  async function chartPng(report) {
    const url = URL.createObjectURL(new Blob([chartSvg(report)], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = WIDTH * 2;
      canvas.height = HEIGHT * 2;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve, reject) => canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('PNG unavailable')), 'image/png'));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function reportText(report, { fullName = '', studentCode = '', exportedDay = localDay() } = {}) {
    return {
      title: TITLE,
      metadata: [
        fullName.trim() && 'Họ tên ' + fullName.trim(),
        studentCode.trim() && 'Mã sinh viên ' + studentCode.trim(),
        'Khoảng ngày ' + dayLabel(report.start.day) + ' – ' + dayLabel(report.end.day),
        'Ngày xuất ' + dayLabel(exportedDay)
      ].filter(Boolean),
      summary: [
        report.days.size + ' ngày có ghi, ' + report.entries.length + ' bài. Trung bình các mức cuối ngày là ' + number.format(report.average) + '/5.',
        'Mức thấp nhất ' + report.lowest + '/5, ghi nhận lần đầu ngày ' + dayLabel(report.lowDay) + '.',
        'Mức cao nhất ' + report.highest + '/5, ghi nhận lần đầu ngày ' + dayLabel(report.highDay) + '.'
      ],
      counts: report.counts.map((count, index) => [(index + 1) + ' ' + LEVELS[index], count]),
      points: report.points.map(point => [point.label, number.format(point.score), point.count]),
      scale: 'Thang cảm xúc gồm ' + LEVELS.map((label, i) => (i + 1) + ' ' + label.toLowerCase()).join(', ') + '.'
    };
  }

  const entryDate = day => fullDate.format(Date.parse(day));
  function entryTitle(item) {
    const topic = typeof item.topic === 'string' && item.topic.trim() ? ', chủ đề ' + item.topic.trim() : '';
    return time.format(item.time) + ', ' + LEVELS[item.mood - 1] + topic;
  }

  async function createWord(report, { png, includeChart = true, includeNotes = false, fullName = '', studentCode = '', exportedDay } = {}) {
    if (!report || !window.docx) throw new Error('Word export unavailable');
    const { Document, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, Footer,
      PageNumber, HeadingLevel, WidthType, Packer } = window.docx;
    const heading = (text, level = HeadingLevel.HEADING_1) => new Paragraph({ text, heading: level });
    const line = text => new Paragraph({ text });
    const row = (values, tableHeader = false) => new TableRow({
      tableHeader, cantSplit: true, children: values.map(value => new TableCell({
        children: [new Paragraph({ children: [new TextRun({ text: String(value), bold: tableHeader })] })]
      }))
    });
    const table = (widths, rows) => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: widths, rows });
    const text = reportText(report, { fullName, studentCode, exportedDay });
    const children = [
      heading(text.title, HeadingLevel.TITLE),
      ...text.metadata.map(line),
      heading('Tổng quan'),
      ...text.summary.map(line),
      table([5000, 4060], [
        row(['Mức cảm xúc', 'Số ngày'], true),
        ...text.counts.map(values => row(values))
      ])
    ];
    if (includeChart) {
      const image = png || await chartPng(report);
      children.push(
        heading('Biểu đồ tâm trạng'),
        line(report.method),
        line(text.scale),
        new Paragraph({ children: [new ImageRun({
          type: 'png', data: new Uint8Array(await image.arrayBuffer()),
          transformation: { width: 590, height: Math.round(590 * HEIGHT / WIDTH) },
          altText: { name: 'Biểu đồ UMH', title: 'Biểu đồ tâm trạng', description: report.method }
        })] }),
        table([5050, 1650, 2360], [row(['Ngày hoặc khoảng ngày', 'Mức / 5', 'Số ngày có ghi'], true), ...text.points.map(values => row(values))])
      );
    }

    if (includeNotes) {
      children.push(new Paragraph({ text: 'Nhật ký chi tiết', heading: HeadingLevel.HEADING_1, pageBreakBefore: true }));
      let processed = 0;
      for (const [day, items] of report.days) {
        children.push(heading(entryDate(day), HeadingLevel.HEADING_2));
        for (const item of items) {
          children.push(new Paragraph({ keepNext: true, children: [
            new TextRun({ text: entryTitle(item), bold: true })
          ] }));
          for (const paragraph of (item.note || 'Chỉ ghi cảm xúc.').split(/\r?\n/)) children.push(line(paragraph));
          if (++processed % 40 === 0) await yieldToBrowser();
        }
      }
    }

    const run = size => ({ font: 'Times New Roman', size, color: '24211D' });
    const headingStyle = size => ({ run: { ...run(size), bold: true }, paragraph: { keepNext: true, spacing: { before: 220, after: 110 } } });
    const doc = new Document({
      creator: 'UMH',
      title: TITLE,
      styles: { default: {
        document: { run: run(24), paragraph: { spacing: { after: 105, line: 264 } } },
        title: headingStyle(36), heading1: headingStyle(30), heading2: headingStyle(26)
      } },
      sections: [{
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1417, right: 1417, bottom: 1417, left: 1417 } } },
        footers: { default: new Footer({ children: [
          new Paragraph({ children: [new TextRun({ ...run(18), text: 'Tài liệu do người dùng tự nguyện chia sẻ, tạo bởi UMH. Đây không phải chẩn đoán.' })] }),
          new Paragraph({ children: [new TextRun({ ...run(18), children: ['Trang ', PageNumber.CURRENT] })] })
        ] }) },
        children
      }]
    });
    await yieldToBrowser();
    return Packer.toBlob(doc);
  }

  const i18n = window.UMHI18n;
  const byId = id => document.getElementById(id);
  const word = byId('export-word');
  const png = byId('export-png');
  const status = byId('export-status');
  const chart = byId('export-chart');
  const notes = byId('export-notes');
  const libraryAvailable = !!window.docx?.Packer;
  let busy = false;
  let revision = 0;
  const inHistory = () => location.hash === '#lich-su';

  function refresh() {
    if (!inHistory()) {
      revision++;
      chart.hidden = true;
      byId('export-plot').replaceChildren();
      i18n.write(status, '');
      notes.checked = false;
      return;
    }
    const report = buildReport(records());
    word.hidden = byId('export-notes-label').hidden = byId('export-word-note').hidden = !libraryAvailable;
    word.disabled = png.disabled = busy || !report;
    chart.hidden = !report;
    byId('export-plot').innerHTML = report ? chartSvg(report) : '';
    byId('export-method').textContent = report?.method || '';
    if (!busy) {
      const key = !report && !libraryAvailable ? 'export.bothUnavailable'
        : !report ? 'export.empty' : !libraryAvailable ? 'export.wordUnavailable' : '';
      i18n.write(status, key);
    }
  }

  async function download(format) {
    if (busy || !inHistory()) return;
    const report = buildReport(records());
    if (!report) return refresh();
    const initialRevision = revision;
    const includeNotes = notes.checked;
    busy = true;
    word.disabled = png.disabled = true;
    i18n.write(status, 'export.creating');
    await yieldToBrowser();
    try {
      const exportedDay = localDay();
      const blob = format === 'docx' ? await createWord(report, { includeNotes, exportedDay }) : await chartPng(report);
      if (!inHistory() || revision !== initialRevision) return;
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      try {
        link.href = url;
        link.download = 'UMH-' + (format === 'docx' ? 'nhat-ky' : 'bieu-do') + '_' + exportedDay + '.' + format;
        document.body.append(link);
        link.click();
        i18n.write(status, 'export.downloadReady');
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      if (revision === initialRevision && inHistory()) i18n.write(status, 'export.failed');
    } finally {
      busy = false;
      if (inHistory()) word.disabled = png.disabled = !records().length;
    }
  }

  word.onclick = () => download('docx');
  png.onclick = () => download('png');
  window.addEventListener('hashchange', () => { if (!inHistory()) refresh(); });
  window.addEventListener('umh-local-lock', () => { revision++; });
  window.addEventListener('umh-local-open', () => { revision++; });
  window.UMHJournalExport = Object.freeze({ buildReport, chartSvg, chartPng, createWord, reportText, entryDate, entryTitle, refresh });
  refresh();
})();
