export const TOPRE_PROTOCOL_ID = 'topre';
export const PAGE = 0xff00;
export const USAGE = 1;
export const SIZE = 64;

export const Read = {
  identity: 2,
  switches: 5,
  profile: 6,
  sleep: 9,
  layer: 0x87,
  romBlock: 0xc1,
} as const;
export const allowed = (rc: boolean, jis: boolean, op: number, args: number[]): boolean => {
  if (op === Read.identity) return !args.length;
  if (rc) return op === Read.romBlock && args.length === 1 && args[0] === 0;
  if (op === Read.switches || op === Read.profile) return !args.length;
  if (!jis) return false;
  if (op === Read.sleep) return !args.length;
  return op === Read.layer && args.length === 2 && address(args);
};

function address(args: number[]) {
  return (
    Number.isInteger(args[0]) && args[0]! >= 0 && args[0]! < 32 && (args[1] === 0 || args[1] === 1)
  );
}

export const Apply = { app: 1, commit: 4, mode: 7, sleep: 8, layer: 0x86 } as const;

export function allowedApply(op: number, marker: number, args: number[]) {
  if (!args.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) return false;
  if (op === Apply.layer) {
    if (marker === 0x41) return args.length === 59 && address(args);
    return (marker === 0x82 && args.length === 59) || (marker === 0xc3 && args.length === 12);
  }
  if (marker !== 0) return false;
  if (op === Apply.commit) return !args.length;
  return (
    args.length === 1 &&
    (op === Apply.sleep ||
      (op === Apply.mode && args[0]! < 16) ||
      (op === Apply.app && args[0]! <= 1))
  );
}
