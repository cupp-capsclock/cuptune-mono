'use client';
import { memo, useEffect, useRef } from 'react';
import { activeIndex } from '@/lib/lyrics';
import type { LyricLine } from '@/lib/lyrics';
import { usePlayer } from '@/stores/player';
import { useProgress } from '@/stores/progress';

/**
 * Panggung lirik tersinkron.
 *
 * Desain performa:
 *  - Seluruh daftar baris dirender SEKALI (memo). Perpindahan baris = satu `transform: translate3d` pada wadah
 *    (dianimasikan CSS di compositor) + perubahan atribut data-s pada beberapa baris saja (opacity/scale via CSS).
 *    Tidak ada re-render React saat baris berganti.
 *  - Sinkronisasi tanpa polling/interval: jam lirik = posisi terakhir dari store + waktu performance.now() selama
 *    status "playing". Perpindahan dijadwalkan dengan satu setTimeout tepat pada timestamp baris berikutnya;
 *    dijeda → timer dihapus; seek/tick baru → jam disetel ulang dan timer dijadwalkan ulang.
 *  - requestAnimationFrame hanya dipakai singkat untuk momentum saat pengguna menggulir sendiri.
 */

const LEAD = 0.2; // detik: kompensasi latensi tampilan (offset pengguna ditambahkan di atasnya)
const GLIDE_MS = 650;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const HOLD_MS = 3500; // berapa lama auto-follow berhenti setelah pengguna menggulir sendiri
const RING_C = 2 * Math.PI * 9;

const motionOff = () => {
  const m = document.documentElement.dataset.motion;
  return m === 'off' || (m !== 'on' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const Lines = memo(function Lines({ lines }: { lines: LyricLine[] }) {
  return (
    <>
      {lines.map((l, i) => (
        <button key={i} type="button" data-i={i} className="lyr-line px-3 py-[0.5em] text-center font-bold leading-[1.22] tracking-tight [text-wrap:balance]">
          {l.text || '♪'}
        </button>
      ))}
    </>
  );
});

export default function LyricStage({ lines, offset, fs = false, onPullClose }: { lines: LyricLine[]; offset: number; fs?: boolean; onPullClose?: () => void }) {
  const vp = useRef<HTMLDivElement>(null);
  const tr = useRef<HTMLDivElement>(null);
  const intro = useRef<HTMLDivElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const offRef = useRef(offset);
  const closeRef = useRef(onPullClose);
  closeRef.current = onPullClose;
  const api = useRef<{ resync: () => void } | null>(null);
  const swallow = useRef(false); // abaikan klik yang menyusul setelah menggulir
  const hasIntro = lines.length > 0 && lines[0].t > 2;

  // Offset sinkronisasi diubah pengguna → hitung ulang baris aktif segera.
  useEffect(() => {
    offRef.current = offset;
    api.current?.resync();
  }, [offset]);

  useEffect(() => {
    const v = vp.current;
    const t = tr.current;
    const n = lines.length;
    if (!v || !t || !n) return;
    const kids = t.children;
    const base = hasIntro ? 1 : 0;
    const st: string[] = new Array(n).fill('');
    const top: number[] = new Array(n).fill(0);
    const hgt: number[] = new Array(n).fill(0);
    let H = 0;
    let introC = 0;
    let cur = -2; // -2 = belum diinisialisasi, -1 = sebelum baris pertama
    let y = 0;
    let timer = 0;
    let hold = 0;
    let raf = 0;
    let readyRaf = 0;
    let userCtl = false;
    let disposed = false;
    let ringAnim: Animation | null = null;

    // ── Jam lirik ──
    const clock = { base: useProgress.getState().position, t0: performance.now(), playing: usePlayer.getState().status === 'playing' };
    const now = () => clock.base + (clock.playing ? (performance.now() - clock.t0) / 1000 : 0);

    // ── Geometri ──
    const measure = () => {
      H = v.clientHeight;
      for (let i = 0; i < n; i++) {
        const el = kids[base + i] as HTMLElement | undefined;
        if (!el) continue;
        top[i] = el.offsetTop;
        hgt[i] = el.offsetHeight;
      }
      if (hasIntro) {
        const el = kids[0] as HTMLElement;
        introC = el.offsetTop + el.offsetHeight / 2;
      }
    };
    const center = (i: number) => top[i] + hgt[i] / 2;
    const targetOf = (i: number) => (i >= 0 ? H / 2 - center(i) : hasIntro ? H / 2 - (introC + center(0)) / 2 : H / 2 - center(0));
    const bounds = (): [number, number] => [H / 2 - center(n - 1), targetOf(-1)];

    const apply = (ny: number, animate: boolean) => {
      y = ny;
      t.style.transition = animate && !motionOff() ? `transform ${GLIDE_MS}ms ${EASE}` : 'none';
      t.style.transform = `translate3d(0,${ny}px,0)`;
    };
    const readY = () => {
      const m = getComputedStyle(t).transform;
      if (!m || m === 'none') return y;
      try {
        return new DOMMatrixReadOnly(m).m42;
      } catch {
        return y;
      }
    };

    // ── Level opacity/scale: hanya baris yang jaraknya berubah yang disentuh ──
    const level = (k: number) => {
      const d = k - cur;
      const s = d === 0 ? 'a0' : (d < 0 ? 'p' : 'n') + Math.min(Math.abs(d), 4);
      if (st[k] !== s) {
        st[k] = s;
        (kids[base + k] as HTMLElement).dataset.s = s;
      }
    };
    const setActive = (i: number, animate: boolean) => {
      const prev = cur;
      cur = i;
      const lo = prev === -2 ? 0 : Math.max(0, Math.min(prev, i) - 4);
      const hi = prev === -2 ? n - 1 : Math.min(n - 1, Math.max(prev, i) + 4);
      for (let k = lo; k <= hi; k++) level(k);
      if (prev >= 0) (kids[base + prev] as HTMLElement).removeAttribute('aria-current');
      if (i >= 0) (kids[base + i] as HTMLElement).setAttribute('aria-current', 'true');
      if (intro.current) intro.current.dataset.on = i < 0 ? '1' : '0';
      if (!userCtl) apply(targetOf(i), animate);
    };

    // ── Cincin hitung mundur intro (sebelum baris pertama) ──
    const ringSync = (p: number) => {
      const c = ring.current;
      if (!hasIntro || cur >= 0 || !c || typeof c.animate !== 'function') {
        ringAnim?.pause();
        return;
      }
      const T0 = lines[0].t;
      if (!ringAnim) {
        ringAnim = c.animate([{ strokeDashoffset: RING_C }, { strokeDashoffset: 0 }], { duration: T0 * 1000, easing: 'linear', fill: 'both' });
        ringAnim.pause();
      }
      ringAnim.currentTime = clamp(p, 0, T0) * 1000;
      if (clock.playing && p < T0 - 0.05 && !motionOff()) ringAnim.play();
      else ringAnim.pause();
    };

    // ── Penjadwal: satu timer tepat di timestamp baris berikutnya ──
    const schedule = (animate: boolean) => {
      window.clearTimeout(timer);
      timer = 0;
      const pos = now();
      const p = pos + LEAD + offRef.current;
      const i = activeIndex(lines, p);
      if (i !== cur) setActive(i, animate);
      ringSync(pos);
      if (!clock.playing) return; // dijeda: tidak ada perpindahan baru
      const nx = lines[i + 1];
      if (!nx) return;
      timer = window.setTimeout(() => schedule(true), Math.max(0, (nx.t - p) * 1000) + 2);
    };

    const unPos = useProgress.subscribe((s, prev) => {
      if (s.position === prev.position) return;
      const est = now();
      // Jitter kecil (audio terbaca sedikit lebih awal dari estimasi): jangan mundur, cegah baris berkedip.
      if (clock.playing && s.position < est && est - s.position < 0.12) clock.base = est;
      else clock.base = s.position;
      clock.t0 = performance.now();
      schedule(true);
    });
    const unStatus = usePlayer.subscribe((s, prev) => {
      if (s.status === prev.status) return;
      const pl = s.status === 'playing';
      if (pl === clock.playing) return;
      if (!pl) clock.base = now(); // bekukan di posisi saat ini
      clock.playing = pl;
      clock.t0 = performance.now();
      schedule(true);
    });

    // ── Gulir manual (drag / roda mouse) + momentum, lalu kembali ke baris aktif ──
    const holdThenReturn = () => {
      window.clearTimeout(hold);
      hold = window.setTimeout(() => {
        userCtl = false;
        apply(targetOf(cur), true);
      }, HOLD_MS);
    };
    let pid = -1;
    let sy = 0;
    let y0 = 0;
    let ly = 0;
    let lt = 0;
    let vel = 0;
    let moved = false;
    let atTop = false;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pid = e.pointerId;
      sy = ly = e.clientY;
      lt = e.timeStamp;
      vel = 0;
      moved = false;
      cancelAnimationFrame(raf);
      if (userCtl) window.clearTimeout(hold);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      const dy = e.clientY - sy;
      if (!moved) {
        if (Math.abs(dy) < 6) return;
        moved = true;
        try {
          v.setPointerCapture(pid);
        } catch {
          /* pointer sudah tidak aktif */
        }
        y0 = readY();
        atTop = y0 >= bounds()[1] - 2;
        userCtl = true;
        window.clearTimeout(hold);
        t.style.transition = 'none';
        t.style.transform = `translate3d(0,${y0}px,0)`;
      }
      const dt = e.timeStamp - lt;
      if (dt > 0) vel = (e.clientY - ly) / dt;
      ly = e.clientY;
      lt = e.timeStamp;
      const [mn, mx] = bounds();
      let ny = y0 + dy;
      if (ny > mx) ny = mx + (ny - mx) * 0.35; // karet di ujung daftar
      else if (ny < mn) ny = mn + (ny - mn) * 0.35;
      y = ny;
      t.style.transform = `translate3d(0,${ny}px,0)`;
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      pid = -1;
      if (!moved) {
        if (userCtl) holdThenReturn();
        return;
      }
      swallow.current = true;
      window.setTimeout(() => (swallow.current = false), 60);
      if (atTop && e.clientY - sy > 90 && closeRef.current) {
        closeRef.current(); // tarik ke bawah dari posisi paling atas = tutup lirik (perilaku lama)
        userCtl = false;
        apply(targetOf(cur), true);
        return;
      }
      const [mn, mx] = bounds();
      if (y > mx || y < mn) {
        apply(clamp(y, mn, mx), true);
        holdThenReturn();
        return;
      }
      if (Math.abs(vel) < 0.25 || motionOff()) {
        holdThenReturn();
        return;
      }
      let vv = vel;
      let last = performance.now();
      const step = (ts: number) => {
        const dt = Math.min(32, ts - last);
        last = ts;
        y = clamp(y + vv * dt, mn, mx);
        vv *= Math.pow(0.94, dt / 16);
        t.style.transform = `translate3d(0,${y}px,0)`;
        if (Math.abs(vv) > 0.02 && y > mn && y < mx) raf = requestAnimationFrame(step);
        else holdThenReturn();
      };
      raf = requestAnimationFrame(step);
    };
    const onWheel = (e: WheelEvent) => {
      cancelAnimationFrame(raf);
      window.clearTimeout(hold);
      if (!userCtl) {
        userCtl = true;
        y = readY();
      }
      const [mn, mx] = bounds();
      y = clamp(y - e.deltaY, mn, mx);
      t.style.transition = 'none';
      t.style.transform = `translate3d(0,${y}px,0)`;
      holdThenReturn();
    };
    v.addEventListener('pointerdown', onDown);
    v.addEventListener('pointermove', onMove);
    v.addEventListener('pointerup', onUp);
    v.addEventListener('pointercancel', onUp);
    v.addEventListener('wheel', onWheel, { passive: true });

    // ── Ukuran berubah (rotasi, fullscreen, font) → hitung ulang & pasang ulang tanpa animasi ──
    const resnap = () => {
      if (disposed) return;
      measure();
      if (cur !== -2 && !userCtl) apply(targetOf(cur), false);
    };
    const ro = new ResizeObserver(resnap);
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      measure();
      schedule(false);
    };
    document.addEventListener('visibilitychange', onVis);

    // ── Mulai ──
    v.removeAttribute('data-ready');
    measure();
    schedule(false);
    ro.observe(v);
    ro.observe(t);
    void document.fonts?.ready.then(resnap);
    readyRaf = requestAnimationFrame(() => v.setAttribute('data-ready', '1')); // aktifkan transisi setelah frame pertama
    api.current = { resync: () => schedule(true) };

    return () => {
      disposed = true;
      api.current = null;
      window.clearTimeout(timer);
      window.clearTimeout(hold);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(readyRaf);
      unPos();
      unStatus();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      v.removeEventListener('pointerdown', onDown);
      v.removeEventListener('pointermove', onMove);
      v.removeEventListener('pointerup', onUp);
      v.removeEventListener('pointercancel', onUp);
      v.removeEventListener('wheel', onWheel);
      ringAnim?.cancel();
    };
  }, [lines, hasIntro]);

  return (
    <div
      ref={vp}
      className="lyr-vp relative min-h-0 flex-1 overflow-hidden"
      onClickCapture={(e) => {
        if (swallow.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div
        ref={tr}
        onClick={(e) => {
          const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
          if (!b) return;
          const l = lines[Number(b.dataset.i)];
          if (l) usePlayer.getState().seek(Math.max(0, l.t - offRef.current));
        }}
        className={`lyr-track absolute inset-x-0 top-0 mx-auto w-full ${fs ? 'max-w-3xl text-[clamp(28px,min(8.4vw,6.4vh),54px)]' : 'text-[clamp(22px,6.4vw,30px)]'}`}
      >
        {hasIntro && (
          <div ref={intro} data-on="1" className="lyr-intro" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <circle cx="12" cy="12" r="9" strokeOpacity="0.25" />
              <circle ref={ring} cx="12" cy="12" r="9" strokeLinecap="round" strokeDasharray={RING_C} strokeDashoffset={RING_C} transform="rotate(-90 12 12)" />
            </svg>
          </div>
        )}
        <Lines lines={lines} />
      </div>
    </div>
  );
}
