'use client';

import type { MeetupImportItem } from '@rutamigo/config';
import { ImportPanel } from '@/components/ImportPanel';
import { SPORT_LABEL } from '@/lib/groups';

const dateFormat = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid' });
const when = (iso: string | undefined) => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? dateFormat.format(date) : '—';
};

/**
 * Webadmin → Grupos → Importar citas (data/demo-import/meetups-*.json): each meetup with its
 * organiser, group, route and people signed up; past ones are imported already finished.
 */
export default function ImportMeetupsPage() {
  return (
    <ImportPanel<MeetupImportItem>
      title="Importar citas"
      subtitle="Citas con organizador, grupo, ruta y apuntados, desde un fichero JSON."
      backHref="/groups"
      backLabel="Volver a grupos"
      endpoint="/api/webadmin/meetups/import"
      noun={{ one: 'cita', many: 'citas' }}
      help={
        <p>
          Primero se comprueba sin guardar nada. Personas, grupos y rutas se buscan por email, slug y título: importa
          antes usuarios, grupos y rutas. Las citas con fecha pasada se importan finalizadas, con la asistencia de los
          apuntados. Si el slug ya existe, la cita no se toca. No se envía ninguna notificación.
        </p>
      }
      columns={[
        { header: 'Fecha', cell: (item) => when(item?.startsAt) },
        { header: 'Deporte', cell: (item) => (item ? (SPORT_LABEL[item.sport] ?? item.sport) : '—') },
        { header: 'Grupo', cell: (item) => item?.group ?? '—' },
        { header: 'Apuntados', cell: (item) => (item ? 1 + (item.participants?.length ?? 0) : '—') },
      ]}
    />
  );
}
