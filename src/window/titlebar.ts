export function titlebarHeight(): number {
  return document.querySelector('.titlebar')?.getBoundingClientRect().height ?? 0;
}
