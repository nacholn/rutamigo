'use client';

import type { MessageThreadImportItem } from '@rutamigo/config';
import { ImportPanel } from '@/components/ImportPanel';

/**
 * Webadmin → Grupos → Importar mensajes (data/demo-import/messages-*.json): the history of group
 * and meetup chats, with their own dates, written silently (no notifications).
 */
export default function ImportMessagesPage() {
  return (
    <ImportPanel<MessageThreadImportItem>
      title="Importar mensajes"
      subtitle="Historial de los chats de grupos y citas, desde un fichero JSON."
      backHref="/groups"
      backLabel="Volver a grupos"
      endpoint="/api/webadmin/chats/import"
      noun={{ one: 'chat', many: 'chats' }}
      help={
        <p>
          Primero se comprueba sin guardar nada. Cada chat se busca por el slug del grupo o de la cita: importa antes
          grupos y citas. Quien escribe tiene que ser miembro del chat. Los mensajes se guardan con su fecha, sin
          notificaciones y marcados como leídos. Un chat ya importado no se toca.
        </p>
      }
      columns={[
        { header: 'Chat', cell: (item) => (item?.group ? 'Grupo' : item?.meetup ? 'Cita' : '—') },
        { header: 'Mensajes', cell: (item) => item?.messages?.length ?? '—' },
      ]}
    />
  );
}
