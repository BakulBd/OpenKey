/** Profile 1, wired Mini profile writes and documented live controls. */
export function allowedApexReport(p: Uint8Array, size: number): boolean {
  if (size !== 512 && size !== 644) return false;
  if (size === 512 && p.length === 64 && p[0] !== 0x38) {
    if (p[0] === 2) return p[1] === 1 && p[2] === 0x80 && p.subarray(3).every((b) => b === 0);
    return [0xb1, 0xb2, 0x34, 0x90].includes(p[0]!) && p.subarray(1).every((b) => b === 0);
  }
  if (p[0] === 0x83 || (size === 512 && p[0] === 3)) {
    const offset = p[5]! + 256 * p[6]!;
    return (
      p.length === size &&
      p[1] === 1 &&
      p[2] === 0x80 &&
      p[3] === 0xf4 &&
      p[4] === 1 &&
      offset % 500 === 0 &&
      offset < (size === 512 ? 11500 : 12500) &&
      p.subarray(p[0] === 3 ? 507 : 7).every((b) => b === 0)
    );
  }
  if (p[0] !== 0x38) return false;
  if (p[1] === 0x66) return p.length === 64 && p[2]! <= 1 && p.subarray(3).every((b) => b === 0);
  if (p.length !== size || p[2] !== 68) return false;
  return p[1] === 0x62 || p[1] === 0x65 || (size === 644 && p[1] === 0x61 && p[3] === 0);
}
