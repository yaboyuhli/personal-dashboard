import { createContext, useContext, useLayoutEffect } from 'react';

export const UnsavedContext = createContext<(dirty: boolean) => void>(() => {});

export function useUnsaved(dirty: boolean) {
  const report = useContext(UnsavedContext);
  useLayoutEffect(() => { report(dirty); }, [dirty, report]);
  useLayoutEffect(() => () => report(false), [report]);
}
