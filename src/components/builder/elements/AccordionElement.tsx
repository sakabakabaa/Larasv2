import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ActivityElement } from '../../../types/lms';
import { useI18n } from '../../../i18n';

interface AccordionElementProps {
  element: ActivityElement;
}

export const AccordionElement: React.FC<AccordionElementProps> = ({ element }) => {
  const { t } = useI18n();
  const items = element.accordionItems ?? [];
  const allowMultiple = element.accordionAllowMultiple !== false;

  const [openIds, setOpenIds] = useState<Set<string>>(() =>
    items[0]?.id ? new Set([items[0].id]) : new Set()
  );

  useEffect(() => {
    setOpenIds(items[0]?.id ? new Set([items[0].id]) : new Set());
  }, [element.id]);

  if (items.length === 0) {
    return (
      <div className="p-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink-3)] text-center">
        {t('activity.accordion.empty')}
      </div>
    );
  }

  const toggleItem = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(allowMultiple ? prev : []);
      if (prev.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden bg-[var(--bg-surface)]">
      {items.map((item, idx) => {
        const isOpen = openIds.has(item.id);
        const panelId = `${element.id}-acc-panel-${item.id}`;
        const buttonId = `${element.id}-acc-btn-${item.id}`;
        return (
          <div key={item.id || idx} className="min-w-0">
            <button
              id={buttonId}
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => toggleItem(item.id)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 min-h-[44px] text-left bg-[var(--bg-surface)] hover:bg-[var(--bg-canvas)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
            >
              <span className="text-sm font-medium text-[var(--text-ink)] break-words">
                {item.heading || t('activity.accordion.sectionFallback', { index: idx + 1 })}
              </span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 text-[var(--text-ink-3)] transition-transform duration-200 ${
                  isOpen ? 'rotate-180 text-[var(--brand-text)]' : ''
                }`}
                aria-hidden="true"
              />
            </button>
            {isOpen && (
              <div
                id={panelId}
                role="region"
                aria-labelledby={buttonId}
                className="px-4 pb-4 pt-1 bg-[var(--bg-canvas)]/50 text-sm text-[var(--text-ink-2)] leading-relaxed whitespace-pre-line break-words"
              >
                {item.body}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
