'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { isAuthenticated, saveSession, type AdminSession } from '@/lib/auth';
import { Logo } from '@rutamigo/ui';
import { Button, Panel, TextInput } from '@/components/ui';

const ERRORS: Record<number, string> = {
  401: 'Correo o contraseña incorrectos.',
  403: 'Esta cuenta no tiene acceso al panel de administración.',
};

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isAuthenticated()) router.replace('/');
  }, [router]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      // The only /api/webadmin route without withAdmin.
      const response = await fetch('/api/webadmin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const body = await response.json().catch(() => null);
      if (response.ok && body?.success) {
        saveSession(body.data.session as AdminSession);
        router.replace('/');
      } else {
        setError(ERRORS[response.status] ?? 'No se ha podido iniciar sesión.');
      }
    } catch {
      setError('No hay conexión con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center ra-login-bg p-4">
      <Panel className="w-full max-w-sm p-8">
        <div className="mb-6 space-y-1 text-center">
          <div className="flex justify-center">
            <Logo markClassName="size-11" textClassName="text-3xl" />
          </div>
          <p className="text-sm text-muted-foreground">Panel de administración</p>
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="email" className="text-sm font-semibold">
              Correo
            </label>
            <TextInput id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="password" className="text-sm font-semibold">
              Contraseña
            </label>
            <TextInput
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" loading={loading} className="h-11 w-full">
            Entrar
          </Button>
        </form>
      </Panel>
    </div>
  );
}
