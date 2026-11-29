import PDFDocument from 'pdfkit';
import { Band } from './grading.util';

export interface TranscriptData {
  institution: string;
  student: { name: string; universityId: string; matricNumber: string | null; programme: string | null; level: number | null };
  semesters: { label: string; gpa: number | null; credits: number; courses: { code: string; title: string; credits: number; total: number; grade: string; points: number }[] }[];
  cgpa: number | null; creditsEarned: number; standing: string | null; bands: Band[]; generated: string;
}

/** A statement of results drawn from the platform's published records. */
export function buildTranscript(d: TranscriptData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Transcript, ${d.student.name}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const W = doc.page.width - 80;
    const cols = [{ l: 'Code', w: 60 }, { l: 'Course title', w: W - 60 - 50 - 50 - 45 - 50 }, { l: 'Credits', w: 50 }, { l: 'Score', w: 50 }, { l: 'Grade', w: 45 }, { l: 'Points', w: 50 }];
    let y = 40;
    const need = (h: number) => { if (y + h > doc.page.height - 60) { doc.addPage(); y = 40; } };
    const row = (cells: string[], bold = false, fill?: string) => {
      need(20);
      if (fill) doc.rect(40, y, W, 18).fill(fill);
      doc.fillColor('#111827').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      let x = 40;
      cells.forEach((c, i) => { doc.text(c, x + 3, y + 5, { width: cols[i].w - 6, height: 12, ellipsis: true }); x += cols[i].w; });
      y += 18;
    };

    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(16).text(d.institution, 40, y, { width: W });
    doc.font('Helvetica-Bold').fontSize(13).text('Statement of results', 40, doc.y + 2);
    y = doc.y + 10;
    doc.font('Helvetica').fontSize(10).fillColor('#111827');
    const info = [`Name: ${d.student.name}`, `University ID: ${d.student.universityId}${d.student.matricNumber ? `    Matric number: ${d.student.matricNumber}` : ''}`, `Programme: ${d.student.programme ?? '-'}${d.student.level ? `    Level: ${d.student.level}` : ''}`];
    info.forEach((t) => { doc.text(t, 40, y, { width: W }); y = doc.y + 2; });
    y += 8;

    if (d.semesters.length === 0) { doc.fillColor('#6b7280').text('No published results yet.', 40, y); y = doc.y; }
    for (const s of d.semesters) {
      need(60);
      doc.fillColor('#1e3a8a').font('Helvetica-Bold').fontSize(11).text(s.label, 40, y);
      y = doc.y + 4;
      row(cols.map((c) => c.l), true, '#e5e7eb');
      s.courses.forEach((c) => row([c.code, c.title, String(c.credits), String(c.total), c.grade, String(c.points)]));
      need(24);
      doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9).text(`Semester credits ${s.credits}    Semester GPA ${s.gpa ?? '-'}`, 40, y + 4);
      y = doc.y + 12;
    }

    need(90);
    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(11).text(`Cumulative GPA: ${d.cgpa ?? '-'}      Credits earned: ${d.creditsEarned}${d.standing ? `      Standing: ${d.standing.replace('_', ' ').toLowerCase()}` : ''}`, 40, y);
    y = doc.y + 8;
    doc.font('Helvetica').fontSize(8).fillColor('#6b7280');
    const key = [...d.bands].sort((a, b) => b.minScore - a.minScore).map((b) => `${b.grade} ${b.minScore}+ = ${b.points}${b.isPass ? '' : ' (fail)'}`).join('   ');
    doc.text(`Grading: ${key}`, 40, y, { width: W });
    doc.text('Where a course was repeated, only the latest attempt counts towards the cumulative GPA. Earlier attempts remain on the record.', 40, doc.y + 2, { width: W });
    doc.text(`Generated from the platform's published records on ${d.generated}. Confirm with the Registry where an official copy is required.`, 40, doc.y + 2, { width: W });
    doc.end();
  });
}
