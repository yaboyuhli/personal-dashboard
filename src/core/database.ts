import { DatabaseSync, constants as sql } from 'node:sqlite';
import type { Database, SqlValue } from '../shared/database.ts';

const trivia = /^(?:\s|;|--[^\n]*(?:\n|$)|\/\*[\s\S]*?(?:\*\/|$))*$/;

export function openDatabase(file: string) {
  const handle = new DatabaseSync(file, { allowExtension: false });
  try {
    handle.enableDefensive?.(true);
    handle.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF');
    return handle;
  } catch (error) {
    handle.close();
    throw error;
  }
}

export function moduleDatabase(handle: DatabaseSync, id: string): Database {
  const owns = (name: string | null) => {
    const lower = name?.toLowerCase();
    return Boolean(lower?.startsWith(id + '_') && !lower.startsWith('sqlite_'));
  };
  const authorize = () => {
    if (!handle.isOpen) throw new Error('Database is not open');
    const tables = new Set(handle.prepare('PRAGMA main.table_list').all()
      .filter(row => row.type === 'table').map(row => String(row.name).toLowerCase()));
    let table: string | null = null;
    let alter = false;
    let catalogAccess = false;
    let schemaRead = false;
    let select = false;
    handle.setAuthorizer((action, first, second, schema, origin) => {
      if (origin) return sql.SQLITE_DENY;
      const main = schema === 'main';
      switch (action) {
        case sql.SQLITE_CREATE_TABLE:
        case sql.SQLITE_DROP_TABLE:
          if (!main || !owns(first)) return sql.SQLITE_DENY;
          table = first;
          return sql.SQLITE_OK;
        case sql.SQLITE_ALTER_TABLE:
          if (first !== 'main' || !owns(second)) return sql.SQLITE_DENY;
          table = second;
          alter = true;
          return sql.SQLITE_OK;
        case sql.SQLITE_CREATE_INDEX:
        case sql.SQLITE_DROP_INDEX:
          if (!main || !owns(second) ||
              !(owns(first) || first?.startsWith('sqlite_autoindex_'))) return sql.SQLITE_DENY;
          table = second;
          return sql.SQLITE_OK;
        case sql.SQLITE_READ:
        case sql.SQLITE_INSERT:
        case sql.SQLITE_DELETE:
        case sql.SQLITE_UPDATE:
          if (main && first && owns(first) && (first === table || tables.has(first.toLowerCase()))) {
            return sql.SQLITE_OK;
          }
          // SQLite reports its own catalog updates while compiling DDL, including
          // an initial write before the CREATE/DROP event identifies the object.
          if ((main && first === 'sqlite_master') ||
              (alter && schema === 'temp' && first === 'sqlite_temp_master')) {
            catalogAccess = true;
            schemaRead ||= action === sql.SQLITE_READ;
            if (alter || (action !== sql.SQLITE_READ || table) && !(select && schemaRead)) {
              return sql.SQLITE_OK;
            }
          }
          return sql.SQLITE_DENY;
        case sql.SQLITE_SELECT:
          select = true;
          return !schemaRead || alter ? sql.SQLITE_OK : sql.SQLITE_DENY;
        case sql.SQLITE_RECURSIVE:
          return sql.SQLITE_OK;
        case sql.SQLITE_REINDEX:
          return main && owns(first) ? sql.SQLITE_OK : sql.SQLITE_DENY;
        case sql.SQLITE_FUNCTION:
          // SQLite does not report the new table name to the authorizer.
          return second?.toLowerCase() === 'load_extension' || second === 'sqlite_rename_table'
            ? sql.SQLITE_DENY : sql.SQLITE_OK;
        default:
          return sql.SQLITE_DENY;
      }
    });
    return () => {
      if (catalogAccess && !table) throw new Error('Unauthorized catalog access');
      return table;
    };
  };

  function transaction<T>(work: () => T): T {
    if (!handle.isOpen) throw new Error('Database is not open');
    handle.exec('SAVEPOINT module_work');
    try {
      const result = work();
      if (result instanceof Promise) throw new Error('Database transactions must be synchronous');
      handle.exec('RELEASE module_work');
      return result;
    } catch (error) {
      if (handle.isTransaction) {
        handle.exec('ROLLBACK TO module_work; RELEASE module_work');
      }
      throw error;
    }
  }

  function prepareOne(source: string) {
    const authorizedTable = authorize();
    try {
      const statement = handle.prepare(source);
      const table = authorizedTable();
      return {
        sourceSQL: statement.sourceSQL,
        execute<T>(use: () => T): T {
          const execute = () => {
            // Statements may be compiled again when another connection changes the schema.
            const reauthorizedTable = authorize();
            let result: T;
            try {
              result = use();
            } finally {
              handle.setAuthorizer(null);
            }
            const changed = reauthorizedTable() ?? table;
            if (changed) {
              const references = handle.prepare('SELECT "table" FROM pragma_foreign_key_list(?, ?)').all(changed, 'main');
              if (references.some(reference => !owns(String(reference.table)))) {
                throw new Error('Foreign keys must reference tables in the same module');
              }
            }
            return result;
          };
          return table ? transaction(execute) : execute();
        },
        statement,
      };
    } finally {
      handle.setAuthorizer(null);
    }
  }

  return Object.freeze({
    prepare(source: string) {
      const { statement, execute, sourceSQL } = prepareOne(source);
      if (!trivia.test(source.slice(sourceSQL.length))) throw new Error('Expected one SQL statement');
      return Object.freeze({
        all: (...values: SqlValue[]) => execute(() => statement.all(...values)),
        get: (...values: SqlValue[]) => execute(() => statement.get(...values)),
        run: (...values: SqlValue[]) => execute(() => statement.run(...values)),
      });
    },
    exec(source: string) {
      while (!trivia.test(source)) {
        const { statement, execute, sourceSQL } = prepareOne(source);
        execute(() => statement.run());
        source = source.slice(sourceSQL.length);
      }
    },
    transaction,
  });
}
