/**
 * Stateless, seeded random numbers.
 *
 * Every random decision is a pure function of (seed, stream name, counter), so the same
 * seed and the same player actions give the same run on any machine. That is what lets the
 * server replay a solo run to verify it, and what gives every versus player the same shops.
 */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Murmur3 finaliser: FNV alone leaves neighbouring counters correlated.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function rand(seed: string, stream: string, n: number): number {
  return hash32(`${seed}|${stream}|${n}`) / 4294967296;
}

export type RngHolder = { seed: string; rng: Record<string, number> };

/** Advance one named stream and return a float in [0, 1). */
export function roll(st: RngHolder, stream: string): number {
  const n = st.rng[stream] ?? 0;
  st.rng[stream] = n + 1;
  return rand(st.seed, stream, n);
}

export function rollInt(st: RngHolder, stream: string, max: number): number {
  return Math.floor(roll(st, stream) * max);
}

export function pick<T>(st: RngHolder, stream: string, list: readonly T[]): T {
  if (!list.length) throw new Error(`pick from empty list (${stream})`);
  return list[rollInt(st, stream, list.length)]!;
}

export function shuffle<T>(st: RngHolder, stream: string, list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = rollInt(st, stream, i + 1);
    const t = list[i]!;
    list[i] = list[j]!;
    list[j] = t;
  }
  return list;
}
