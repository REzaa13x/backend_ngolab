import fs from 'fs/promises';
import path from 'path';

export async function ensurePredictionSchema(connection: { query: (sql: string) => Promise<unknown> }) {
  const sql = await fs.readFile(path.join(process.cwd(), 'migrations', '010_sales_prediction.sql'), 'utf8');
  const statements = sql.replace(/^--.*$/gm, '').split(';').map(part => part.trim()).filter(Boolean);
  for (const statement of statements) await connection.query(statement);
}
