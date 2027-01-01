import type { RefObject } from 'react';
import type { UpdateStatus } from '../shared/updates.ts';
import aboutText from './about-text.ts';

export type UpdateControls = {
  status: UpdateStatus | null;
  busy: boolean;
  error: 'unreachable' | 'notSaved' | null;
  check: () => Promise<void>;
  setAutomatic: (automatic: boolean) => Promise<void>;
  openPage: () => Promise<void>;
};

export function About({ status, busy, error, check, setAutomatic, openPage, disabled, headingRef }: UpdateControls & {
  disabled: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const locked = disabled || busy;
  return (
    <section aria-labelledby="about-heading">
      <h2 id="about-heading" ref={headingRef} tabIndex={-1}>{aboutText.heading}</h2>
      {status && <p>{aboutText.version(status.version)}</p>}
      <p>
        <button type="button" disabled={locked} onClick={() => void check()}>
          {aboutText.check}
        </button>
      </p>
      <label className="about-automatic">
        <input type="checkbox" checked={status?.automatic ?? false} disabled={locked || !status}
          onChange={event => void setAutomatic(event.target.checked)} />
        <span>{aboutText.automatic}</span>
      </label>
      <p>{aboutText.note}</p>
      {error && <p role="status">{aboutText[error]}</p>}
      {status?.available && (
        <p>
          <span role="status">{aboutText.available(status.available)}</span>{' '}
          <button type="button" disabled={locked} onClick={() => void openPage()}>
            {aboutText.open}
          </button>
        </p>
      )}
      {!error && status?.checked && !status.available && (
        <p role="status">{aboutText.newest}</p>
      )}
    </section>
  );
}
