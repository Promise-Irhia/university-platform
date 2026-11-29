export interface IdFormat {
  prefix: string;
  separator: string;
  yearFormat: 'YY' | 'YYYY' | 'NONE';
  sequenceLength: number;
}

export function formatId(cfg: IdFormat, year: number, seq: number | bigint): string {
  const parts: string[] = [cfg.prefix];
  if (cfg.yearFormat === 'YY') parts.push(String(year).slice(-2));
  if (cfg.yearFormat === 'YYYY') parts.push(String(year));
  parts.push(String(seq).padStart(cfg.sequenceLength, '0'));
  return parts.join(cfg.separator);
}

// The sequence restarts when the year bucket changes; "" means one continuous sequence.
export function yearKeyFor(cfg: Pick<IdFormat, 'yearFormat'>, year: number): string {
  return cfg.yearFormat === 'NONE' ? '' : String(year);
}
