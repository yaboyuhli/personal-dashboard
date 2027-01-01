import { createContext, useContext, useId, useLayoutEffect } from 'react';

// A page can have several places with unsaved changes; each reports for itself.
export const UnsavedContext = createContext<(source: string, dirty: boolean) => void>(() => {});

export function useUnsaved(dirty: boolean) {
  const report = useContext(UnsavedContext);
  const source = useId();
  useLayoutEffect(() => { report(source, dirty); }, [dirty, report, source]);
  useLayoutEffect(() => () => report(source, false), [report, source]);
}
