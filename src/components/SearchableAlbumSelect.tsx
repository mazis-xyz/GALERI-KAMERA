import { Check, ChevronDown, Folder, Lock, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AlbumItem } from '../types/gallery';

interface SearchableAlbumSelectProps {
  albums: AlbumItem[];
  value: string;
  onChange: (albumId: string) => void;
  allowRoot?: boolean;
  rootLabel?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  excludeIds?: Set<string>;
  variant?: 'default' | 'compact';
  ariaLabel?: string;
  className?: string;
}

interface SelectOption {
  id: string;
  name: string;
  pathLabel: string;
  photoCount: number;
  isPrivate: boolean;
  isRoot?: boolean;
}

export function SearchableAlbumSelect({
  albums,
  value,
  onChange,
  allowRoot = true,
  rootLabel = 'Galeri Utama (Tanpa Album)',
  placeholder = 'Pilih album...',
  searchPlaceholder = 'Ketik nama album lalu tekan Enter...',
  excludeIds,
  variant = 'default',
  ariaLabel = 'Pilih album',
  className = '',
}: SearchableAlbumSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const albumMap = useMemo(() => {
    const map = new Map<string, AlbumItem>();
    for (const album of albums) {
      map.set(album.id, album);
    }
    return map;
  }, [albums]);

  const buildPathLabel = (album: AlbumItem): string => {
    const parts: string[] = [];
    let curr: AlbumItem | undefined = album;
    const seen = new Set<string>();
    while (curr && !seen.has(curr.id)) {
      seen.add(curr.id);
      parts.unshift(curr.name);
      curr = curr.parentId ? albumMap.get(curr.parentId) : undefined;
    }
    return parts.join(' / ');
  };

  const options = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    if (allowRoot) {
      list.push({
        id: '',
        name: rootLabel,
        pathLabel: rootLabel,
        photoCount: 0,
        isPrivate: false,
        isRoot: true,
      });
    }
    const visibleAlbums = albums
      .filter((a) => !excludeIds?.has(a.id))
      .map((album) => ({
        id: album.id,
        name: album.name,
        pathLabel: buildPathLabel(album),
        photoCount: album.photoCount,
        isPrivate: album.isPrivate,
      }))
      .sort((a, b) => a.pathLabel.localeCompare(b.pathLabel, 'id-ID'));

    return [...list, ...visibleAlbums];
  }, [albums, allowRoot, rootLabel, excludeIds, albumMap]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.name.toLowerCase().includes(q) ||
        opt.pathLabel.toLowerCase().includes(q)
    );
  }, [options, query]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.id === value) || null,
    [options, value]
  );

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  useEffect(() => {
    if (filteredOptions.length === 0) {
      setHighlightIndex(-1);
      return;
    }
    if (query.trim()) {
      const exactIdx = filteredOptions.findIndex(
        (opt) => opt.name.toLowerCase() === query.trim().toLowerCase()
      );
      setHighlightIndex(exactIdx >= 0 ? exactIdx : 0);
    } else {
      const currentIdx = filteredOptions.findIndex((opt) => opt.id === value);
      setHighlightIndex(currentIdx >= 0 ? currentIdx : 0);
    }
  }, [filteredOptions, query, value]);

  const applySelection = (opt: SelectOption) => {
    onChange(opt.id);
    setOpen(false);
    setQuery('');
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      setHighlightIndex((prev) => (prev + 1) % filteredOptions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      setHighlightIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const chosen =
        (highlightIndex >= 0 ? filteredOptions[highlightIndex] : undefined) ||
        filteredOptions[0];
      if (chosen) {
        applySelection(chosen);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setQuery('');
    }
  };

  const isCompact = variant === 'compact';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          setOpen((prev) => !prev);
          setQuery('');
        }}
        className={`flex w-full items-center justify-between gap-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
          isCompact
            ? 'h-9 rounded-xl border border-stone-200/90 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-indigo-400'
            : 'h-11 rounded-xl border border-stone-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 text-sm text-stone-900 dark:text-stone-100 hover:border-indigo-400'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selectedOption?.isPrivate ? (
            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          ) : (
            <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" />
          )}
          <span className="truncate">
            {selectedOption ? selectedOption.pathLabel : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-stone-400 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-stone-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-2xl"
        >
          <div className="flex items-center gap-2 border-b border-stone-200/80 dark:border-neutral-800 px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-stone-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Hapus pencarian album"
                className="rounded p-0.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto p-1">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-stone-500 dark:text-neutral-400">
                Album tidak ditemukan. Coba kata kunci lain.
              </div>
            ) : (
              filteredOptions.map((opt, index) => {
                const isSelected = opt.id === value;
                const isHighlighted = index === highlightIndex;
                return (
                  <button
                    key={opt.id || '__root__'}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightIndex(index)}
                    onClick={() => applySelection(opt)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      isHighlighted
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200'
                        : 'text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {opt.isPrivate ? (
                        <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      ) : (
                        <Folder
                          className={`h-3.5 w-3.5 shrink-0 ${
                            opt.isRoot
                              ? 'text-stone-400'
                              : 'text-indigo-500 dark:text-indigo-400'
                          }`}
                        />
                      )}
                      <span className="truncate font-medium">{opt.pathLabel}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {!opt.isRoot && (
                        <span className="text-[10px] tabular-nums text-stone-400 dark:text-neutral-400">
                          {opt.photoCount}
                        </span>
                      )}
                      {isSelected && <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-stone-100 dark:border-neutral-800 bg-stone-50/80 dark:bg-neutral-950/60 px-3 py-1.5 text-[10px] text-stone-500 dark:text-neutral-400 flex items-center justify-between">
            <span>Ketik untuk mencari · ↑↓ pilih</span>
            <span className="font-semibold text-indigo-600 dark:text-indigo-400">Enter untuk menerapkan</span>
          </div>
        </div>
      )}
    </div>
  );
}
