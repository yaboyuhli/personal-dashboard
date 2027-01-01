export function shouldWelcome(
  last: string | undefined,
  now: Date,
): { show: boolean; day: string } {
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const date = String(now.getDate()).padStart(2, '0');
  const day = `${year}-${month}-${date}`;
  return { show: last !== day, day };
}

