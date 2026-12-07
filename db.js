const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
require('fs').mkdirSync(path.join(__dirname,'data'),{recursive:true});
const db = new Database(process.env.DB_PATH || path.join(__dirname, 'data', 'expo.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','kaarigar','visitor')));
CREATE TABLE IF NOT EXISTS kaarigar_profiles(
  user_id INTEGER PRIMARY KEY REFERENCES users(id), craft_type TEXT NOT NULL,
  description TEXT, photo TEXT);
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL, location TEXT NOT NULL,
  description TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS applications(
  id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(event_id,user_id));
CREATE TABLE IF NOT EXISTS rsvps(
  id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(event_id,user_id));
`);
const email = process.env.ADMIN_EMAIL || 'admin@kaarigar.expo';
if (!db.prepare('SELECT 1 FROM users WHERE role=?').get('admin')) {
  db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES (?,?,?,?)')
    .run('Admin', email, bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'admin123', 10), 'admin');
}
module.exports = db;
