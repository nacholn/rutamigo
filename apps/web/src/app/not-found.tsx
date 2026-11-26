import Link from 'next/link';
import './globals.css';

/** 404 for paths outside any locale (the middleware normally adds one). */
export default function RootNotFound() {
  return (
    <html lang="es">
      <body className="flex min-h-dvh items-center justify-center bg-ink p-6 text-center text-paper">
        <div className="space-y-4">
          <h1 className="text-gradient-route text-6xl font-black">404</h1>
          <p>Esta ruta no existe.</p>
          <Link href="/es" className="font-bold text-sun underline">
            Volver al inicio
          </Link>
        </div>
      </body>
    </html>
  );
}
