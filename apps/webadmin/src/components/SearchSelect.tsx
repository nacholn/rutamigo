'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { AdminUser, Municipality, PaginatedData } from '@rutamigo/config';
import { adminApi } from '@/lib/api';
import { TextInput } from '@/components/ui';

/**
 * Search box that turns into a chip once something is picked. `search` runs 250 ms after the
 * last keystroke (with at least 2 characters).
 */
export function SearchSelect<T>({
  id,
  value,
  onChange,
  search,
  getKey,
  renderItem,
  placeholder,
  ariaInvalid,
  ariaDescribedBy,
}: {
  id: string;
  value: T | null;
  onChange: (value: T | null) => void;
  search: (term: string) => Promise<T[]>;
  getKey: (item: T) => string;
  renderItem: (item: T) => { title: string; subtitle?: string };
  placeholder?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
}) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<T[]>([]);

  useEffect(() => {
    if (value || term.trim().length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const items = await search(term.trim());
      if (!cancelled) setResults(items);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, value, search]);

  if (value) {
    const { title, subtitle } = renderItem(value);
    return (
      <div className="flex h-10 items-center justify-between gap-2 rounded-lg border border-input bg-secondary px-3 text-sm">
        <span className="truncate">
          <span className="font-semibold">{title}</span>
          {subtitle && <span className="text-muted-foreground"> · {subtitle}</span>}
        </span>
        <button
          type="button"
          onClick={() => {
            onChange(null);
            setTerm('');
          }}
          aria-label={`Quitar ${title}`}
          className="rounded p-1 hover:bg-card"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <TextInput
        id={id}
        type="search"
        autoComplete="off"
        placeholder={placeholder}
        value={term}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        onChange={(e) => setTerm(e.target.value)}
      />
      {results.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-card shadow-card">
          {results.map((item) => {
            const { title, subtitle } = renderItem(item);
            return (
              <li key={getKey(item)}>
                <button
                  type="button"
                  className="w-full px-3 py-2 text-left text-sm hover:bg-secondary"
                  onClick={() => {
                    onChange(item);
                    setResults([]);
                  }}
                >
                  <span className="font-semibold">{title}</span>
                  {subtitle && <span className="block text-xs text-muted-foreground">{subtitle}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export type MunicipalityOption = Pick<Municipality, 'id' | 'name' | 'provinceName'>;
export type UserOption = Pick<AdminUser, 'userId' | 'name' | 'email'>;

async function searchMunicipalities(term: string): Promise<MunicipalityOption[]> {
  const res = await adminApi<Municipality[]>(`/api/webadmin/municipalities?search=${encodeURIComponent(term)}&limit=10`);
  return res.ok ? res.data : [];
}

async function searchUsers(term: string): Promise<UserOption[]> {
  const params = new URLSearchParams({ search: term, status: 'active', limit: '10', offset: '0' });
  const res = await adminApi<PaginatedData<AdminUser>>(`/api/webadmin/users?${params.toString()}`);
  return res.ok ? res.data.items : [];
}

type PickerProps<T> = {
  id: string;
  value: T | null;
  onChange: (value: T | null) => void;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
};

export function MunicipalityPicker(props: PickerProps<MunicipalityOption>) {
  return (
    <SearchSelect
      {...props}
      search={searchMunicipalities}
      getKey={(m) => m.id}
      renderItem={(m) => ({ title: m.name, subtitle: m.provinceName })}
      placeholder="Buscar municipio"
    />
  );
}

export function UserPicker(props: PickerProps<UserOption>) {
  return (
    <SearchSelect
      {...props}
      search={searchUsers}
      getKey={(u) => u.userId}
      renderItem={(u) => ({ title: u.name, subtitle: u.email })}
      placeholder="Nombre o email"
    />
  );
}
