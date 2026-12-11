'use client';
/* eslint-disable react-hooks/exhaustive-deps */
import { Loader2, Maximize2, Minimize2, Minus, Plus, RotateCcw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClientApiError } from '@/lib/api';
import { bestMatch, clearChoice, guessQuery, loadSaved, saveChoice, searchCandidates, toLyrics } from '@/lib/lyrics';
import type { Candidate, Lyrics } from '@/lib/lyrics';
import { enterFs, exitFs, fsElement, onFsChange } from '@/lib/fullscreen';
import { fmtTime } from '@/lib/format';
import { usePlayer } from '@/stores/player';
import { useProgress } from '@/stores/progress';
import LyricStage from './LyricStage';

type State =
  | { k: 'loading' }
  | { k: 'ok'; lyrics: Lyrics }
  | { k: 'none'; cands: Candidate[] }
  | { k: 'error'; msg: string };

/** Garis progres tipis di dasar layar penuh (non-interaktif). */
function FsProgress() {
  const pct = useProgress((s) => (s.duration > 0 ? Math.min(1, s.position / s.duration) : 0));
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/10">
      <div className="h-full origin-left bg-white/45 transition-transform duration-500 ease-linear" style={{ transform: `scaleX(${pct})` }} />
    </div>
  );
}

export default function LyricsPanel({ onClose }: { onClose: () => void }) {
  const track = usePlayer((s) => s.queue[s.index]);
  const [st, setSt] = useState<State>({ k: 'loading' });
  const [searching, setSearching] = useState(false);
  const [offset, setOffset] = useState(0); // detik; + = lirik lebih cepat
  const [fs, setFs] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const touchY = useRef<{ y: number; top: number } | null>(null);
  const sawFs = useRef(false); // layar penuh benar-benar aktif lewat Fullscreen API

  const lines = st.k === 'ok' ? st.lyrics.synced : null;

  // Muat lirik saat lagu berganti: pilihan tersimpan → pencarian otomatis (hanya jika cocok yakin).
  const tid = track?.id;
  useEffect(() => {
    if (!track) return;
    let off = false;
    setOffset(0);
    setSearching(false);
    const saved = loadSaved(track.id);
    if (saved) {
      setSt({ k: 'ok', lyrics: toLyrics(saved) });
      return;
    }
    setSt({ k: 'loading' });
    const q = guessQuery(track);
    searchCandidates({ title: q.title, artist: q.artist })
      .then((cands) => {
        if (off) return;
        const m = bestMatch(cands, q.title, track.durationSec);
        setSt(m ? { k: 'ok', lyrics: toLyrics(m) } : { k: 'none', cands });
      })
      .catch((e) => !off && setSt({ k: 'error', msg: e instanceof ClientApiError ? e.message : 'Gagal memuat lirik.' }));
    return () => {
      off = true;
    };
  }, [tid]);

  const choose = useCallback(
    (c: Candidate) => {
      if (!track) return;
      saveChoice(track.id, c);
      setSt({ k: 'ok', lyrics: toLyrics(c) });
      setSearching(false);
    },
    [track],
  );

  // ── Layar penuh lirik: Fullscreen API bila ada, overlay CSS sebagai fallback (mis. iPhone Safari) ──
  const openFs = () => {
    void enterFs(); // harus langsung di dalam gesture klik
    setFs(true);
  };
  const closeFs = useCallback(() => {
    setFs(false);
    sawFs.current = false;
    void exitFs();
  }, []);
  useEffect(() => {
    const off = onFsChange(() => {
      if (fsElement()) sawFs.current = true;
      else if (sawFs.current) {
        sawFs.current = false; // keluar lewat gesture sistem / tombol back
        setFs(false);
      }
    });
    return () => {
      off();
      if (sawFs.current) void exitFs();
    };
  }, []);
  useEffect(() => {
    if (!fs) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // jangan ikut menutup panel lirik di belakangnya
      closeFs();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [fs, closeFs]);

  if (!track) return null;

  const plainView = (cls: string) => (
    <div
      ref={box}
      onTouchStart={(e) => (touchY.current = { y: e.touches[0].clientY, top: box.current?.scrollTop ?? 0 })}
      onTouchEnd={(e) => {
        const s = touchY.current;
        touchY.current = null;
        if (!fs && s && s.top <= 0 && (box.current?.scrollTop ?? 0) <= 0 && e.changedTouches[0].clientY - s.y > 90) onClose();
      }}
      className={`no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain whitespace-pre-wrap py-4 text-center font-semibold leading-relaxed text-white/80 ${cls}`}
    >
      {st.k === 'ok' && st.lyrics.plain}
    </div>
  );

  const research = () => {
    clearChoice(track.id);
    setSearching(false);
    setSt({ k: 'loading' });
    const q = guessQuery(track);
    searchCandidates({ title: q.title, artist: q.artist })
      .then((c) => {
        const m = bestMatch(c, q.title, track.durationSec);
        setSt(m ? { k: 'ok', lyrics: toLyrics(m) } : { k: 'none', cands: c });
      })
      .catch(() => setSt({ k: 'error', msg: 'Gagal memuat lirik.' }));
  };

  return (
    <div data-lyrics className="relative order-[-1] flex min-h-0 flex-1 flex-col">
      <div className="mb-1 mt-2 flex items-center justify-between gap-2 text-xs text-muted">
        <span className="truncate">{st.k === 'ok' ? (lines ? 'Sinkron · LRCLIB' : 'Tanpa sinkronisasi · LRCLIB') : 'Lirik'}</span>
        <span className="flex items-center gap-1">
          {lines && (
            <span className="flex items-center rounded-full bg-white/10 px-1" role="group" aria-label="Geser sinkronisasi lirik">
              <button onClick={() => setOffset((o) => Math.round((o - 0.5) * 10) / 10)} aria-label="Lirik lebih lambat 0,5 detik" className="press flex h-8 w-8 items-center justify-center"><Minus size={14} aria-hidden="true" /></button>
              <span className="w-10 text-center tabular-nums">{offset > 0 ? '+' : ''}{offset.toFixed(1)}s</span>
              <button onClick={() => setOffset((o) => Math.round((o + 0.5) * 10) / 10)} aria-label="Lirik lebih cepat 0,5 detik" className="press flex h-8 w-8 items-center justify-center"><Plus size={14} aria-hidden="true" /></button>
            </span>
          )}
          <button onClick={() => setSearching((v) => !v)} aria-label="Cari lirik lain" aria-pressed={searching} className={`press flex h-9 w-9 items-center justify-center rounded-full ${searching ? 'bg-accent text-accent-fg' : 'bg-white/10'}`}>
            <Search size={16} aria-hidden="true" />
          </button>
          {lines && (
            <button onClick={openFs} aria-label="Lirik layar penuh" data-tip="Layar penuh" className="press flex h-9 w-9 items-center justify-center rounded-full bg-white/10">
              <Maximize2 size={16} aria-hidden="true" />
            </button>
          )}
        </span>
      </div>

      {fs ? (
        <div className="min-h-0 flex-1" /> /* panggung lirik sedang tampil di layar penuh (hanya satu instans yang hidup) */
      ) : searching ? (
        <SearchBox key={track.id} initial={guessQuery(track)} onPick={choose} onReset={research} onClose={() => setSearching(false)} />
      ) : st.k === 'loading' ? (
        <div className="flex flex-1 items-center justify-center text-muted" role="status">
          <Loader2 className="animate-spin" size={22} aria-label="Memuat lirik" />
        </div>
      ) : st.k === 'error' ? (
        <Empty title="Lirik tidak dapat dimuat" text={st.msg} action="Cari manual" onAction={() => setSearching(true)} />
      ) : st.k === 'none' ? (
        <Empty
          title="Lirik belum tersedia"
          text={st.cands.length ? 'Tidak ada hasil yang cukup cocok dengan lagu ini, jadi tidak ditampilkan agar tidak salah. Kamu bisa memilih sendiri.' : 'Belum ada lirik untuk lagu ini di LRCLIB.'}
          action="Cari lirik"
          onAction={() => setSearching(true)}
        />
      ) : lines ? (
        <LyricStage lines={lines} offset={offset} onPullClose={onClose} />
      ) : (
        plainView('text-lg')
      )}
      {st.k === 'ok' && !searching && !fs && (
        <p className="mt-1 truncate text-center text-[11px] text-muted">
          {st.lyrics.title} — {st.lyrics.artist}
        </p>
      )}

      {fs &&
        createPortal(
          <div data-lyrics data-noswipe role="dialog" aria-label="Lirik layar penuh" className="fixed inset-0 z-[88] touch-none overflow-hidden bg-black text-white">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_45%_at_50%_0%,rgb(255_255_255/0.06),transparent_70%)]" />
            <button
              onClick={closeFs}
              aria-label="Keluar layar penuh"
              autoFocus
              className="press absolute right-[max(env(safe-area-inset-right),0.75rem)] top-[max(env(safe-area-inset-top),0.75rem)] z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white/70 backdrop-blur-sm transition-colors hover:text-white"
            >
              <Minimize2 size={19} aria-hidden="true" />
            </button>
            <div className="relative flex h-full flex-col px-[max(env(safe-area-inset-left),1.25rem)] py-[max(env(safe-area-inset-top),1rem)] pb-[max(env(safe-area-inset-bottom),1rem)]">
              {lines ? (
                <LyricStage lines={lines} offset={offset} fs />
              ) : st.k === 'ok' ? (
                plainView('text-[clamp(22px,5vw,34px)] mx-auto max-w-3xl')
              ) : st.k === 'loading' ? (
                <div className="flex flex-1 items-center justify-center text-white/60" role="status">
                  <Loader2 className="animate-spin" size={24} aria-label="Memuat lirik" />
                </div>
              ) : (
                <p className="m-auto text-center text-lg text-white/60">{st.k === 'error' ? st.msg : 'Lirik belum tersedia'}</p>
              )}
            </div>
            <FsProgress />
          </div>,
          document.body,
        )}
    </div>
  );
}

function Empty({ title, text, action, onAction }: { title: string; text: string; action: string; onAction: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-lg font-semibold">{title}</p>
      <p className="text-sm text-muted">{text}</p>
      <button onClick={onAction} className="press rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-fg">{action}</button>
    </div>
  );
}

function SearchBox({ initial, onPick, onReset, onClose }: { initial: { title: string; artist: string }; onPick: (c: Candidate) => void; onReset: () => void; onClose: () => void }) {
  const [q, setQ] = useState(`${initial.artist} ${initial.title}`.trim());
  const [res, setRes] = useState<Candidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const run = async () => {
    const query = q.trim();
    if (!query) return;
    setBusy(true);
    setErr('');
    try {
      setRes(await searchCandidates({ q: query }));
    } catch (e) {
      setErr(e instanceof ClientApiError ? e.message : 'Pencarian gagal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-noswipe>
      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void run()}
          placeholder="Judul atau artis"
          aria-label="Cari lirik"
          className="glass-input h-11 min-w-0 flex-1 rounded-full px-4 text-sm"
        />
        <button onClick={() => void run()} disabled={busy} className="press h-11 shrink-0 rounded-full bg-accent px-4 text-sm font-semibold text-accent-fg disabled:opacity-50">
          {busy ? '…' : 'Cari'}
        </button>
        <button onClick={onClose} aria-label="Tutup pencarian lirik" className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {err && <p role="alert" className="text-sm text-muted">{err}</p>}
      <ul className="no-scrollbar min-h-0 flex-1 space-y-1.5 overflow-y-auto">
        {res?.length === 0 && <li className="py-6 text-center text-sm text-muted">Tidak ada hasil.</li>}
        {res?.map((c) => (
          <li key={c.id}>
            <button onClick={() => onPick(c)} className="glass-row justify-between bg-white/5">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{c.title}</span>
                <span className="block truncate text-xs text-muted">{c.artist}{c.duration ? ` · ${fmtTime(c.duration)}` : ''}</span>
              </span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${c.synced ? 'bg-accent text-accent-fg' : 'bg-white/10 text-muted'}`}>{c.synced ? 'Sinkron' : 'Biasa'}</span>
            </button>
          </li>
        ))}
      </ul>
      <button onClick={onReset} className="press flex items-center justify-center gap-2 py-1 text-xs text-muted">
        <RotateCcw size={13} aria-hidden="true" /> Atur ulang ke pencarian otomatis
      </button>
    </div>
  );
}
