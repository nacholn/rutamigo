import { DEMO_IMPORT_LIMITS, type DemoImportBundle, type DemoImportItemResult, type DemoImportStatus } from '@rutamigo/config';

/** Bulk import of demo users, groups and routes (data/demo-import/*.json). */

export type DemoImportFile<T> = { ok: true; bundle: DemoImportBundle<T> } | { ok: false; error: string };

/** Reads the chosen file: JSON with `version: 1` and 1–100 items (the backend checks the rest). */
export function parseDemoImportFile<T>(text: string): DemoImportFile<T> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'El fichero no es un JSON válido.' };
  }
  const bundle = data as Partial<DemoImportBundle<T>> | null;
  if (!bundle || typeof bundle !== 'object' || bundle.version !== 1) {
    return { ok: false, error: 'El fichero no tiene el formato de importación (version: 1).' };
  }
  if (!Array.isArray(bundle.items) || bundle.items.length === 0) {
    return { ok: false, error: 'El fichero no trae ningún elemento.' };
  }
  if (bundle.items.length > DEMO_IMPORT_LIMITS.maxItems) {
    return { ok: false, error: `Como mucho ${DEMO_IMPORT_LIMITS.maxItems} elementos por fichero.` };
  }
  return { ok: true, bundle: { version: 1, items: bundle.items } };
}

export const DEMO_IMPORT_STATUS_LABELS: Record<DemoImportStatus, string> = {
  valid: 'Se creará',
  created: 'Creado',
  skipped: 'Ya existe',
  failed: 'Error',
};

/** Why a row was skipped or failed, or the warning of a created one, in Spanish. */
export function demoImportReason(row: DemoImportItemResult): string | null {
  switch (row.reason) {
    case 'exists':
      return 'Ya existe: no se toca.';
    case 'invalid':
      return `Dato no válido: ${row.field ?? 'desconocido'}.`;
    case 'ref':
      return `No existe lo que referencia (${row.field ?? '?'}): importa antes los usuarios / grupos.`;
    case 'image':
      return 'Creado sin foto: no se pudo descargar.';
    case 'error':
      return 'Error al guardarlo. Prueba a importar otra vez.';
    default:
      return null;
  }
}

/** Message of a failed request (the whole file was refused). */
export function demoImportErrorMessage(result: { error: string; status: number; details?: unknown }): string {
  const details = (result.details ?? {}) as { field?: string; reason?: string };
  if (details.reason === 'disabled') {
    return 'La importación de usuarios está desactivada en este entorno (DEMO_IMPORT_ENABLED y DEMO_USER_PASSWORD en el backend).';
  }
  if (details.field) return `${result.error} (${details.field})`;
  return result.error;
}
