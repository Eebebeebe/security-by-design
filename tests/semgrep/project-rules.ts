// Fixtures für die eigenen Semgrep-Regeln (.semgrep/project-rules.yml).
// Ausführen: npm run sast (zuerst prüft semgrep --test jede ruleid-/ok-Annotation, dann folgt der Scan).
// ABSICHTLICH unsicherer Code – wird nicht kompiliert, gelintet oder ausgeführt.
/* eslint-disable */
import type { Request, Response } from 'express';
import type { Pool, PoolClient } from 'pg';

declare const pool: Pool;
type Product = { id: number; name: string };

// ---------- pizza-sql-string-concat ----------

export async function byName(req: Request) {
  // ruleid: pizza-sql-string-concat
  await pool.query("SELECT * FROM products WHERE name = '" + req.query.name + "'");
}

export async function byIdTemplate(req: Request, res: Response) {
  // ruleid: pizza-sql-string-concat
  const { rows } = await pool.query(`SELECT * FROM products WHERE id = ${req.params.id}`);
  res.json(rows);
}

export async function viaVariable(req: Request) {
  const { sort } = req.body;
  const sql = 'SELECT * FROM products ORDER BY ' + sort;
  // ruleid: pizza-sql-string-concat
  await pool.query(sql);
}

export async function viaHeader(req: Request) {
  const where = `WHERE tenant = '${req.get('x-tenant')}'`;
  // ruleid: pizza-sql-string-concat
  await pool.query('SELECT * FROM orders ' + where);
}

export async function configObject(req: Request) {
  // ruleid: pizza-sql-string-concat
  await pool.query({ text: 'DELETE FROM orders WHERE id = ' + req.params.id });
}

// Wie demo/sast-sqli: Eingabe kommt als Funktionsparameter in den Service
export class ProductService {
  constructor(private readonly db: Pool) {}

  async searchUnsafe(term: string): Promise<Product[]> {
    const { rows } = await this.db.query<Product>(
      // ruleid: pizza-sql-string-concat
      "SELECT * FROM products WHERE name = '" + term + "'",
    );
    return rows;
  }

  async orderBy(column: string) {
    // ruleid: pizza-sql-string-concat
    return this.db.query('SELECT * FROM products ORDER BY '.concat(column));
  }

  async getPublic(id: number) {
    // ok: pizza-sql-string-concat
    return this.db.query<Product>('SELECT * FROM products WHERE id = $1 AND active', [id]);
  }

  async search(term: string) {
    // ok: pizza-sql-string-concat
    return this.db.query('SELECT * FROM products WHERE name ILIKE $1', [`%${term}%`]);
  }

  async limited(limit: string) {
    // ok: pizza-sql-string-concat
    return this.db.query('SELECT * FROM products LIMIT ' + Number(limit));
  }

  async quotedIdentifier(client: PoolClient, table: string) {
    // ok: pizza-sql-string-concat
    return client.query('SELECT count(*) FROM ' + client.escapeIdentifier(table));
  }
}

export const update = async (client: PoolClient, id: number, stock: number) => {
  // ok: pizza-sql-string-concat
  await client.query('UPDATE products SET stock = $2 WHERE id = $1', [id, stock]);
};

const STATUS_FILTER = "status = 'open'";
export async function constantOnly() {
  // ok: pizza-sql-string-concat
  await pool.query('SELECT * FROM orders WHERE ' + STATUS_FILTER);
}

// ---------- pizza-error-details-to-client ----------

export function leaks(res: Response, err: Error) {
  // ruleid: pizza-error-details-to-client
  res.json({ stack: err.stack });
  // ruleid: pizza-error-details-to-client
  res.status(500).send(err.message);
  // ruleid: pizza-error-details-to-client
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
  // ruleid: pizza-error-details-to-client
  res.status(500).send(`Fehler: ${err.message}`);
  // ruleid: pizza-error-details-to-client
  res.json({ error: { details: [{ trace: err.stack }] } });
}

export async function inCatch(res: Response) {
  try {
    await pool.query('SELECT 1');
  } catch (error) {
    // ruleid: pizza-error-details-to-client
    res.status(503).json({ status: 'down', reason: (error as Error).message });
  }
}

export function namedErrors(res: Response, dbErr: Error, pgError: Error) {
  // ruleid: pizza-error-details-to-client
  res.status(500).json({ a: [{ b: { c: `DB: ${dbErr.stack}` } }] });
  // ruleid: pizza-error-details-to-client
  res.status(500).send(pgError.message);
}

export function safe(
  res: Response,
  err: { publicMessage: string; code: string },
  requestId: string,
) {
  // ok: pizza-error-details-to-client
  res.status(500).json({ error: { code: err.code, message: err.publicMessage, requestId } });
  // ok: pizza-error-details-to-client
  res
    .status(500)
    .json({ error: { code: 'INTERNAL_ERROR', message: 'Interner Fehler.', requestId } });
}

export function startupFailed(err: unknown) {
  // ok: pizza-error-details-to-client
  process.stderr.write(JSON.stringify({ message: err instanceof Error ? err.message : '' }) + '\n');
}

// ---------- pizza-weak-randomness-for-tokens ----------

// ruleid: pizza-weak-randomness-for-tokens
export const weakToken = Math.random().toString(36).slice(2);

// ---------- pizza-insecure-cookie ----------

export function cookies(res: Response, token: string) {
  // ruleid: pizza-insecure-cookie
  res.cookie('session', token, { sameSite: 'strict' });
  // ok: pizza-insecure-cookie
  res.cookie('session', token, { httpOnly: true, secure: true, sameSite: 'strict' });
}
