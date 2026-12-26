// Turns AI answers into files (Word, Excel, text, Markdown, CSV) and clipboard content.
// The Word and Excel libraries are loaded only when needed, so the app stays fast.
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { label } from './api.js';

const parse = (md) => fromMarkdown(md || '', { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
const inlineText = (node) => (node.value ?? (node.children || []).map(inlineText).join(''));

// ---------- shared helpers ----------
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'testpilot';
export const titleOf = (md, fallback) => md.match(/^#{1,2}\s+(.+)$/m)?.[1].replace(/[*_`]/g, '').trim() || fallback;
const today = () => new Date().toISOString().slice(0, 10);

/** The document itself, without any chatty sentence the AI put before the first heading. */
export const documentPart = (md) => { const i = md.search(/^#{1,3}\s/m); return i > 0 ? md.slice(i) : md; };

export function download(blob, fileName) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: fileName }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Copies rich HTML (keeps tables in Word/Excel/Docs) plus plain text for editors that need text. */
export async function copyToClipboard({ text, html }) {
  if (html && window.ClipboardItem && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]);
      return;
    } catch { /* fall back to plain text */ }
  }
  await navigator.clipboard.writeText(text);
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- test cases ----------
export const CASE_COLUMNS = ['ID', 'Title', 'Module', 'Type', 'Priority', 'Preconditions', 'Steps', 'Test data', 'Expected result'];
export const caseIds = (meta) => Object.fromEntries((meta.savedIndexes || []).map((index, n) => [index, meta.savedCodes[n]]));
const numbered = (steps) => steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
const caseRow = (c, id) => [id, c.title, c.module, label(c.type), c.priority, c.preconditions, numbered(c.steps), c.testData, c.expectedResult];

export function casesToText(cases, ids, heading) {
  const blocks = cases.map((c, i) => [
    `${i + 1}. ${ids[i] ? `[${ids[i]}] ` : ''}${c.title}`,
    `   Module: ${c.module || '-'} | Type: ${label(c.type)} | Priority: ${c.priority}`,
    c.preconditions && `   Preconditions: ${c.preconditions}`,
    '   Steps:', ...c.steps.map((s, n) => `     ${n + 1}. ${s}`),
    c.testData && `   Test data: ${c.testData}`,
    `   Expected result: ${c.expectedResult}`,
  ].filter(Boolean).join('\n'));
  return `${heading}\n${'='.repeat(heading.length)}\n\n${blocks.join('\n\n')}\n`;
}

export function casesToHtml(cases, ids) {
  const cell = (v, tag = 'td') => `<${tag} style="border:1px solid #999;padding:4px;vertical-align:top">${esc(v).replace(/\n/g, '<br>')}</${tag}>`;
  return `<table style="border-collapse:collapse">`
    + `<tr>${CASE_COLUMNS.map((h) => cell(h, 'th')).join('')}</tr>`
    + cases.map((c, i) => `<tr>${caseRow(c, ids[i] || `#${i + 1}`).map((v) => cell(v)).join('')}</tr>`).join('')
    + '</table>';
}

/** CSV in the exact format TestPilot's own "Import CSV" accepts. */
export function casesToCsv(cases) {
  const cols = ['title', 'module', 'description', 'preconditions', 'steps', 'testData', 'expectedResult', 'priority', 'type', 'requirementRef'];
  const quote = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = cases.map((c) => cols.map((k) => quote(k === 'steps' ? c.steps.join('\n') : c[k] ?? '')).join(','));
  return `\uFEFF${cols.join(',')}\n${rows.join('\n')}\n`;
}

export async function casesToXlsx(cases, ids, info) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const head = { fontWeight: 'bold', backgroundColor: '#E0E7FF', alignVertical: 'center' };
  const data = [CASE_COLUMNS.map((value) => ({ value, ...head })),
    ...cases.map((c, i) => caseRow(c, ids[i] || `#${i + 1}`).map((value) => ({ value: value || null, wrap: true, alignVertical: 'top' })))];
  const summary = [
    [{ value: info.title, fontWeight: 'bold', fontSize: 14 }],
    ['Project', info.project], ['Generated', `${today()} by TestPilot AI`], ['Test cases', cases.length],
    ...(info.summary ? [['Summary', info.summary]] : []),
    ...info.assumptions.map((a, i) => [i ? '' : 'Assumptions', a]),
  ];
  return writeExcelFile([
    { sheet: 'Test Cases', data, stickyRowsCount: 1, orientation: 'landscape',
      columns: [{ width: 14 }, { width: 40 }, { width: 16 }, { width: 12 }, { width: 9 }, { width: 30 }, { width: 50 }, { width: 28 }, { width: 40 }] },
    { sheet: 'Summary', data: summary, columns: [{ width: 14 }, { width: 90 }] },
  ]).toBlob();
}

// ---------- Markdown documents ----------
export function markdownToText(md) {
  const out = [];
  const walk = (node, indent = '') => {
    switch (node.type) {
      case 'root': node.children.forEach((c) => walk(c, indent)); break;
      case 'heading': {
        const t = inlineText(node);
        out.push(node.depth === 1 ? `${t.toUpperCase()}\n${'='.repeat(t.length)}` : node.depth === 2 ? `${t}\n${'-'.repeat(t.length)}` : t, '');
        break;
      }
      case 'paragraph': out.push(indent + inlineText(node).replace(/\n/g, `\n${indent}`), ''); break;
      case 'list':
        node.children.forEach((item, i) => {
          const marker = node.ordered ? `${(node.start || 1) + i}. ` : '- ';
          item.children.forEach((child, n) => {
            if (child.type === 'paragraph') out.push(`${indent}${n ? ' '.repeat(marker.length) : marker}${inlineText(child)}`);
            else walk(child, indent + ' '.repeat(marker.length));
          });
        });
        out.push('');
        break;
      case 'table': {
        const rows = node.children.map((r) => r.children.map((c) => inlineText(c)));
        const widths = rows[0].map((_, i) => Math.min(40, Math.max(...rows.map((r) => (r[i] || '').length))));
        const line = (r) => r.map((v, i) => (v || '').padEnd(widths[i])).join(' | ').trimEnd();
        out.push(line(rows[0]), widths.map((w) => '-'.repeat(w)).join('-+-'), ...rows.slice(1).map(line), '');
        break;
      }
      case 'code': out.push(...node.value.split('\n').map((l) => `    ${l}`), ''); break;
      case 'blockquote': node.children.forEach((c) => out.push(`> ${inlineText(c)}`)); out.push(''); break;
      case 'thematicBreak': out.push('-'.repeat(40), ''); break;
      default: if (node.children) node.children.forEach((c) => walk(c, indent));
    }
  };
  walk(parse(md));
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/** Every table in a document becomes its own Excel sheet, named after the heading above it. */
export async function markdownTablesToXlsx(md) {
  const tree = parse(md);
  const sheets = [];
  let heading = '';
  for (const node of tree.children) {
    if (node.type === 'heading') heading = inlineText(node);
    if (node.type !== 'table') continue;
    const used = new Set(sheets.map((s) => s.sheet));
    let name = (heading || `Table ${sheets.length + 1}`).replace(/[[\]:*?/\\]/g, ' ').slice(0, 28).trim() || 'Table';
    while (used.has(name)) name = `${name.slice(0, 26)} ${sheets.length + 1}`;
    const rows = node.children.map((r, i) => r.children.map((c) => ({ value: inlineText(c) || null, wrap: true, alignVertical: 'top', ...(i === 0 && { fontWeight: 'bold', backgroundColor: '#E0E7FF' }) })));
    sheets.push({ sheet: name, data: rows, stickyRowsCount: 1, columns: rows[0].map(() => ({ width: 32 })) });
  }
  if (!sheets.length) return null;
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  return writeExcelFile(sheets).toBlob();
}

/** Builds a .docx from Markdown (headings, lists, tables, code, links) and optional test cases. */
export async function toDocx({ markdown, title, project, cases, ids }) {
  const d = await import('docx');
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ExternalHyperlink,
    LevelFormat, AlignmentType, BorderStyle, PageOrientation, ShadingType } = d;
  let listInstance = 0;

  const runs = (node, style = {}) => {
    switch (node.type) {
      case 'text': return node.value.split('\n').map((t, i) => new TextRun({ text: t, ...style, ...(i && { break: 1 }) }));
      case 'strong': return node.children.flatMap((c) => runs(c, { ...style, bold: true }));
      case 'emphasis': return node.children.flatMap((c) => runs(c, { ...style, italics: true }));
      case 'delete': return node.children.flatMap((c) => runs(c, { ...style, strike: true }));
      case 'inlineCode': return [new TextRun({ text: node.value, font: 'Consolas', ...style })];
      case 'break': return [new TextRun({ break: 1 })];
      case 'link': return [new ExternalHyperlink({ link: node.url, children: [new TextRun({ text: inlineText(node), style: 'Hyperlink' })] })];
      default: return (node.children || []).flatMap((c) => runs(c, style));
    }
  };
  const cell = (children, header) => new TableCell({
    children,
    ...(header && { shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'E0E7FF' } }),
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
  });
  const table = (rows, columnWidths) => new Table({
    rows,
    ...(columnWidths ? { columnWidths, width: { size: columnWidths.reduce((a, b) => a + b, 0), type: WidthType.DXA } } : { width: { size: 100, type: WidthType.PERCENTAGE } }),
  });

  const blocks = (node, level = 0) => {
    switch (node.type) {
      case 'root': return node.children.flatMap((c) => blocks(c));
      case 'heading': return [new Paragraph({ heading: HeadingLevel[`HEADING_${Math.min(node.depth, 6)}`], children: runs(node) })];
      case 'paragraph': return [new Paragraph({ children: runs(node), spacing: { after: 120 } })];
      case 'list': {
        const instance = ++listInstance;
        return node.children.flatMap((item) => item.children.flatMap((child, n) => (child.type === 'paragraph'
          ? [new Paragraph({
            children: runs(child),
            ...(n === 0 ? (node.ordered ? { numbering: { reference: 'numbers', level, instance } } : { bullet: { level } }) : { indent: { left: 720 * (level + 1) } }),
          })]
          : blocks(child, level + 1))));
      }
      case 'table': return [table(node.children.map((r, i) => new TableRow({
        tableHeader: i === 0,
        children: r.children.map((c) => cell([new Paragraph({ children: runs(c, i === 0 ? { bold: true } : {}) })], i === 0)),
      }))), new Paragraph('')];
      case 'code': return node.value.split('\n').map((l) => new Paragraph({
        children: [new TextRun({ text: l || ' ', font: 'Consolas', size: 18 })],
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
      }));
      case 'blockquote': return node.children.map((c) => new Paragraph({ children: runs(c, { italics: true }), indent: { left: 480 } }));
      case 'thematicBreak': return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } } })];
      default: return [];
    }
  };

  const tree = parse(markdown);
  const byline = new Paragraph({ children: [new TextRun({ text: `${project} · generated by TestPilot AI on ${today()}`, color: '666666', size: 18 })], spacing: { after: 200 } });
  const children = [];
  // Title first, then the byline: use the document's own first heading as the title when it starts with one.
  if (tree.children[0]?.type === 'heading' && tree.children[0].depth === 1) {
    children.push(new Paragraph({ heading: HeadingLevel.TITLE, children: runs(tree.children.shift()) }), byline);
  } else {
    children.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title)] }), byline);
  }
  children.push(...blocks(tree));
  if (cases?.length) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Test cases')] }));
    children.push(table([
      new TableRow({ tableHeader: true, children: CASE_COLUMNS.map((h) => cell([new Paragraph({ children: [new TextRun({ text: h, bold: true })] })], true)) }),
      ...cases.map((c, i) => new TableRow({
        children: caseRow(c, ids[i] || `#${i + 1}`).map((v) => cell(String(v || '').split('\n').map((line) => new Paragraph({ children: [new TextRun({ text: line, size: 18 })] })))),
      })),
    ], [1250, 2250, 1100, 1000, 1000, 1550, 2650, 1250, 2000])); // twips; fits a landscape page
  }

  const doc = new Document({
    creator: 'TestPilot AI',
    title,
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    numbering: { config: [{ reference: 'numbers', levels: [0, 1, 2, 3].map((level) => ({
      level, format: LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: AlignmentType.START,
      style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
    })) }] },
    sections: [{
      properties: cases?.length ? { page: { size: { orientation: PageOrientation.LANDSCAPE } } } : {},
      children,
    }],
  });
  return Packer.toBlob(doc);
}

/** Generic: several tables → one .xlsx, one sheet each. sheets: [{ name, columns: [header...], rows: [[...]] }] */
export async function tablesToXlsx(sheets) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const head = { fontWeight: 'bold', backgroundColor: '#E0E7FF' };
  return writeExcelFile(sheets.map((s) => ({
    sheet: s.name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31),
    data: [s.columns.map((value) => ({ value, ...head })), ...s.rows.map((r) => r.map((value) => ({ value: value ?? null, wrap: true })))],
    stickyRowsCount: 1,
    columns: s.columns.map((c, i) => ({ width: Math.min(60, Math.max(10, c.length + 2, ...s.rows.map((r) => String(r[i] ?? '').length / 1.5))) })),
  }))).toBlob();
}

/** Any list of flat objects → CSV (Excel-friendly, formula-safe). */
export function rowsToCsv(rows) {
  if (!rows.length) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const quote = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return `\uFEFF${cols.map(quote).join(',')}\n${rows.map((r) => cols.map((c) => quote(r[c])).join(',')).join('\n')}\n`;
}
export const rowsToSheet = (name, rows) => {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return { name, columns: cols, rows: rows.map((r) => cols.map((c) => (typeof r[c] === 'boolean' ? String(r[c]) : r[c]))) };
};
