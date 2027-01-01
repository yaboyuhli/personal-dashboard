import type { ComponentType } from 'react';
import type { WidgetSize } from '../shared/home-layout.ts';
export type { WidgetSize } from '../shared/home-layout.ts';

export type WidgetContribution = {
  id: string;
  titleKey: string;
  size: WidgetSize;
  Widget: ComponentType<{ token: string }>;
};
