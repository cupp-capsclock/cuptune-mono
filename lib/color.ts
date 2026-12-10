// Warna dominan sampul untuk latar & glow. Selalu ada fallback deterministik agar tidak pernah kosong.
export type RGB = [number, number, number];

export function hashHue(s: string): number {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}

export function hsl(h: number, s: number, l: number): RGB {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

export function fallbackColor(id: string): RGB {
  return hsl(hashHue(id), 0.78, 0.58);
}

/** Ambil warna dominan dari gambar. Mengembalikan null jika gambar tidak bisa dibaca (CORS/jaringan). */
export function sampleColor(src: string): Promise<RGB | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 4000);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 16;
        const x = c.getContext('2d', { willReadFrequently: true });
        if (!x) return resolve(null);
        x.drawImage(img, 0, 0, 16, 16);
        const d = x.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]);
          const mn = Math.min(d[i], d[i + 1], d[i + 2]);
          if (mx < 30) continue; // abaikan area hampir hitam
          const wt = (mx - mn) / 255 + 0.05; // utamakan piksel berwarna
          r += d[i] * wt; g += d[i + 1] * wt; b += d[i + 2] * wt; w += wt;
        }
        if (w === 0) return resolve(null);
        let out: RGB = [r / w, g / w, b / w];
        const peak = Math.max(...out);
        const k = peak < 150 ? 150 / Math.max(peak, 1) : 1; // cerahkan warna gelap agar glow terlihat
        out = [Math.min(255, out[0] * k), Math.min(255, out[1] * k), Math.min(255, out[2] * k)];
        resolve(out.map(Math.round) as RGB);
      } catch {
        resolve(null); // canvas tercemar (tanpa CORS)
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

/** Terapkan turunan ABU-ABU dari warna sampul sebagai CSS var (--cover, --cover2, --tone-*).
 *  Edisi monokrom: hanya luminans sampul yang dipakai, sehingga ambience & glow tetap grayscale.
 *  Gambar sampul itu sendiri tidak diubah dan tetap tampil dengan warna aslinya. */
export function applyCoverVars(c: RGB) {
  const root = document.documentElement.style;
  const lum = Math.max(0, Math.min(1, (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255));
  const gray = (v: number) => {
    const n = Math.round(Math.max(0, Math.min(255, v)));
    return `${n} ${n} ${n}`;
  };
  root.setProperty('--cover', gray(150 + lum * 80)); // 150–230
  root.setProperty('--cover2', gray(90 + lum * 50));
  root.setProperty('--tone-bg', gray(6 + lum * 8)); // latar Now Playing: hampir hitam, sedikit bervariasi
  root.setProperty('--tone-card', gray(28 + lum * 14));
  root.setProperty('--tone-on', gray(240));
  root.setProperty('--tone-mute', gray(168));
}
