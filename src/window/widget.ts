import type { ComponentType } from 'react';
import type { IconName } from '../shared/icons.ts';
import type { WidgetFootprint, WidgetSize } from '../shared/home-layout.ts';
export type { WidgetFootprint, WidgetSize } from '../shared/home-layout.ts';

export type WidgetContribution = {
  id: string;
  titleKey: string;
  size: WidgetSize;
  Widget: ComponentType<{ token: string }>;
};

export type LiveWidget = {
  id: string;
  title: string;
  icon: IconName;
  size: { w: number; h: number };
  card?: false;
  titleDefault?: false;
  Widget: ComponentType<{ token: string }>;
};

export type LiveWidgetsResult = {
  widgets: readonly LiveWidget[];
  status: 'loading' | 'ready' | 'error';
  retry?: () => void;
};
