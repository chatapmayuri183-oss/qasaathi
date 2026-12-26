// The intentionally vulnerable sandbox. Every request gets a brand-new in-memory SQLite database with fake data,
// so injected SQL can never touch TestPilot's real database or persist anything.
import initSqlJs from 'sql.js';

let SQL;
const SEED = `
CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password TEXT, role TEXT, email TEXT);
INSERT INTO users (username, password, role, email) VALUES
  ('admin', 'S3cr3t!Admin', 'admin', 'admin@sandbox.example'),
  ('alice', 'alice123', 'customer', 'alice@sandbox.example'),
  ('bob', 'b0b-pass', 'customer', 'bob@sandbox.example');
CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, price REAL);
INSERT INTO products (name, price) VALUES ('Blue mug', 299), ('Red mug', 349), ('Notebook', 120), ('Desk lamp', 1499);
`;

async function freshDb() {
  SQL ||= await initSqlJs();
  const db = new SQL.Database();
  db.exec(SEED);
  return db;
}
const rowsOf = (result) => (result ? result.values.map((v) => Object.fromEntries(result.columns.map((c, i) => [c, v[i]]))) : []);

/** mode 'vulnerable' builds SQL by joining strings; mode 'safe' uses a prepared statement with placeholders. */
export async function sandboxLogin({ username, password, mode }) {
  const db = await freshDb();
  try {
    if (mode === 'safe') {
      const query = 'SELECT id, username, role FROM users WHERE username = ? AND password = ?';
      const stmt = db.prepare(query);
      stmt.bind([username, password]);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      stmt.free();
      return { query, params: [username, password], rows, loggedInAs: rows[0]?.username || null };
    }
    const query = `SELECT id, username, role FROM users WHERE username = '${username}' AND password = '${password}'`;
    try {
      const results = db.exec(query);
      const rows = rowsOf(results.at(-1));
      return { query, rows, loggedInAs: rows[0]?.username || null };
    } catch (error) {
      return { query, rows: [], loggedInAs: null, error: `SQL error: ${error.message}` };
    }
  } finally { db.close(); }
}

export async function sandboxSearch({ q, mode }) {
  const db = await freshDb();
  try {
    if (mode === 'safe') {
      const query = 'SELECT name, price FROM products WHERE name LIKE ?';
      const stmt = db.prepare(query);
      stmt.bind([`%${q}%`]);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      stmt.free();
      return { query, params: [`%${q}%`], rows };
    }
    const query = `SELECT name, price FROM products WHERE name LIKE '%${q}%'`;
    try { return { query, rows: rowsOf(db.exec(query).at(-1)) }; } catch (error) { return { query, rows: [], error: `SQL error: ${error.message}` }; }
  } finally { db.close(); }
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A search results page that reflects the query. Always served in a CSP sandbox (opaque origin, no access to TestPilot). */
export function xssPage(q, mode) {
  const shown = mode === 'escaped' ? escapeHtml(q) : q;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Sandbox shop search</title>
<style>body{font-family:system-ui,sans-serif;margin:16px;color:#0f172a}code{background:#f1f5f9;padding:2px 4px}</style></head>
<body><h3>Sandbox Shop</h3><p>Search results for: ${shown}</p><p>No products found.</p>
<p style="color:#64748b;font-size:12px">Mode: <code>${mode}</code></p></body></html>`;
  const csp = mode === 'csp'
    ? "default-src 'none'; img-src * data:; style-src 'unsafe-inline'; sandbox allow-scripts" // no script-src: inline scripts and handlers are blocked
    : "default-src 'none'; script-src 'unsafe-inline'; img-src * data:; style-src 'unsafe-inline'; sandbox allow-scripts";
  return { html, csp };
}
