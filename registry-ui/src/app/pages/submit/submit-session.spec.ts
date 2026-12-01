import { columnPath } from '../../shared/charts/column-chart';
import { everyYear } from '../../shared/charts/years';
import { fileSize, pdfProblem } from './submit-session';

const file = (name: string, size: number, type = 'application/pdf') => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

describe('pdfProblem', () => {
  it('accepts up to four PDFs within the size', () => {
    expect(pdfProblem([file('a.pdf', 1000), file('b.pdf', 20 * 1024 * 1024)], 20)).toBe('');
  });

  it('names the file that cannot be used', () => {
    expect(pdfProblem([file('notes.docx', 10, 'application/msword')], 20)).toContain('notes.docx');
    expect(pdfProblem([file('big.pdf', 20 * 1024 * 1024 + 1)], 20)).toContain('larger than 20 MB');
    expect(pdfProblem([file('empty.pdf', 0)], 20)).toContain('empty');
    expect(pdfProblem(Array.from({ length: 60 }, (_, i) => file(`${i}.pdf`, 1)), 20)).toBe('');
    const big = { name: 'a.pdf', type: 'application/pdf', size: 19 * 1024 * 1024 } as File;
    expect(pdfProblem(Array.from({ length: 11 }, () => big), 20)).toContain('200 MB');
  });

  it('writes sizes for people', () => {
    expect(fileSize(10)).toBe('1 KB');
    expect(fileSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

describe('everyYear', () => {
  it('shows years with no entries as zero', () => {
    const rows = [{ year: '2021', count: 2 }, { year: '2023', count: 1 }];
    expect(everyYear(rows).map((c) => c.value)).toEqual([2, 0, 1]);
    expect(everyYear([])).toEqual([]);
  });
});

describe('columnPath', () => {
  it('draws nothing for zero and never rounds more than the bar allows', () => {
    expect(columnPath(0, 10, 20, 0)).toBe('');
    expect(columnPath(0, 8, 20, 2)).toContain('Q0 8 2 8');
  });
});
