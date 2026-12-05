import { ChevronRight, FolderOpen } from 'lucide-react';
import type { BreadcrumbItem } from '../types/gallery';

interface BreadcrumbProps {
  items: BreadcrumbItem[];
  onNavigate: (albumId: string | null) => void;
}

export function Breadcrumb({ items, onNavigate }: BreadcrumbProps) {
  if (items.length <= 1) return null;

  return (
    <nav
      aria-label="Navigasi Album"
      className="flex items-center gap-1 overflow-x-auto no-scrollbar whitespace-nowrap py-1 text-xs sm:text-sm text-stone-500 dark:text-neutral-400"
    >
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <div key={item.id ?? 'root'} className="flex items-center gap-1 shrink-0">
            {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-stone-400 shrink-0" />}
            <button
              type="button"
              onClick={() => onNavigate(item.id)}
              disabled={isLast}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md transition-colors ${
                isLast
                  ? 'font-semibold text-stone-900 dark:text-stone-100 bg-stone-200/70 dark:bg-neutral-800 cursor-default'
                  : 'hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-stone-100 dark:hover:bg-neutral-800/70'
              }`}
            >
              {idx === 0 && <FolderOpen className="w-3.5 h-3.5 shrink-0" />}
              <span className="max-w-[140px] sm:max-w-[220px] truncate">{item.name}</span>
            </button>
          </div>
        );
      })}
    </nav>
  );
}
