/** Distinct runs of letters in a matric number, upper-cased. 19/CEG/001 -> ["CEG"], VUAS-CEG-22-001 -> ["VUAS","CEG"] */
export function letterRuns(matric?: string): string[] {
  return Array.from(new Set((matric ?? '').toUpperCase().match(/[A-Z]+/g) ?? []));
}
