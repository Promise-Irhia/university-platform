import { mapScoreGrid, normId, parseCsv } from './score-import';

describe('normId', () => {
  it('ignores case and spaces', () => expect(normId(' 19/ceg/ 001 ')).toBe('19/CEG/001'));
});

describe('parseCsv', () => {
  it('reads commas, quotes and a BOM', () => {
    expect(parseCsv('\uFEFFMatric,Name,CA\n19/CEG/001,"Obi, Ada",25\n')).toEqual([['Matric', 'Name', 'CA'], ['19/CEG/001', 'Obi, Ada', '25']]);
  });
  it('reads semicolons and Windows line ends', () => {
    expect(parseCsv('Matric;CA;Exam\r\nA1;20;40\r\nA2;18;35')).toEqual([['Matric', 'CA', 'Exam'], ['A1', '20', '40'], ['A2', '18', '35']]);
  });
  it('reads tabs and escaped quotes', () => {
    expect(parseCsv('ID\tName\tCA\nS1\t"He said ""hi"""\t9')).toEqual([['ID', 'Name', 'CA'], ['S1', 'He said "hi"', '9']]);
  });
});

describe('mapScoreGrid', () => {
  const grid = [
    ['CSC101 Introduction to Computing', '', '', '', ''],
    ['S/N', 'Matric Number', 'Name', 'CA', 'Exam', 'Total'],
    [1, '19/CEG/001', 'Obi Ada', 25, 40.5, 65.5],
    [2, '19/CEG/002', 'Eze John', '18', '', ''],
    ['', '', '', '', '', ''],
    [4, '', 'No Number', 10, 20, 30],
    [5, '19/CEG/005', 'Bad Cell', 'ABS', 30, ''],
  ];
  const r = mapScoreGrid(grid);
  it('finds the heading below a title line', () => { expect(r.headerRow).toBe(2); expect(r.hasCa && r.hasExam).toBe(true); });
  it('reads numbers, numeric text and blanks', () => {
    expect(r.rows[0]).toMatchObject({ keys: ['19/CEG/001'], name: 'Obi Ada', ca: 25, exam: 40.5, problems: [] });
    expect(r.rows[1]).toMatchObject({ ca: 18, exam: undefined, problems: [] });
  });
  it('skips blank lines but keeps a row with no number, with a problem', () => {
    expect(r.rows).toHaveLength(4);
    expect(r.rows[2].problems.join(' ')).toMatch(/No matric number/);
  });
  it('explains a text mark', () => expect(r.rows[3].problems.join(' ')).toMatch(/"ABS" is not a number/));
  it('uses every ID column it finds', () => {
    const m = mapScoreGrid([['Matric Number', 'University ID', 'CA'], ['', 'STU26000007', 12]]);
    expect(m.rows[0].keys).toEqual(['STU26000007']);
    expect(mapScoreGrid([['Matric Number', 'University ID', 'CA'], ['19/X/1', 'STU1', 12]]).rows[0].keys).toEqual(['19/X/1', 'STU1']);
  });
  it('accepts a file with only CA', () => {
    const m = mapScoreGrid([['Reg No', 'Test'], ['R1', 9]]);
    expect(m.hasCa).toBe(true); expect(m.hasExam).toBe(false); expect(m.rows[0].ca).toBe(9);
  });
  it('gives up politely with no usable heading', () => {
    expect(mapScoreGrid([['Name', 'Score'], ['A', 5]]).headerRow).toBe(-1);
  });
  it('reads a sheet downloaded from this platform, so it can be filled in and uploaded again', () => {
    const m = mapScoreGrid([['Matric Number', 'University ID', 'Name', 'CA', 'Exam', 'Total', 'Grade', 'Points'], ['19/X/1', 'STU1', 'Ada Obi', 20, '', '', '', '']]);
    expect(m.rows[0]).toMatchObject({ keys: ['19/X/1', 'STU1'], ca: 20, exam: undefined });
  });
});
