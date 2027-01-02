import { Icon } from './icons.tsx';
import type { IconName } from '../shared/icons.ts';

export function EmptyState({
  icon,
  title,
  hint,
  compact = false,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  compact?: boolean;
}) {
  return (
    <div className="empty-state" data-compact={compact || undefined}>
      <div className="empty-state-art" aria-hidden="true">
        <svg className="empty-state-ring" viewBox="0 0 64 64" fill="none">
          <circle cx="32" cy="32" r="26" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 5" opacity="0.45" />
          <circle cx="32" cy="32" r="18" fill="currentColor" opacity="0.08" />
        </svg>
        <Icon name={icon} className="empty-state-icon" />
      </div>
      <p className="empty-state-title">{title}</p>
      {hint && <p className="empty-state-hint">{hint}</p>}
    </div>
  );
}
