import type { ComponentType } from 'react';

export type WidgetSize = 'small' | 'medium' | 'large';

export type WidgetContribution = {
  id: string;
  titleKey: string;
  size: WidgetSize;
  Widget: ComponentType<{ token: string }>;
};
