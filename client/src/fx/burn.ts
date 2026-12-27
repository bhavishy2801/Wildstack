/** Builds the frames used when a card burns away: a mask that eats the card, and the glowing edge around the hole. */
const FRAMES = 12;
const W = 60;
const H = 84;
let made = false;

export function prepareBurn(): void {
  if (made) return;
  made = true;
  const hash = (x: number, y: number): number => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x: number, y: number): number => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = (x - i) ** 2 * (3 - 2 * (x - i));
    const fy = (y - j) ** 2 * (3 - 2 * (y - j));
    return (hash(i, j) * (1 - fx) + hash(i + 1, j) * fx) * (1 - fy) + (hash(i, j + 1) * (1 - fx) + hash(i + 1, j + 1) * fx) * fy;
  };
  const sheet = (paint: (left: number, d: Uint8ClampedArray, o: number) => void): string => {
    const cv = document.createElement('canvas');
    cv.width = W * FRAMES;
    cv.height = H;
    const c = cv.getContext('2d')!;
    const img = c.createImageData(cv.width, H);
    for (let f = 0; f < FRAMES; f++) {
      const cut = (f / (FRAMES - 1)) * 1.25 - 0.1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const n = noise(x / 11, y / 11) * 0.6 + noise(x / 4.5, y / 4.5) * 0.28 + (1 - y / H) * 0.22;
        paint(n - cut, img.data, (y * cv.width + f * W + x) * 4);
      }
    }
    c.putImageData(img, 0, 0);
    return `url(${cv.toDataURL()})`;
  };
  const css = document.documentElement.style;
  css.setProperty('--burn-mask', sheet((left, d, o) => { d[o] = d[o + 1] = d[o + 2] = 0; d[o + 3] = Math.max(0, Math.min(1, left * 14)) * 255; }));
  css.setProperty('--burn-edge', sheet((left, d, o) => {
    const e = Math.max(0, 1 - Math.abs(left - 0.05) / 0.1);
    d[o] = 255; d[o + 1] = 90 + 165 * e * e; d[o + 2] = 170 * e ** 4; d[o + 3] = e * 255;
  }));
}
