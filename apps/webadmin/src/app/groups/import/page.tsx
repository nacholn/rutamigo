'use client';

import type { GroupImportItem } from '@rutamigo/config';
import { ImportPanel } from '@/components/ImportPanel';
import { SPORT_LABEL } from '@/lib/groups';

/**
 * Webadmin → Grupos → Importar (data/demo-import/groups-*.json): each group with its owner and
 * members (emails of imported people) and its cover photo from Wikimedia Commons.
 */
export default function ImportGroupsPage() {
  return (
    <ImportPanel<GroupImportItem>
      title="Importar grupos"
      subtitle="Grupos con dueño, miembros y portada, desde un fichero JSON."
      backHref="/groups"
      backLabel="Volver a grupos"
      endpoint="/api/webadmin/groups/import"
      noun={{ one: 'grupo', many: 'grupos' }}
      help={
        <p>
          Primero se comprueba sin guardar nada. Dueño y miembros se buscan por email: importa antes los usuarios.
          Las portadas se descargan de Wikimedia Commons con su crédito. Si el slug ya existe, el grupo no se toca.
        </p>
      }
      columns={[
        { header: 'Deportes', cell: (item) => (item?.sports ?? []).map((s) => SPORT_LABEL[s.sport] ?? s.sport).join(', ') || '—' },
        { header: 'Dueño', cell: (item) => item?.ownerEmail ?? '—' },
        { header: 'Miembros', cell: (item) => (item ? 1 + (item.members?.length ?? 0) : '—') },
        { header: 'Portada', cell: (item) => (item?.cover ? <span title={item.cover.credit}>Sí</span> : 'No') },
      ]}
    />
  );
}
