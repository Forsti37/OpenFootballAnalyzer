// SPDX-License-Identifier: GPL-3.0-only
// DESIGN.md §4: tiny bottom-left toast, 1.2 s, never covers the video center.
import { useTranslation } from 'react-i18next';
import { useTaggingSession } from './tagging-context';

export function TagToast(): React.JSX.Element | null {
  const { t } = useTranslation();
  const { toast } = useTaggingSession();
  if (!toast) return null;
  return (
    <div
      className="pointer-events-none absolute bottom-3 left-3 z-20 max-w-xs rounded-sm border border-border bg-surface-2 px-2 py-1.5 text-sm text-fg shadow-overlay"
      role="status"
      data-testid="tag-toast"
    >
      <span>{toast.text}</span>
      {toast.undo !== false && (
        <span className="ml-2 text-2xs text-fg-muted">{t('tag.toastUndo')}</span>
      )}
    </div>
  );
}
