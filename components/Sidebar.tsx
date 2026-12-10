'use client';
import { Clock, Home, Library, Search, Settings } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAod } from '@/stores/aod';
import { Wordmark } from './Logo';

export const NAV = [
  { href: '/', label: 'Beranda', Icon: Home },
  { href: '/cari', label: 'Cari', Icon: Search },
  { href: '/pustaka', label: 'Pustaka', Icon: Library },
];

export function isActive(path: string, href: string) {
  return href === '/' ? path === '/' : path.startsWith(href);
}

export default function Sidebar() {
  const path = usePathname();
  const items = [...NAV, { href: '/pengaturan', label: 'Pengaturan', Icon: Settings }];
  return (
    <aside className="fixed inset-y-3 left-3 z-30 w-56 flex-col glass-strong hidden rounded-3xl px-3 py-5 md:flex">
      <Link href="/" className="mb-6 px-3" aria-label="CupTune, ke Beranda">
        <Wordmark />
      </Link>
      <nav aria-label="Navigasi utama" className="flex flex-col gap-1">
        {items.map(({ href, label, Icon }) => {
          const on = isActive(path, href);
          return (
            <Link key={href} href={href} aria-current={on ? 'page' : undefined} className={`side-item flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium ${on ? '' : 'text-muted'}`}>
              <Icon size={20} aria-hidden="true" /> {label}
            </Link>
          );
        })}
        <button onClick={() => useAod.getState().setOpen(true)} className="side-item flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm font-medium text-muted">
          <Clock size={20} aria-hidden="true" /> AOD
        </button>
      </nav>
      <div className="glass mt-auto rounded-2xl p-3 text-xs leading-relaxed text-muted">
        <p className="mb-1 font-medium text-fg">Pintasan</p>
        <p>Spasi putar/jeda</p>
        <p>← → geser 5 dtk</p>
        <p>Shift + ← → lagu</p>
        <p>M bisu · S acak · R ulang</p>
        <p>A buka/tutup AOD</p>
      </div>
    </aside>
  );
}
