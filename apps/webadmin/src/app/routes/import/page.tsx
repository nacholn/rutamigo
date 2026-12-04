'use client';

import type { RouteImportItem } from '@rutamigo/config';
import { ImportPanel } from '@/components/ImportPanel';
import { SPORT_LABEL } from '@/lib/groups';

/**
 * Webadmin → Rutas → Importar (data/demo-import/routes-*.json): each route from its track points
 * (stats, map and GPX computed as for an upload), with its creator, groups and Commons photo.
 */
export default function ImportRoutesPage() {
  return (
    <ImportPanel<RouteImportItem>
      title="Importar rutas"
      subtitle="Rutas con su track, su autor, sus grupos y una foto, desde un fichero JSON."
      backHref="/routes"
      backLabel="Volver a rutas"
      endpoint="/api/webadmin/routes/import"
      noun={{ one: 'ruta', many: 'rutas' }}
      help={
        <p>
          Primero se comprueba sin guardar nada. El autor se busca por email y los grupos por slug: importa antes
          usuarios y grupos. Distancia, desnivel, mapa y GPX salen del track. Si el autor ya tiene una ruta con ese
          título, no se toca.
        </p>
      }
      columns={[
        { header: 'Deportes', cell: (item) => (item?.sports ?? []).map((s) => SPORT_LABEL[s] ?? s).join(', ') || '—' },
        { header: 'Autor', cell: (item) => item?.creatorEmail ?? '—' },
        { header: 'Grupos', cell: (item) => item?.groups?.length ?? 0 },
        { header: 'Puntos', cell: (item) => item?.points?.length ?? 0 },
        { header: 'Foto', cell: (item) => (item?.photo ? <span title={item.photo.credit}>Sí</span> : 'No') },
      ]}
    />
  );
}
