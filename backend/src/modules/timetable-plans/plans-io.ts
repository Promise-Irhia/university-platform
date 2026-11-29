import * as ExcelJS from 'exceljs';
import * as mammoth from 'mammoth';
import PDFDocument from 'pdfkit';

// ───────────── reading uploaded files ─────────────
/** First worksheet of an .xlsx file as a grid of cell values. */
export async function gridFromXlsx(buf: Buffer): Promise<unknown[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const grid: unknown[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const vals: unknown[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      let v: any = cell.value;
      if (v && typeof v === 'object' && !(v instanceof Date)) v = v.text ?? v.result ?? (Array.isArray(v.richText) ? v.richText.map((r: any) => r.text).join('') : '');
      vals[col - 1] = v;
    });
    grid[rowNumber - 1] = vals;
  });
  return grid;
}

const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The biggest table in a .docx file. Best effort: it only works when the timetable really is a Word table. */
export async function gridFromDocx(buf: Buffer): Promise<string[][]> {
  const { value: html } = await mammoth.convertToHtml({ buffer: buf });
  let best: string[][] = [];
  for (const t of html.match(/<table[\s\S]*?<\/table>/g) ?? []) {
    const rows = (t.match(/<tr[\s\S]*?<\/tr>/g) ?? []).map((r) => (r.match(/<t[dh][\s\S]*?<\/t[dh]>/g) ?? []).map((c) => decode(c.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()));
    if (rows.length > best.length) best = rows;
  }
  return best;
}

// ───────────── writing exports ─────────────
export interface ExportMeta { title: string; subtitle: string; official: boolean; about: string[] }
export interface Column { label: string; width: number }

/** The sheet starts at row 1 with a header, so an exported file can be uploaded again later. */
export async function buildXlsx(meta: ExportMeta, columns: Column[], rows: string[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'University Platform';
  wb.created = new Date();
  const ws = wb.addWorksheet('Timetable');
  ws.addRow(columns.map((c) => c.label));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
  rows.forEach((r) => ws.addRow(r));
  columns.forEach((c, i) => { ws.getColumn(i + 1).width = Math.max(10, Math.round(c.width * 9)); });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const about = wb.addWorksheet('About');
  about.addRow([meta.title]).font = { bold: true, size: 14 };
  about.addRow([meta.subtitle]);
  about.addRow([meta.official ? 'Official published timetable.' : 'DRAFT. NOT OFFICIAL. This may still change.']);
  meta.about.forEach((l) => about.addRow([l]));
  about.getColumn(1).width = 90;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function buildPdf(meta: ExportMeta, columns: Column[], rows: string[][]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30, info: { Title: meta.title } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const W = doc.page.width - 60;
    const total = columns.reduce((n, c) => n + c.width, 0);
    const widths = columns.map((c) => (c.width / total) * W);
    const ROW = 22;
    let y = 0;

    const headerRow = () => {
      doc.rect(30, y, W, ROW).fill('#e5e7eb');
      doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9);
      let x = 30;
      columns.forEach((c, i) => { doc.text(c.label, x + 3, y + 7, { width: widths[i] - 6, height: ROW - 8, ellipsis: true }); x += widths[i]; });
      y += ROW;
    };
    const page = (first: boolean) => {
      if (!meta.official) {
        doc.save();
        doc.rotate(-25, { origin: [doc.page.width / 2, doc.page.height / 2] });
        doc.fillColor('#eceff3').font('Helvetica-Bold').fontSize(64).text('DRAFT - NOT OFFICIAL', 40, doc.page.height / 2 - 30, { width: doc.page.width - 80, align: 'center', lineBreak: false });
        doc.restore();
      }
      doc.fillColor('#111827').font('Helvetica-Bold').fontSize(first ? 16 : 11).text(meta.title, 30, 30, { width: W });
      doc.fillColor('#6b7280').font('Helvetica').fontSize(9).text(meta.subtitle, 30, doc.y + 2, { width: W });
      y = doc.y + 10;
      headerRow();
    };

    page(true);
    if (rows.length === 0) doc.fillColor('#6b7280').font('Helvetica').fontSize(10).text('No entries.', 33, y + 8);
    rows.forEach((r) => {
      if (y + ROW > doc.page.height - 40) { doc.addPage(); page(false); }
      doc.fillColor('#111827').font('Helvetica').fontSize(9);
      let x = 30;
      r.forEach((cell, i) => { doc.text(cell ?? '', x + 3, y + 7, { width: widths[i] - 6, height: ROW - 8, ellipsis: true }); x += widths[i]; });
      doc.moveTo(30, y + ROW).lineTo(30 + W, y + ROW).strokeColor('#e5e7eb').lineWidth(0.5).stroke();
      y += ROW;
    });
    doc.fillColor('#6b7280').font('Helvetica').fontSize(8).text(meta.about.join('   |   '), 30, doc.page.height - 28, { width: W, lineBreak: false });
    doc.end();
  });
}
