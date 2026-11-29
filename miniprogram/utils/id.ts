
let lastMs = 0;
let sequence = 0;

export function createId(prefix = 'r'): string {
  const now = Date.now();
  if (now === lastMs) {
    sequence += 1;
  } else {
    lastMs = now;
    sequence = 0;
  }
  const rand = Math.floor(Math.random() * 0x10000)
    .toString(36)
    .padStart(4, '0');
  return `${prefix}-${now.toString(36)}-${sequence.toString(36)}-${rand}`;
}
