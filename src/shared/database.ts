export type SqlValue = null | number | bigint | string | Uint8Array;
type Row = Record<string, SqlValue>;

export interface Database {
  prepare(sql: string): {
    all(...values: SqlValue[]): Row[];
    get(...values: SqlValue[]): Row | undefined;
    run(...values: SqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  };
  exec(sql: string): void;
  transaction<T>(work: () => T): T;
}
