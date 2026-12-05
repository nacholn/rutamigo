'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { CalendarDays, Lightbulb, LayoutDashboard, LogOut, MapPin, Mountain, Newspaper, Route, Trophy, Users, UsersRound, type LucideIcon } from 'lucide-react';
import { LogoMark, cn } from '@rutamigo/ui';
import { getSession, isAuthenticated, logout } from '@/lib/auth';

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/', label: 'Panel', icon: LayoutDashboard },
  { href: '/users', label: 'Usuarios', icon: Users },
  { href: '/groups', label: 'Grupos', icon: UsersRound },
  { href: '/meetups', label: 'Citas', icon: CalendarDays },
  { href: '/group-suggestions', label: 'Sugerencias', icon: Lightbulb },
  { href: '/routes', label: 'Rutas', icon: Route },
  { href: '/rankings', label: 'Rankings', icon: Trophy },
  { href: '/articles', label: 'Noticias', icon: Newspaper },
  { href: '/sports', label: 'Deportes', icon: Mountain },
  { href: '/municipalities', label: 'Municipios', icon: MapPin },
];

function Mark() {
  return <LogoMark className="size-9" title="" />;
}

/** Sidebar layout + auth guard for every admin page except /login. */
export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState<string | undefined>();
  const isLogin = pathname === '/login';

  useEffect(() => {
    if (isLogin) return setReady(true);
    if (!isAuthenticated()) {
      router.replace('/login');
      return;
    }
    setEmail(getSession()?.user?.email);
    setReady(true);
  }, [isLogin, pathname, router]);

  if (isLogin) return <>{children}</>;
  if (!ready) return null;

  const handleLogout = () => {
    logout();
    router.replace('/login');
  };

  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-ink text-paper lg:flex">
        <div className="flex items-center gap-3 border-b border-paper/10 px-5 py-5">
          <Mark />
          <div>
            <p className="font-heading text-lg font-extrabold lowercase leading-tight">rutamigo</p>
            <p className="text-xs opacity-70">Administración</p>
          </div>
        </div>
        <nav className="flex-1 space-y-1 p-3" aria-label="Administración">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(href) ? 'page' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors',
                isActive(href) ? 'bg-sun text-ink' : 'opacity-80 hover:bg-paper/10 hover:opacity-100'
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="space-y-2 border-t border-paper/10 p-4">
          {email && <p className="truncate px-1 text-xs opacity-70">{email}</p>}
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold opacity-80 hover:bg-paper/10 hover:opacity-100"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-ink px-4 py-3 text-paper lg:hidden">
        <div className="flex items-center gap-2">
          <Mark />
          <span className="font-heading font-extrabold">Admin</span>
        </div>
        <nav className="flex gap-1 overflow-x-auto" aria-label="Administración">
          {NAV.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className={cn('rounded-md px-3 py-1.5 text-sm font-semibold', isActive(href) ? 'bg-sun text-ink' : 'opacity-80')}
            >
              {label}
            </Link>
          ))}
          <button type="button" onClick={handleLogout} aria-label="Cerrar sesión" className="rounded-md px-2 opacity-80">
            <LogOut className="size-4" />
          </button>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl p-4 sm:p-8">{children}</main>
    </div>
  );
}
