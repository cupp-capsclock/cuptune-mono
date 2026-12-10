'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as RPointerEvent } from 'react';
import { NAV, isActive } from './Sidebar';

/**
 * Dock Liquid Glass Bubble melayang (3 item, di tengah): satu kapsul kaca putih transparan berisi SATU gelembung kaca aktif.
 *
 * Gesture (Pointer Events, tanpa library):
 *  - Geser horizontal di dock: gelembung kaca mengikuti jari (Beranda → Cari → Pustaka).
 *  - touch-action: pan-y → scroll vertikal halaman tetap milik browser; dock hanya mengambil gerak horizontal
 *    setelah melewati ambang, sehingga ketukan biasa dan carousel lagu (area lain) tidak terganggu.
 */

const ITEMS = NAV.map(({ href, label, Icon }) => ({ href: href as string, label, Icon }));
const N = ITEMS.length;
const SLOP = 8; // ambang px sebelum gesture dianggap geser

/* Gaya dock Liquid Glass Bubble (disatukan di file ini agar komponen mandiri). */
const DOCK_CSS = `
  /* ───── Kapsul kaca: putih transparan, frosted blur, kilau & bayangan melayang ───── */
  .dock {
    --d-base: 18 18 20;
    --d-base-a: 0.34;
    --d-top: 0.22;
    --d-gloss-a: 0.16;
    --d-gloss-b: 0.04;
    --d-ring-a: 255 255 255 / 0.62;
    --d-ring-b: 255 255 255 / 0.05;
    position: relative;
    isolation: isolate;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    background:
      radial-gradient(120% 90% at 50% -30%, rgb(255 255 255 / var(--d-top)), transparent 62%),
      linear-gradient(180deg, rgb(255 255 255 / var(--d-gloss-a)) 0%, rgb(255 255 255 / var(--d-gloss-b)) 46%, rgb(255 255 255 / 0) 56%),
      linear-gradient(180deg, rgb(255 255 255 / 0.05), rgb(255 255 255 / 0.1)),
      rgb(var(--d-base) / var(--d-base-a));
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.5),
      inset 0 -1px 0 rgb(255 255 255 / 0.12),
      inset 0 14px 22px -14px rgb(255 255 255 / 0.2),
      inset 0 -12px 20px -12px rgb(255 255 255 / 0.1),
      0 22px 44px -16px rgb(0 0 0 / 0.6),
      0 8px 16px -8px rgb(0 0 0 / 0.35);
    transition: transform .6s var(--spring, cubic-bezier(.34, 1.56, .64, 1));
  }
  .dock[data-lit] { transform: scale(1.012); }

  /* Tepi kaca: cincin 1px bergradasi (terang di sudut atas, redup di bawah). */
  .dock::before {
    content: ''; position: absolute; inset: 0; z-index: -1; border-radius: inherit; padding: 1px; pointer-events: none;
    background: linear-gradient(155deg, rgb(var(--d-ring-a)), rgb(var(--d-ring-b)) 40%, rgb(var(--d-ring-b)) 60%, rgb(var(--d-ring-a)));
    -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
  }
  /* Pantulan cahaya lembut yang mengikuti jari / kursor. */
  .dock-glow {
    position: absolute; inset: 0; z-index: 0; border-radius: inherit; pointer-events: none; opacity: 0;
    background: radial-gradient(110px 70px at var(--mx, 50%) var(--my, 0%), rgb(255 255 255 / 0.3), transparent 72%);
    transition: opacity .6s ease;
  }
  .dock[data-lit] .dock-glow { opacity: 1; }

  @supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {
    .dock {
      -webkit-backdrop-filter: blur(var(--blur-1)) saturate(var(--glass-sat));
      backdrop-filter: blur(var(--blur-1)) saturate(var(--glass-sat));
    }
  }
  @supports not ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {
    .dock { background: rgb(var(--surface) / 0.94); }
  }
  html[data-glass='off'] .dock, html[data-perf='lite'] .dock { background: rgb(var(--surface) / 0.96); }
  html[data-glass='off'] .dock-glow, html[data-perf='lite'] .dock-glow { display: none; }

  /* ───── Mode terang: gelembung kaca putih transparan ───── */
  html[data-theme='light'] .dock {
    --d-base: 255 255 255;
    --d-base-a: 0.46;
    --d-top: 0.95;
    --d-gloss-a: 0.8;
    --d-gloss-b: 0.22;
    --d-ring-a: 255 255 255 / 1;
    --d-ring-b: 0 0 0 / 0.08;
    box-shadow:
      inset 0 1px 0 #fff,
      inset 0 -1px 0 rgb(255 255 255 / 0.6),
      inset 0 14px 22px -14px #fff,
      inset 0 -10px 16px -10px rgb(0 0 0 / 0.06),
      0 20px 40px -18px rgb(0 0 0 / 0.35),
      0 6px 14px -8px rgb(0 0 0 / 0.18);
  }
  html[data-theme='light'] .dock-glow { background: radial-gradient(110px 70px at var(--mx, 50%) var(--my, 0%), rgb(255 255 255 / 0.95), transparent 72%); }

  /* ───── Item: tanpa latar/bayangan sendiri. Aktif = ikon & teks lebih terang, di atas gelembung kaca. ───── */
  .dock-item { -webkit-tap-highlight-color: transparent; color: rgb(var(--fg) / 0.55); transition: color .4s ease; }
  .dock-item[data-on] { color: rgb(var(--fg)); }
  .dock-icon { transition: transform .55s var(--spring, cubic-bezier(.34, 1.56, .64, 1)); }
  .dock-item[data-pressed] .dock-icon { transform: scale(1.12); }
  @media (hover: hover) { .dock-item:not([data-on]):hover { color: rgb(var(--fg) / 0.8); } }

  /* ───── SATU gelembung kaca cembung: indikator aktif yang meluncur di antara menu ───── */
  .dock-lens {
    --dx: 0px;
    position: absolute; inset: 0 auto 0 0; width: 33.3334%; z-index: 0; pointer-events: none;
    transform: translate3d(calc(var(--i) * 100% + var(--dx)), 0, 0);
    transition: transform .65s var(--spring, cubic-bezier(.34, 1.56, .64, 1)), opacity .25s ease;
    will-change: transform;
  }
  .dock-lens[data-hidden] { opacity: 0; }
  .dock-lens > span {
    position: absolute; inset: 1px 3px; border-radius: 9999px; overflow: hidden;
    -webkit-backdrop-filter: brightness(1.28) saturate(1.2); backdrop-filter: brightness(1.28) saturate(1.2);
    background:
      radial-gradient(75% 55% at 50% 0%, rgb(255 255 255 / 0.42), transparent 75%),
      radial-gradient(70% 50% at 50% 112%, rgb(255 255 255 / 0.3), transparent 72%),
      linear-gradient(180deg, rgb(255 255 255 / 0.2), rgb(255 255 255 / 0.05) 52%, rgb(255 255 255 / 0.15)),
      rgb(255 255 255 / 0.1);
    box-shadow:
      inset 0 0 0 1px rgb(255 255 255 / 0.42),
      inset 0 2px 2px rgb(255 255 255 / 0.8),
      inset 0 -4px 8px -2px rgb(255 255 255 / 0.28),
      inset 0 0 18px rgb(255 255 255 / 0.14),
      0 10px 20px -8px rgb(0 0 0 / 0.6),
      0 2px 5px rgb(0 0 0 / 0.28);
    transition: transform .55s var(--spring, cubic-bezier(.34, 1.56, .64, 1));
    animation: dock-squish .75s var(--spring, cubic-bezier(.34, 1.56, .64, 1));
  }
  /* Highlight putih melengkung di bagian atas gelembung (kesan kaca cembung). */
  .dock-lens > span::before {
    content: ''; position: absolute; left: 14%; right: 14%; top: 3px; height: 40%; border-radius: 9999px; pointer-events: none;
    background: linear-gradient(180deg, rgb(255 255 255 / 0.75), rgb(255 255 255 / 0.08) 85%, rgb(255 255 255 / 0));
  }
  /* Pantulan cahaya tipis di dasar gelembung. */
  .dock-lens > span::after {
    content: ''; position: absolute; left: 24%; right: 24%; bottom: 3px; height: 18%; border-radius: 9999px; pointer-events: none;
    background: linear-gradient(0deg, rgb(255 255 255 / 0.4), rgb(255 255 255 / 0));
  }
  html[data-theme='light'] .dock-lens > span {
    -webkit-backdrop-filter: none; backdrop-filter: none;
    background:
      radial-gradient(75% 55% at 50% 0%, #fff, transparent 78%),
      radial-gradient(70% 50% at 50% 112%, rgb(255 255 255 / 0.9), transparent 72%),
      linear-gradient(180deg, rgb(255 255 255 / 0.96), rgb(255 255 255 / 0.55) 55%, rgb(255 255 255 / 0.8)),
      rgb(255 255 255 / 0.5);
    box-shadow:
      inset 0 0 0 1px rgb(0 0 0 / 0.07),
      inset 0 2px 2px #fff,
      inset 0 -6px 10px -4px rgb(0 0 0 / 0.1),
      inset 0 0 14px rgb(0 0 0 / 0.03),
      0 8px 16px -6px rgb(0 0 0 / 0.32),
      0 1px 3px rgb(0 0 0 / 0.14);
  }
  html[data-theme='light'] .dock-lens > span::after { background: linear-gradient(0deg, #fff, rgb(255 255 255 / 0)); }
  /* Kilatan cahaya yang menyapu gelembung setiap berpindah menu. */
  .dock-glint {
    position: absolute; inset: 0; pointer-events: none; opacity: 0;
    background: linear-gradient(105deg, transparent 34%, rgb(255 255 255 / 0.7) 50%, transparent 66%);
    animation: dock-glint .9s .08s ease-out;
  }
  .dock[data-dragging] .dock-lens { transition: none; }
  .dock[data-dragging] .dock-lens > span { transform: scale(1.1, 1.06); }
  .dock[data-press-lens] .dock-lens > span { transform: scale(1.08); }
  @keyframes dock-squish { 0% { transform: scale(1.16, 0.88); } 100% { transform: scale(1, 1); } }
  @keyframes dock-glint { 0% { opacity: 0; transform: translateX(-120%); } 25% { opacity: 1; } 100% { opacity: 0; transform: translateX(120%); } }

  /* Hormati preferensi gerak: tanpa animasi, perubahan tetap instan. */
  @media (prefers-reduced-motion: reduce) {
    html:not([data-motion='on']) .dock, html:not([data-motion='on']) .dock * { animation: none !important; transition-duration: .01ms !important; }
  }
  html[data-motion='off'] .dock, html[data-motion='off'] .dock * { animation: none !important; transition-duration: .01ms !important; }
`;

const reducedMotion = () => {
  const m = document.documentElement.dataset.motion;
  return m === 'off' || (m !== 'on' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const capture = (el: HTMLElement, id: number) => {
  try {
    el.setPointerCapture(id);
  } catch {
    /* pointer sudah tidak aktif */
  }
};

export default function BottomNav() {
  const path = usePathname();
  const router = useRouter();

  const routeIdx = NAV.findIndex((n) => isActive(path, n.href));
  const active = routeIdx; // -1 = halaman di luar dock (mis. Pengaturan)
  const [preview, setPreview] = useState<number | null>(null);
  const [pressed, setPressed] = useState<number | null>(null); // item yang sedang disentuh (efek gelembung membesar)
  const [pending, setPending] = useState<number | null>(null); // tujuan yang baru diketuk: gelembung langsung bergerak tanpa menunggu rute
  const base = pending ?? active; // posisi dasar gelembung (saat digeser, offset jari ditambahkan lewat --dx)
  const shown = preview ?? base;
  useEffect(() => setPending(null), [path]);

  const dockRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const suppress = useRef(false); // abaikan klik yang menyusul setelah geser
  const g = useRef({ id: -1, x: 0, y: 0, engaged: false, w: 1, t: 0, lx: 0, lt: 0, v: 0 });

  const endSuppress = () => setTimeout(() => (suppress.current = false), 60);

  const goTo = (i: number) => {
    const href = ITEMS[i].href;
    if (!isActive(path, href)) {
      setPending(i);
      router.push(href);
    }
    if (typeof navigator.vibrate === 'function') navigator.vibrate(8);
  };

  /* Pantulan cahaya: posisi jari/kursor disimpan sebagai variabel CSS (tanpa re-render). */
  const light = (e: RPointerEvent<HTMLDivElement>) => {
    const el = dockRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  const lit = (on: boolean) => (on ? dockRef.current?.setAttribute('data-lit', '') : dockRef.current?.removeAttribute('data-lit'));
  const release = () => {
    setPressed(null);
    lit(false);
  };

  const setDx = (px: number) => lensRef.current?.style.setProperty('--dx', `${px}px`);
  const resetDrag = () => {
    dockRef.current?.removeAttribute('data-dragging');
    setDx(0);
    setPreview(null);
  };

  /* ───────── Gesture dock ───────── */
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const hit = (e.target as HTMLElement).closest('[data-i]')?.getAttribute('data-i');
    setPressed(hit != null ? Number(hit) : null);
    light(e);
    lit(true);
    if (active < 0) return;
    const w = (navRef.current?.getBoundingClientRect().width ?? 0) / N;
    Object.assign(g.current, { id: e.pointerId, x: e.clientX, y: e.clientY, engaged: false, w: w || 1, lx: e.clientX, lt: e.timeStamp, v: 0 });
  };

  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    light(e);
    const s = g.current;
    if (e.pointerId !== s.id) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.engaged) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) > Math.abs(dx)) {
        s.id = -1; // gerak vertikal: serahkan ke scroll halaman
        release();
        return;
      }
      if (Math.abs(dx) < SLOP || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      s.engaged = true;
      capture(e.currentTarget, e.pointerId);
      dockRef.current?.setAttribute('data-dragging', '');
    }
    const dt = e.timeStamp - s.lt;
    if (dt > 0) s.v = (e.clientX - s.lx) / dt; // px/ms
    s.lx = e.clientX;
    s.lt = e.timeStamp;

    let eff = dx - Math.sign(dx) * SLOP;
    const lo = -active * s.w;
    const hi = (N - 1 - active) * s.w;
    if (eff < lo) eff = lo + (eff - lo) * 0.25; // karet di ujung dock
    if (eff > hi) eff = hi + (eff - hi) * 0.25;
    if (!reducedMotion()) setDx(eff); // gelembung mengikuti jari
    const p = clamp(Math.round(active + eff / s.w), 0, N - 1);
    setPreview((cur) => (cur === p ? cur : p));
  };

  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const s = g.current;
    if (e.pointerType !== 'mouse') release();
    else setPressed(null);
    if (e.pointerId !== s.id) return;
    s.id = -1;
    if (!s.engaged) return;
    s.engaged = false;
    suppress.current = true;
    endSuppress();
    const raw = (e.clientX - s.x - Math.sign(e.clientX - s.x) * SLOP) / s.w;
    const flick = Math.abs(s.v) > 0.5 && Math.abs(raw) > 0.15;
    const steps = Math.abs(raw) >= 0.35 ? Math.sign(raw) * Math.max(1, Math.round(Math.abs(raw))) : flick ? Math.sign(s.v) : 0;
    const target = clamp(active + steps, 0, N - 1);
    resetDrag();
    if (target !== active) goTo(target);
  };

  const onCancel = (e: RPointerEvent<HTMLDivElement>) => {
    release();
    if (e.pointerId !== g.current.id) return;
    g.current.id = -1;
    g.current.engaged = false;
    resetDrag();
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+0.5rem)] z-40 flex justify-center md:hidden">
      <style dangerouslySetInnerHTML={{ __html: DOCK_CSS }} />

      <div
        ref={dockRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') {
            light(e);
            lit(true);
          }
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') release();
        }}
        data-press-lens={pressed !== null && pressed === shown ? '' : undefined}
        onDragStart={(e) => e.preventDefault()}
        onClickCapture={(e) => {
          if (suppress.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        className="dock pointer-events-auto flex h-16 w-[19.5rem] max-w-[calc(100vw-1.5rem)] items-center rounded-full p-1.5"
      >
        <span aria-hidden="true" className="dock-glow" />
        <nav aria-label="Navigasi utama" ref={navRef} className="relative h-full min-w-0 flex-1">
          <div ref={lensRef} aria-hidden="true" className="dock-lens" data-hidden={base < 0 || undefined} style={{ '--i': Math.max(base, 0) } as CSSProperties}>
            {/* key = menu aktif: squish + kilatan cahaya diputar ulang setiap gelembung berpindah */}
            <span key={base}>
              <i className="dock-glint" />
            </span>
          </div>
          <ul className="relative z-10 grid h-full grid-cols-3">
            {ITEMS.map(({ href, label, Icon }, i) => {
              const on = shown === i;
              const cls = `dock-item relative flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-medium leading-none`;
              const inner = (
                <>
                  <Icon size={22} strokeWidth={on ? 2.1 : 1.9} aria-hidden="true" className="dock-icon" />
                  <span className="dock-label max-w-full truncate">{label}</span>
                </>
              );
              return (
                <li key={label} className="min-w-0">
                  <Link href={href} draggable={false} onClick={() => !isActive(path, href) && setPending(i)} data-i={i} data-on={on || undefined} data-pressed={pressed === i || undefined} aria-current={active === i ? 'page' : undefined} className={cls}>
                    {inner}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}
