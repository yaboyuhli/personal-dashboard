import { useId, type ReactNode } from 'react';
import homeText from './home-text.ts';
import './home.css';

import type { WidgetSize } from './widget.ts';
export type { WidgetSize } from './widget.ts';

export interface HomeWidget {
  id: string;
  title: string;
  size: WidgetSize;
  content: ReactNode;
}

export interface HomeProps {
  name: string;
  now: Date;
  widgets: readonly HomeWidget[];
}

export interface WisdomCardProps {
  text: string;
  source: string;
}

function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return homeText.greetings.morning;
  if (hour >= 12 && hour < 18) return homeText.greetings.afternoon;
  return homeText.greetings.evening;
}

function formatDate(now: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(now);
}

function WidgetCard({ widget }: { widget: HomeWidget }) {
  const headingId = useId();

  return (
    <section
      className="home-widget"
      data-size={widget.size}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className="home-widget-title">
        {widget.title}
      </h2>
      <div className="home-widget-body">{widget.content}</div>
    </section>
  );
}

export function Home({ name, now, widgets }: HomeProps) {
  const greeting = greetingForHour(now.getHours());
  const formattedDate = formatDate(now);

  return (
    <div className="home">
      <header className="home-header">
        <h1 className="home-greeting">
          {greeting}, <bdi>{name}</bdi>
        </h1>
        <p className="home-date">
          <time dateTime={now.toISOString()}>{formattedDate}</time>
        </p>
      </header>

      {widgets.length === 0 ? (
        <section className="home-empty" aria-label={homeText.widgetsLabel}>
          <h2 className="home-empty-title">{homeText.emptyTitle}</h2>
          <p className="home-empty-body">{homeText.emptyBody}</p>
        </section>
      ) : (
        <div className="home-grid" role="group" aria-label={homeText.widgetsLabel}>
          {widgets.map(widget => (
            <WidgetCard key={widget.id} widget={widget} />
          ))}
        </div>
      )}
    </div>
  );
}

export function WisdomCard({ text, source }: WisdomCardProps) {
  return (
    <figure className="wisdom-card" aria-label={homeText.wisdomLabel}>
      <blockquote className="wisdom-card-quote">{text}</blockquote>
      <figcaption className="wisdom-card-source">{source}</figcaption>
    </figure>
  );
}

