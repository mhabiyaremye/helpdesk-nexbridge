/**
 * Minimal local declarations for the PostgreSQL pool surface used by db.js.
 * Keep this contract narrow; expand it only when additional pg APIs are type-checked.
 */
declare module 'pg' {
  interface QueryResult {
    rows: Array<Record<string, unknown>>
    rowCount: number | null
  }

  interface PoolClient {
    query(sql: string, params?: unknown[]): Promise<QueryResult>
    release(): void
  }

  export class Pool {
    constructor(config: {
      connectionString: string
      max: number
      connectionTimeoutMillis: number
      idleTimeoutMillis: number
    })
    query(sql: string, params?: unknown[]): Promise<QueryResult>
    connect(): Promise<PoolClient>
  }
}
