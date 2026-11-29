// Reading a score sheet from a spreadsheet or CSV. Pure functions, so they can be tested alone.

/** Matric numbers and IDs are compared without spaces or case: " 19/ceg/001 " equals "19/CEG/001". */
export const normId = (s: unknown) => String(s ?? '').trim().toUpperCase().replace(/\s+/g, '');

/** CSV with quotes, and a comma, semicolon or tab separator. Excel in some regions saves with semicolons. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const firstLine = t.split(/\r?\n/, 1)[0] ?? '';
  const delim = [',', ';', '\t'].map((d) => ({ d, n: firstLine.split(d).length })).sort((a, b) => b.n - a.n)[0].d;
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const h = (s: unknown) => String(s ?? '').toLowerCase().replace(/[._]/g, ' ').replace(/\s+/g, ' ').trim();
const ID = ['matric', 'matric no', 'matric number', 'matriculation number', 'matriculation no', 'matric no reg no', 'reg no', 'reg number', 'registration number', 'registration no', 'student id', 'student number', 'university id', 'id', 'id number'];
const NAME = ['name', 'student name', 'full name', 'names', 'candidate', 'candidate name'];
const CA = ['ca', 'ca score', 'ca mark', 'ca marks', 'continuous assessment', 'c a', 'test', 'test score', 'assessment'];
const EXAM = ['exam', 'exam score', 'exam mark', 'exam marks', 'examination', 'examination score'];

export interface ScoreRow { rowNumber: number; keys: string[]; name: string; ca: number | undefined; exam: number | undefined; problems: string[] }

function cellScore(v: unknown, label: string, problems: string[]): number | undefined {
  if (v === undefined || v === null || String(v).trim() === '') return undefined;
  if (typeof v === 'number') return Math.round(v * 1e6) / 1e6;
  const s = String(v).trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1e6) / 1e6;
  problems.push(`${label} "${s}" is not a number. Use 0 for a student who did not sit.`);
  return undefined;
}

/** Finds the header row, then reads each student row beneath it. */
export function mapScoreGrid(grid: unknown[][]): { headerRow: number; rows: ScoreRow[]; missing: string[]; hasCa: boolean; hasExam: boolean } {
  let headerRow = -1, idCols: number[] = [], nameCol = -1, caCol = -1, examCol = -1;
  for (let r = 0; r < Math.min(grid.length, 20); r++) {
    const ids: number[] = []; let nm = -1, ca = -1, ex = -1;
    (grid[r] ?? []).forEach((c, i) => {
      const x = h(c);
      if (ID.includes(x)) ids.push(i); else if (NAME.includes(x) && nm < 0) nm = i; else if (CA.includes(x) && ca < 0) ca = i; else if (EXAM.includes(x) && ex < 0) ex = i;
    });
    if (ids.length && (ca >= 0 || ex >= 0)) { headerRow = r; idCols = ids; nameCol = nm; caCol = ca; examCol = ex; break; }
  }
  if (headerRow < 0) return { headerRow: -1, rows: [], missing: ['a heading row with a matric number (or ID) column and a CA and/or Exam column'], hasCa: false, hasExam: false };
  const rows: ScoreRow[] = [];
  for (let r = headerRow + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const keys = idCols.map((c) => String(row[c] ?? '').trim()).filter(Boolean);
    const name = nameCol >= 0 ? String(row[nameCol] ?? '').trim() : '';
    const problems: string[] = [];
    const ca = caCol >= 0 ? cellScore(row[caCol], 'CA', problems) : undefined;
    const exam = examCol >= 0 ? cellScore(row[examCol], 'Exam', problems) : undefined;
    if (!keys.length && !name && ca === undefined && exam === undefined && !problems.length) continue; // blank line
    if (!keys.length) problems.push('No matric number or ID on this row.');
    rows.push({ rowNumber: r + 1, keys, name, ca, exam, problems });
  }
  return { headerRow: headerRow + 1, rows, missing: [], hasCa: caCol >= 0, hasExam: examCol >= 0 };
}
