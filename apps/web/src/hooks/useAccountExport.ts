'use client';

import { useCallback, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from '@rutamigo/ui';
import { downloadAccountExport } from '@/lib/account';

/**
 * "Download my data" (Settings and the delete-account page): one download at a time, with a
 * toast when the file is ready or when it fails.
 */
export function useAccountExport(): { downloading: boolean; download: () => Promise<void> } {
  const t = useTranslations('settings.download');
  const [downloading, setDownloading] = useState(false);
  const busy = useRef(false);

  const download = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setDownloading(true);
    try {
      const ok = await downloadAccountExport();
      if (ok) toast.success(t('done'));
      else toast.error(t('error'));
    } catch (error) {
      console.error('account export failed', error);
      toast.error(t('error'));
    } finally {
      busy.current = false;
      setDownloading(false);
    }
  }, [t]);

  return { downloading, download };
}
