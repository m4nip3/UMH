const pageWidth = 794;
const pageHeight = 1123;
const margin = 56;
const printableWidth = pageWidth - 2 * margin;
const contentBottom = pageHeight - margin;

function loadPdfEngine() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('./vendor/jspdf-4.2.1.umd.min.js', import.meta.url).href;
    script.onload = () => {
      if (window.jspdf?.jsPDF) resolve(window.jspdf.jsPDF);
      else reject(new Error('PDF engine did not initialize'));
      script.remove();
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('PDF engine failed to load'));
    };
    document.head.append(script);
  });
}

async function loadChart(svg) {
  const { width, height } = svg.viewBox.baseVal;
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.setAttribute('color', '#302b24');
  const source = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { image, height: printableWidth * height / width };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

function wrapParagraph(paragraph, context) {
  const lines = [];
  let line = '';
  for (const token of paragraph.match(/\S+|\s+/gu) ?? []) {
    if (context.measureText(line + token).width <= printableWidth) {
      line += token;
      continue;
    }
    if (line.trim()) lines.push(line.trimEnd());
    line = '';
    if (!token.trim()) continue;
    if (context.measureText(token).width <= printableWidth) {
      line = token;
      continue;
    }
    const characters = graphemes ? Array.from(graphemes.segment(token), item => item.segment) : Array.from(token);
    for (const character of characters) {
      if (context.measureText(line + character).width > printableWidth && line) {
        lines.push(line);
        line = '';
      }
      line += character;
    }
  }
  lines.push(line.trimEnd());
  return lines;
}

export async function makeUpcPdf({ articles, chart }) {
  const [Pdf, chartImage] = await Promise.all([loadPdfEngine(), chart ? loadChart(chart.svg) : null, document.fonts.ready]);
  const pdf = new Pdf({ orientation: 'portrait', format: 'a4', unit: 'mm', compress: true });
  const canvas = document.createElement('canvas');
  const resolution = 2;
  canvas.width = pageWidth * resolution;
  canvas.height = pageHeight * resolution;
  try {
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas unavailable');
    context.scale(resolution, resolution);
    context.textBaseline = 'top';
    const family = getComputedStyle(document.documentElement).getPropertyValue('--body-font');
    const titleFamily = getComputedStyle(document.documentElement).getPropertyValue('--heading-font');
    const headingFont = '600 19px ' + family;
    const textFont = '400 16px ' + family;
    const metadataTitle = articles[0][0];
    pdf.setProperties({ title: metadataTitle });
    let y = margin;

    function startPage() {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, pageWidth, pageHeight);
      y = margin;
    }

    function writePage() {
      pdf.addImage(canvas.toDataURL('image/jpeg', .92), 'JPEG', 0, 0,
        pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight(), String(pdf.getNumberOfPages()));
    }

    function fit(height) {
      if (y + height <= contentBottom || y === margin) return;
      writePage();
      pdf.addPage();
      startPage();
    }

    function linesFor(text, font) {
      context.font = font;
      return text.replace(/\r\n?/g, '\n').split('\n').flatMap(line => wrapParagraph(line, context));
    }

    function writeLines(lines, font, lineHeight, color) {
      for (const line of lines) {
        fit(lineHeight);
        context.font = font;
        context.fillStyle = color;
        context.fillText(line, margin, y);
        y += lineHeight;
      }
    }

    startPage();
    articles.forEach(([heading, ...paragraphs], index) => {
      const font = index === 0 ? '500 27px ' + titleFamily : headingFont;
      const lineHeight = index === 0 ? 37 : 27;
      const headingLines = linesFor(heading, font);
      fit(headingLines.length * lineHeight + (paragraphs.length ? 24 : 0));
      writeLines(headingLines, font, lineHeight, '#315449');
      for (const paragraph of paragraphs) {
        writeLines(linesFor(paragraph, textFont), textFont, 24, '#302b24');
        y += 3;
      }
      y += 15;
    });
    if (chartImage) {
      const title = linesFor(chart.title, headingFont);
      const average = linesFor(chart.average, textFont);
      const caption = linesFor(chart.caption, textFont);
      fit(title.length * 27 + (average.length + caption.length) * 24 + chartImage.height + 12);
      writeLines(title, headingFont, 27, '#315449');
      writeLines(average, textFont, 24, '#302b24');
      context.drawImage(chartImage.image, margin, y, printableWidth, chartImage.height);
      y += chartImage.height + 12;
      writeLines(caption, textFont, 24, '#5f5548');
    }
    writePage();
    return pdf.output('blob');
  } finally {
    canvas.width = canvas.height = 0;
  }
}
