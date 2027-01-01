import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { welcomeText } from './welcome-text.ts';
import './welcome.css';

const HOLD_MS = 1650;
const FADE_MS = 350;

const WORD_OFFSETS = [
  { x: -250, y: -130 },
  { x: 240, y: -115 },
  { x: -290, y: 5 },
  { x: 285, y: 20 },
  { x: -215, y: 125 },
  { x: 205, y: 135 },
] as const;

export interface WelcomeProps {
  name: string;
  onDone: () => void;
}

export { shouldWelcome } from '../shared/welcome-day.ts';

export function Welcome({ name, onDone }: WelcomeProps) {
  const [fading, setFading] = useState(false);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDoneRef.current();
  }, []);

  const skip = useCallback(() => {
    setFading(true);
  }, []);

  useEffect(() => {
    const delay = fading ? FADE_MS : HOLD_MS;
    const timer = window.setTimeout(fading ? finish : skip, delay);
    return () => window.clearTimeout(timer);
  }, [fading, finish, skip]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        skip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [skip]);

  const trimmedName = name.trim();

  return (
    <div
      className={fading ? 'welcome-overlay welcome-fading' : 'welcome-overlay'}
      role="region"
      aria-label={welcomeText.regionLabel}
      onClick={skip}
    >
      <div className="welcome-content">
        <div className="welcome-words" aria-hidden="true">
          {welcomeText.words.map((word, index) => {
            const { x, y } = WORD_OFFSETS[index];
            return (
              <span
                key={word}
                className="welcome-word"
                style={{ '--x': x, '--y': y, '--i': index } as CSSProperties}
              >
                {word}
              </span>
            );
          })}
        </div>
        <div className="welcome-ring" aria-hidden="true" />
        <h1 className="welcome-greeting" role="status" aria-live="polite" aria-atomic="true">
          {welcomeText.greetingPrefix}
          {trimmedName ? (
            <>
              {' '}
              <bdi className="welcome-name" dir="auto">
                {trimmedName}
              </bdi>
            </>
          ) : null}
        </h1>
      </div>
      <button
        type="button"
        className="welcome-skip"
        autoFocus
        onClick={(event) => {
          event.stopPropagation();
          skip();
        }}
      >
        {welcomeText.skip}
      </button>
    </div>
  );
}

