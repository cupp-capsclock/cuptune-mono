'use client';
import { Maximize, Minimize, Moon, Pause, Play, SkipBack, SkipForward, SlidersHorizontal, Smartphone, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { fmtTime } from '@/lib/format';
import { thumbOf } from '@/lib/tracks';
import type { Track } from '@/lib/types';
import { useAod } from '@/stores/aod';
import type { AodColor, AodLayout, AodPrefs, ClockStyle } from '@/stores/aod';
import { usePlayer } from '@/stores/player';
import { useProgress } from '@/stores/progress';
import { toast } from '@/stores/toast';

/** Dipasang di AppShell. Saat tertutup tidak ada efek, timer, maupun listener yang berjalan. */
export default function AodMode() {
  const open = useAod((s) => s.open);
  return open ? <AodScreen /> : null;
}

const IDLE_MS = 12000;

const LAYOUTS: { id: AodLayout; label: string; hint: string }[] = [
  { id: 'minimal', label: 'Minimal Clock', hint: 'Jam dan tanggal' },
  { id: 'music', label: 'Music AOD', hint: 'Jam dan info lagu' },
  { id: 'album', label: 'Album AOD', hint: 'Sampul sebagai fokus' },
  { id: 'aurora', label: 'Aurora AOD', hint: 'Latar aurora bergerak' },
  { id: 'glass', label: 'Minimal Glass', hint: 'Kartu kaca transparan' },
];
const STYLES: { id: ClockStyle; label: string }[] = [
  { id: 'thin', label: 'Tipis' },
  { id: 'bold', label: 'Tebal' },
  { id: 'mono', label: 'Mono' },
  { id: 'serif', label: 'Serif' },
];
const COLORS: { id: AodColor; label: string; rgb: string }[] = [
  { id: 'cover', label: 'Ikuti sampul (abu-abu)', rgb: 'var(--cover)' },
  { id: 'white', label: 'Putih', rgb: '255 255 255' },
  { id: 'silver', label: 'Perak', rgb: '200 200 200' },
  { id: 'gray', label: 'Abu-abu', rgb: '140 140 140' },
];

function clockFont(style: ClockStyle): CSSProperties {
  switch (style) {
    case 'bold':
      return { fontWeight: 700, letterSpacing: '-0.03em' };
    case 'mono':
      return { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontWeight: 300, letterSpacing: '-0.04em' };
    case 'serif':
      return { fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 400, letterSpacing: '-0.02em' };
    default:
      return { fontWeight: 200, letterSpacing: '-0.04em' };
  }
}

type WakeState = 'off' | 'on' | 'denied' | 'unsupported';

function AodScreen() {
  const p = useAod();
  const track = usePlayer((s) => s.queue[s.index]) as Track | undefined;

  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wasDimmed = useRef(false);
  const lockRef = useRef<WakeLockSentinel | null>(null);

  const [now, setNow] = useState(() => new Date());
  const [visible, setVisible] = useState(true);
  const [dimmed, setDimmed] = useState(false);
  const [panel, setPanel] = useState(false);
  const [fs, setFs] = useState(false);
  const [wake, setWake] = useState<WakeState>('off');

  const canFs = typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function';
  const canWake = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  // ── Buka: tutup panel lain, kunci scroll, fokus ke tombol tutup, kembalikan fokus saat ditutup.
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const player = usePlayer.getState();
    player.setExpanded(false);
    player.setQueueOpen(false);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      prevFocus?.focus?.();
    };
  }, []);

  const close = useCallback(() => useAod.getState().setOpen(false), []);

  // ── Escape menutup panel kustomisasi dulu, baru AOD.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.fullscreenElement) return; // Escape dipakai browser untuk keluar layar penuh
      e.stopPropagation();
      if (panel) setPanel(false);
      else close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [panel, close]);

  // ── Page Visibility: hentikan animasi dan jam saat tab tidak terlihat.
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === 'visible');
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // ── Jam: berdetak per detik hanya jika detik tampil dan layar tidak redup; selain itu tepat di pergantian menit.
  const ticking = p.showSeconds && !dimmed;
  useEffect(() => {
    if (!visible) return;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      const d = new Date();
      setNow(d);
      const wait = ticking ? 1000 - d.getMilliseconds() : 60000 - (d.getSeconds() * 1000 + d.getMilliseconds());
      t = setTimeout(tick, wait + 15);
    };
    tick();
    return () => clearTimeout(t);
  }, [visible, ticking]);

  // ── Redup otomatis saat tidak ada interaksi.
  const arm = useCallback(() => {
    clearTimeout(idleTimer.current);
    setDimmed(false);
    if (p.autoDim && !panel) idleTimer.current = setTimeout(() => setDimmed(true), IDLE_MS);
  }, [p.autoDim, panel]);
  useEffect(() => {
    arm();
    return () => clearTimeout(idleTimer.current);
  }, [arm]);

  // ── Layar penuh (Fullscreen API) dengan fallback: tombol disembunyikan jika tidak didukung.
  useEffect(() => {
    const onFs = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const toggleFs = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else rootRef.current?.requestFullscreen().catch(() => toast('Browser menolak mode layar penuh', 'err'));
  };

  // ── Screen Wake Lock: hanya jika didukung, dan hanya setelah pengguna membuka AOD / menyalakan tombolnya.
  const acquire = useCallback(async () => {
    if (!canWake) return setWake('unsupported');
    if (lockRef.current || document.visibilityState !== 'visible') return;
    try {
      const l = await navigator.wakeLock.request('screen');
      lockRef.current = l;
      setWake('on');
      l.addEventListener('release', () => {
        if (lockRef.current === l) {
          lockRef.current = null;
          setWake((s) => (s === 'on' ? 'off' : s));
        }
      });
    } catch {
      setWake('denied'); // mis. mode hemat daya
    }
  }, [canWake]);
  const release = useCallback(() => {
    const l = lockRef.current;
    lockRef.current = null;
    if (l) void l.release().catch(() => undefined);
    setWake((s) => (s === 'unsupported' ? s : 'off'));
  }, []);

  useEffect(() => {
    if (!canWake) {
      setWake('unsupported');
      return;
    }
    if (!p.wakeLock) {
      release();
      return;
    }
    void acquire();
    const onVis = () => document.visibilityState === 'visible' && void acquire(); // lock dilepas browser saat tab tersembunyi
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [canWake, p.wakeLock, acquire, release]);
  useEffect(() => () => release(), [release]);

  const toggleWake = () => {
    if (!canWake) return toast('Browser ini tidak mendukung Wake Lock. Layar bisa mati sesuai pengaturan perangkat.', 'err');
    p.update({ wakeLock: !p.wakeLock });
  };

  // ── Turunan tampilan.
  const fg = useMemo(() => COLORS.find((c) => c.id === p.color)?.rgb ?? 'var(--cover)', [p.color]);
  const time = useMemo(() => {
    const h = now.getHours();
    const hh = p.hour24 ? String(h).padStart(2, '0') : String(((h + 11) % 12) + 1);
    return { hh, mm: String(now.getMinutes()).padStart(2, '0'), ss: String(now.getSeconds()).padStart(2, '0'), ampm: h >= 12 ? 'PM' : 'AM' };
  }, [now, p.hour24]);
  const dateText = useMemo(() => now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), [now]);

  // Perlindungan burn-in OLED: konten bergeser sedikit tiap menit saat redup.
  const m = now.getMinutes();
  const shift = dimmed ? { x: ((m * 7) % 13) - 6, y: ((m * 11) % 13) - 6 } : { x: 0, y: 0 };

  const art = track ? thumbOf(track, 'high') : undefined;
  const L = p.layout;
  const clock = <Clock time={time} p={p} big={L === 'minimal' || L === 'aurora'} small={L === 'album'} />;
  const date = p.showDate ? <p className="mt-2 text-[clamp(0.9rem,2.6vw,1.4rem)] font-light capitalize opacity-80">{dateText}</p> : null;
  const info = p.showTrack ? <TrackInfo track={track} center={L !== 'music'} /> : null;
  const prog = p.showProgress && track ? <ProgressBar /> : null;
  const ctrl = p.showControls && track ? <Controls /> : null;
  const notif = p.showNotif ? <Notif wake={wake} wakeOn={p.wakeLock} /> : null;
  const artBox = p.showArt && track ? <Art src={art} title={track.title} size={L === 'album' ? 'min(72vw, 46dvh)' : 'clamp(64px, 14vw, 96px)'} big={L === 'album'} /> : null;

  let body: ReactNode;
  if (L === 'minimal') {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        {clock}
        {date}
      </div>
    );
  } else if (L === 'album') {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <div>
          {clock}
          {date}
        </div>
        {artBox}
        {info}
        <div className="w-full max-w-md space-y-3">
          {prog}
          {ctrl}
        </div>
      </div>
    );
  } else if (L === 'glass') {
    body = (
      <div className="flex flex-1 items-center justify-center">
        <div className="aod-glass w-full max-w-md rounded-[2rem] p-6 text-center">
          {clock}
          {date}
          {(p.showTrack || p.showArt) && track && (
            <div className="mt-6 flex items-center gap-4 text-left">
              {artBox}
              <div className="min-w-0 flex-1">{info}</div>
            </div>
          )}
          <div className="mt-5 space-y-3">
            {prog}
            {ctrl}
          </div>
        </div>
      </div>
    );
  } else if (L === 'aurora') {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <div>
          {clock}
          {date}
        </div>
        {info}
        <div className="w-full max-w-md space-y-3">
          {prog}
          {ctrl}
        </div>
      </div>
    );
  } else {
    // music
    body = (
      <div className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          {clock}
          {date}
        </div>
        <div className="mx-auto w-full max-w-lg space-y-4 pb-2">
          {(p.showTrack || p.showArt) && track && (
            <div className="flex items-center gap-4">
              {artBox}
              <div className="min-w-0 flex-1">{info}</div>
            </div>
          )}
          {prog}
          {ctrl}
        </div>
      </div>
    );
  }

  const barBtn = 'aod-btn h-11 w-11 bg-white/10 text-white hover:bg-white/20';
  const wakeLabel = wake === 'unsupported' ? 'Wake Lock tidak didukung browser ini' : p.wakeLock ? 'Matikan Wake Lock (jaga layar menyala)' : 'Nyalakan Wake Lock (jaga layar menyala)';

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="CupTune AOD, tampilan jam dan musik"
      className={`aod-root fixed inset-0 z-[95] flex flex-col overflow-hidden bg-black text-white ${!visible || dimmed ? 'aod-paused' : ''}`}
      style={{ '--aod': fg } as CSSProperties}
      onPointerDownCapture={() => {
        wasDimmed.current = dimmed;
      }}
      onClickCapture={(e) => {
        // Sentuhan pertama saat redup hanya membangunkan layar, tidak menekan tombol di bawahnya.
        if (wasDimmed.current) {
          e.stopPropagation();
          e.preventDefault();
          wasDimmed.current = false;
        }
      }}
      onPointerDown={arm}
      onPointerMove={arm}
      onKeyDown={() => {
        wasDimmed.current = false; // aktivasi lewat keyboard tidak boleh tertelan
        arm();
      }}
    >
      <Background layout={L} art={art} />

      {/* Bilah atas */}
      <div className="relative z-10 flex items-center justify-between px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
        <button ref={closeRef} onClick={close} className={barBtn} aria-label="Tutup AOD">
          <X size={22} aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2">
          <button onClick={toggleWake} className={`${barBtn} ${wake === 'on' ? '!bg-white/25' : ''}`} aria-pressed={wake === 'on'} aria-label={wakeLabel} title={wakeLabel}>
            <Smartphone size={20} aria-hidden="true" />
          </button>
          <button onClick={() => setDimmed(true)} className={barBtn} aria-label="Redupkan layar sekarang" title="Redupkan sekarang">
            <Moon size={20} aria-hidden="true" />
          </button>
          {canFs && (
            <button onClick={toggleFs} className={barBtn} aria-pressed={fs} aria-label={fs ? 'Keluar dari layar penuh' : 'Layar penuh'} title={fs ? 'Keluar dari layar penuh' : 'Layar penuh'}>
              {fs ? <Minimize size={20} aria-hidden="true" /> : <Maximize size={20} aria-hidden="true" />}
            </button>
          )}
          <button onClick={() => setPanel((v) => !v)} className={`${barBtn} ${panel ? '!bg-white/25' : ''}`} aria-expanded={panel} aria-controls="aod-panel" aria-label="Kustomisasi AOD">
            <SlidersHorizontal size={20} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Konten */}
      <main
        className="relative z-10 flex flex-1 flex-col px-6 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-2 transition-transform duration-[1800ms] ease-out"
        style={{ transform: `translate3d(${shift.x}px, ${shift.y}px, 0)`, color: 'rgb(var(--aod))' }}
      >
        {body}
        {notif && <div className="mx-auto mt-4 w-full max-w-lg">{notif}</div>}
      </main>

      {/* Efek meredup: lapisan hitam, bukan filter, agar murah di GPU */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 bg-black transition-opacity duration-[1500ms]" style={{ opacity: dimmed ? 1 - p.dimLevel : 0 }} />

      {panel && <Panel p={p} onClose={() => setPanel(false)} canFs={canFs} fs={fs} toggleFs={toggleFs} wake={wake} toggleWake={toggleWake} />}
    </div>
  );
}

/* ─────────────────────────── Bagian-bagian ─────────────────────────── */

function Background({ layout, art }: { layout: AodLayout; art?: string }) {
  if (layout === 'aurora') {
    return (
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
        <div className="aod-blob aod-blob-a" />
        <div className="aod-blob aod-blob-b" />
        <div className="aod-blob aod-blob-c" />
      </div>
    );
  }
  if (layout === 'album' || layout === 'glass') {
    return (
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
        {art && <img src={art} alt="" decoding="async" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-45" style={{ filter: 'blur(48px) grayscale(1) brightness(0.8)' }} />}
        <div className="absolute inset-0" style={{ background: 'radial-gradient(90% 70% at 50% 0%, rgb(var(--cover) / 0.35), transparent 70%), linear-gradient(to bottom, transparent 40%, rgb(0 0 0 / 0.75))' }} />
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="absolute inset-0" style={{ background: 'radial-gradient(80% 60% at 50% 30%, rgb(var(--cover) / 0.2), transparent 70%)' }} />
  );
}

function Clock({ time, p, big, small }: { time: { hh: string; mm: string; ss: string; ampm: string }; p: AodPrefs; big: boolean; small: boolean }) {
  const size = small ? 'clamp(2.5rem, 12vw, 4.5rem)' : big ? 'clamp(4.5rem, min(26vw, 34dvh), 12rem)' : 'clamp(3.5rem, min(22vw, 28dvh), 9rem)';
  return (
    <div role="timer" aria-label={`${time.hh}.${time.mm}`} className="flex items-baseline justify-center leading-none tabular-nums" style={{ fontSize: size, ...clockFont(p.clockStyle) }}>
      <span>{time.hh}</span>
      <span aria-hidden="true" className="mx-[0.06em] opacity-70">:</span>
      <span>{time.mm}</span>
      {p.showSeconds && <span className="ml-[0.15em] text-[0.32em] opacity-60">{time.ss}</span>}
      {!p.hour24 && <span className="ml-[0.2em] text-[0.22em] font-medium opacity-60">{time.ampm}</span>}
    </div>
  );
}

function TrackInfo({ track, center }: { track?: Track; center: boolean }) {
  if (!track) {
    return (
      <div className={center ? 'text-center' : ''}>
        <p className="text-base font-medium opacity-90">Belum ada lagu diputar</p>
        <p className="mt-0.5 text-sm opacity-60">Putar lagu dari CupTune, informasinya muncul di sini.</p>
      </div>
    );
  }
  return (
    <div className={`min-w-0 ${center ? 'text-center' : ''}`}>
      <p className="truncate text-[clamp(1.05rem,3.4vw,1.6rem)] font-semibold leading-tight">{track.title}</p>
      <p className="mt-0.5 truncate text-[clamp(0.85rem,2.6vw,1.1rem)] opacity-70">{track.artist}</p>
    </div>
  );
}

function Art({ src, title, size, big }: { src?: string; title: string; size: string; big: boolean }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return (
    <span
      className={`relative block shrink-0 overflow-hidden bg-white/10 ring-1 ring-white/15 ${big ? 'rounded-[2rem]' : 'rounded-2xl'}`}
      style={{ width: size, height: size, boxShadow: big ? '0 30px 80px -24px rgb(var(--cover) / 0.7)' : undefined }}
    >
      {src && !bad ? <img src={src} alt={`Sampul ${title}`} decoding="async" draggable={false} onError={() => setBad(true)} className="h-full w-full object-cover" /> : <span aria-hidden="true" className="block h-full w-full" style={{ background: 'linear-gradient(145deg, rgb(var(--cover)), rgb(var(--cover2)))' }} />}
    </span>
  );
}

function ProgressBar() {
  const position = useProgress((s) => s.position);
  const duration = useProgress((s) => s.duration);
  const pct = duration > 0 ? Math.min(100, Math.max(0, (position / duration) * 100)) : 0;
  return (
    <div>
      <div role="progressbar" aria-label="Progres lagu" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(position)} aria-valuetext={`${fmtTime(position)} dari ${fmtTime(duration)}`} className="h-1 w-full overflow-hidden rounded-full bg-white/20">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'rgb(var(--aod))' }} />
      </div>
      <div className="mt-1.5 flex justify-between text-xs tabular-nums opacity-60">
        <span>{fmtTime(position)}</span>
        <span>{duration > 0 ? fmtTime(duration) : '--:--'}</span>
      </div>
    </div>
  );
}

function Controls() {
  const status = usePlayer((s) => s.status);
  const playing = status === 'playing' || status === 'loading';
  const b = 'aod-btn h-12 w-12 text-white hover:bg-white/10';
  return (
    <div className="flex items-center justify-center gap-5">
      <button className={b} onClick={() => usePlayer.getState().prev()} aria-label="Lagu sebelumnya">
        <SkipBack size={24} aria-hidden="true" />
      </button>
      <button className="aod-btn h-14 w-14 text-black" style={{ background: 'rgb(var(--aod))' }} onClick={() => usePlayer.getState().toggle()} aria-label={playing ? 'Jeda' : 'Putar'}>
        {playing ? <Pause size={26} aria-hidden="true" /> : <Play size={26} className="translate-x-[1px]" aria-hidden="true" />}
      </button>
      <button className={b} onClick={() => usePlayer.getState().next()} aria-label="Lagu berikutnya">
        <SkipForward size={24} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Area notifikasi minimalis: hanya informasi nyata dari pemutar (tidak ada notifikasi buatan). */
function Notif({ wake, wakeOn }: { wake: WakeState; wakeOn: boolean }) {
  const status = usePlayer((s) => s.status);
  const error = usePlayer((s) => s.error);
  const nextTrack = usePlayer((s) => s.queue[s.index + 1]) as Track | undefined;
  const lines: string[] = [];
  if (status === 'error' && error) lines.push(error);
  else if (status === 'loading') lines.push('Memuat lagu…');
  if (nextTrack) lines.push(`Berikutnya: ${nextTrack.title} · ${nextTrack.artist}`);
  if (wake === 'unsupported') lines.push('Wake Lock tidak didukung: layar bisa mati sesuai pengaturan perangkat');
  else if (wake === 'denied' && wakeOn) lines.push('Layar tidak bisa dijaga menyala (mis. mode hemat daya)');
  if (lines.length === 0) return null;
  return (
    <div aria-live="polite" className="space-y-0.5 text-center text-xs opacity-70">
      {lines.slice(0, 2).map((l) => (
        <p key={l} className="truncate">
          {l}
        </p>
      ))}
    </div>
  );
}

/* ─────────────────────────── Panel kustomisasi ─────────────────────────── */

function Panel({ p, onClose, canFs, fs, toggleFs, wake, toggleWake }: { p: AodPrefs & { update: (v: Partial<AodPrefs>) => void; reset: () => void }; onClose: () => void; canFs: boolean; fs: boolean; toggleFs: () => void; wake: WakeState; toggleWake: () => void }) {
  const toggles: { k: keyof AodPrefs; label: string }[] = [
    { k: 'hour24', label: 'Format 24 jam' },
    { k: 'showSeconds', label: 'Tampilkan detik' },
    { k: 'showDate', label: 'Tanggal dan hari' },
    { k: 'showTrack', label: 'Judul dan artis' },
    { k: 'showArt', label: 'Sampul album' },
    { k: 'showControls', label: 'Kontrol pemutaran' },
    { k: 'showProgress', label: 'Indikator progres' },
    { k: 'showNotif', label: 'Area notifikasi' },
    { k: 'autoDim', label: 'Redup otomatis saat diam' },
  ];
  const chip = (on: boolean) => `rounded-xl border px-3 py-2 text-sm transition-colors ${on ? 'border-white bg-white text-black' : 'border-white/20 bg-white/5 text-white hover:bg-white/10'}`;
  return (
    <div id="aod-panel" role="region" aria-label="Kustomisasi AOD" className="absolute inset-x-0 bottom-0 z-30 max-h-[78dvh] overflow-y-auto rounded-t-3xl border-t border-white/15 bg-neutral-950/95 px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-4 text-white shadow-2xl">
      <div className="mx-auto max-w-lg">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Kustomisasi AOD</h2>
          <button onClick={onClose} className="aod-btn h-9 w-9 bg-white/10" aria-label="Tutup panel kustomisasi">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <fieldset className="mb-4">
          <legend className="mb-2 text-xs uppercase tracking-wide opacity-60">Layout</legend>
          <div className="grid grid-cols-2 gap-2">
            {LAYOUTS.map((l) => (
              <button key={l.id} onClick={() => p.update({ layout: l.id })} aria-pressed={p.layout === l.id} className={`${chip(p.layout === l.id)} text-left`}>
                <span className="block font-medium">{l.label}</span>
                <span className="block text-xs opacity-70">{l.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="mb-4">
          <legend className="mb-2 text-xs uppercase tracking-wide opacity-60">Gaya jam</legend>
          <div className="flex flex-wrap gap-2">
            {STYLES.map((s) => (
              <button key={s.id} onClick={() => p.update({ clockStyle: s.id })} aria-pressed={p.clockStyle === s.id} className={chip(p.clockStyle === s.id)}>
                {s.label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="mb-4">
          <legend className="mb-2 text-xs uppercase tracking-wide opacity-60">Warna</legend>
          <div role="radiogroup" aria-label="Warna AOD" className="flex gap-3">
            {COLORS.map((c) => (
              <button key={c.id} role="radio" aria-checked={p.color === c.id} aria-label={c.label} title={c.label} onClick={() => p.update({ color: c.id })} className={`h-10 w-10 rounded-full border-2 ${p.color === c.id ? 'border-white' : 'border-transparent'}`} style={{ background: c.id === 'cover' ? 'linear-gradient(135deg, rgb(var(--cover)), rgb(var(--cover2)))' : `rgb(${c.rgb})` }} />
            ))}
          </div>
        </fieldset>

        <fieldset className="mb-4">
          <legend className="mb-2 text-xs uppercase tracking-wide opacity-60">Elemen yang ditampilkan</legend>
          <div className="space-y-1">
            {toggles.map((t) => (
              <label key={t.k} className="flex min-h-11 cursor-pointer items-center justify-between rounded-xl px-2 text-sm hover:bg-white/5">
                <span>{t.label}</span>
                <input type="checkbox" role="switch" checked={p[t.k] as boolean} onChange={(e) => p.update({ [t.k]: e.target.checked } as Partial<AodPrefs>)} className="h-5 w-5 accent-white" />
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mb-4">
          <label htmlFor="aod-dim" className="mb-1 flex justify-between text-sm">
            <span>Kecerahan saat redup</span>
            <span className="tabular-nums opacity-70">{Math.round(p.dimLevel * 100)}%</span>
          </label>
          <input id="aod-dim" type="range" min={15} max={80} step={5} value={Math.round(p.dimLevel * 100)} onChange={(e) => p.update({ dimLevel: Number(e.target.value) / 100 })} className="w-full accent-white" />
        </div>

        <div className="space-y-1 border-t border-white/10 pt-3">
          <label className="flex min-h-11 cursor-pointer items-center justify-between rounded-xl px-2 text-sm hover:bg-white/5">
            <span>
              Jaga layar tetap menyala
              <span className="block text-xs opacity-60">{wake === 'unsupported' ? 'Tidak didukung browser ini' : 'Memakai Screen Wake Lock. Lebih boros baterai.'}</span>
            </span>
            <input type="checkbox" role="switch" checked={p.wakeLock && wake !== 'unsupported'} disabled={wake === 'unsupported'} onChange={toggleWake} className="h-5 w-5 accent-white" />
          </label>
          {canFs && (
            <button onClick={toggleFs} className="flex min-h-11 w-full items-center justify-between rounded-xl px-2 text-left text-sm hover:bg-white/5">
              <span>{fs ? 'Keluar dari layar penuh' : 'Masuk layar penuh'}</span>
              {fs ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}
            </button>
          )}
        </div>

        <button onClick={p.reset} className="mt-3 w-full rounded-xl border border-white/20 py-2.5 text-sm hover:bg-white/10">
          Atur ulang ke bawaan
        </button>
        <p className="mt-3 text-xs leading-relaxed opacity-60">AOD adalah tampilan di dalam browser. Jika perangkat atau browser mematikan layar, tampilan ikut mati; CupTune tidak bisa menjaminnya.</p>
      </div>
    </div>
  );
}
