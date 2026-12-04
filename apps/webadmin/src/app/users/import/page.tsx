'use client';

import type { UserImportItem } from '@rutamigo/config';
import { ImportPanel } from '@/components/ImportPanel';
import { SPORT_LABEL } from '@/lib/groups';

/**
 * Webadmin → Usuarios → Importar (data/demo-import/users-*.json). PRE only: each person becomes a
 * real Supabase account (@yopmail.com, the shared DEMO_USER_PASSWORD) with a finished profile.
 */
export default function ImportUsersPage() {
  return (
    <ImportPanel<UserImportItem>
      title="Importar usuarios"
      subtitle="Personas de prueba con su cuenta y su perfil, como si hubieran hecho el alta."
      backHref="/users"
      backLabel="Volver a usuarios"
      endpoint="/api/webadmin/users/import"
      noun={{ one: 'usuario', many: 'usuarios' }}
      warning="Solo PRE: crea cuentas reales en Supabase (emails @yopmail.com, todos con la contraseña DEMO_USER_PASSWORD del backend)."
      help={
        <p>
          Primero se comprueba sin guardar nada. Si ya hay un perfil con ese email, no se toca: puedes importar el
          mismo fichero las veces que quieras. Importa los usuarios antes que los grupos y las rutas.
        </p>
      }
      columns={[
        { header: 'Municipio', cell: (item) => item?.municipalityId ?? '—' },
        {
          header: 'Deportes',
          cell: (item) => (item?.sports ?? []).map((s) => `${SPORT_LABEL[s.sport] ?? s.sport} (${s.level})`).join(', ') || '—',
        },
      ]}
    />
  );
}
