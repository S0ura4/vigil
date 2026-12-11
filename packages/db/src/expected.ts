/** Parse "200-399,401,418" into a matcher. Invalid parts are ignored; empty -> 200-399. */
export function parseExpected(spec: string): (code: number) => boolean {
  const ranges: Array<[number, number]> = [];
  for (const part of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d{3})(?:\s*-\s*(\d{3}))?$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    ranges.push([Math.min(a, b), Math.max(a, b)]);
  }
  if (ranges.length === 0) ranges.push([200, 399]);
  return (code) => ranges.some(([a, b]) => code >= a && code <= b);
}
