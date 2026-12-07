const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const app = express();
app.set('view engine', 'ejs');
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 7 * 864e5 },
}));

const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(__dirname, 'uploads'),
    filename: (req, f, cb) => cb(null, crypto.randomBytes(10).toString('hex') + path.extname(f.originalname).toLowerCase()),
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, f, cb) => cb(null, /^image\/(png|jpe?g|webp)$/.test(f.mimetype)),
});

app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.flash = req.session.flash; delete req.session.flash;
  res.locals.baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
  res.locals.path = req.path;
  res.locals.title = 'Kaarigar Expo';
  res.locals.desc = 'Discover melas and meet the artisans (kaarigars) behind India’s traditional crafts.';
  next();
});
const flash = (req, type, msg) => { req.session.flash = { type, msg }; };
const need = (...roles) => (req, res, next) => {
  if (!req.session.user) { flash(req, 'error', 'Please log in first.'); return res.redirect(roles.includes('admin') ? '/admin/login' : '/login'); }
  if (roles.length && !roles.includes(req.session.user.role)) return res.status(403).render('error', { title: 'Not allowed', msg: 'You do not have access to this page.' });
  next();
};
const today = () => new Date().toISOString().slice(0, 10);

// ---------- public ----------
app.get('/', (req, res) => {
  const events = db.prepare(`SELECT e.*, (SELECT COUNT(*) FROM applications a WHERE a.event_id=e.id AND a.status='approved') AS kaarigars
    FROM events e WHERE date>=? ORDER BY date LIMIT 50`).all(today());
  const featured = db.prepare(`SELECT DISTINCT u.id, u.name, p.craft_type, p.description, p.photo FROM applications a
    JOIN users u ON u.id=a.user_id JOIN kaarigar_profiles p ON p.user_id=u.id WHERE a.status='approved' ORDER BY (p.photo IS NULL), u.id DESC LIMIT 6`).all();
  res.render('home', { events, featured });
});
app.get('/events', (req, res) => {
  const events = db.prepare(`SELECT e.*, (SELECT COUNT(*) FROM applications a WHERE a.event_id=e.id AND a.status='approved') AS kaarigars
    FROM events e WHERE date>=? ORDER BY date`).all(today());
  res.render('events', { events, title: 'Upcoming melas | Kaarigar Expo', desc: 'Browse upcoming melas and exhibitions and RSVP as a visitor.' });
});
app.get('/kaarigars', (req, res) => {
  const craft = (req.query.craft || '').trim();
  const crafts = db.prepare(`SELECT DISTINCT p.craft_type FROM kaarigar_profiles p JOIN applications a ON a.user_id=p.user_id AND a.status='approved' ORDER BY 1 COLLATE NOCASE`).all().map(r => r.craft_type);
  const kaarigars = db.prepare(`SELECT DISTINCT u.id, u.name, p.craft_type, p.description, p.photo FROM applications a
    JOIN users u ON u.id=a.user_id JOIN kaarigar_profiles p ON p.user_id=u.id
    WHERE a.status='approved' AND (?='' OR p.craft_type=? COLLATE NOCASE) ORDER BY u.name`).all(craft, craft);
  res.render('kaarigars', { kaarigars, crafts, craft, title: 'Meet the Kaarigars | Kaarigar Expo', desc: 'Artisans taking part in our exhibitions, from pottery to textiles.' });
});
app.get('/events/:id', (req, res) => {
  const ev = db.prepare('SELECT * FROM events WHERE id=?').get(req.params.id);
  if (!ev) return res.status(404).render('error', { title: 'Not found', msg: 'Event not found.' });
  const craft = (req.query.craft || '').trim();
  const all = db.prepare(`SELECT u.name, p.craft_type, p.description, p.photo FROM applications a
    JOIN users u ON u.id=a.user_id JOIN kaarigar_profiles p ON p.user_id=u.id
    WHERE a.event_id=? AND a.status='approved' ORDER BY u.name`).all(ev.id);
  const crafts = [...new Set(all.map(k => k.craft_type.trim()))].sort((a, b) => a.localeCompare(b));
  const kaarigars = craft ? all.filter(k => k.craft_type.trim().toLowerCase() === craft.toLowerCase()) : all;
  const u = req.session.user; let rsvped = false, application = null;
  if (u?.role === 'visitor') rsvped = !!db.prepare('SELECT 1 FROM rsvps WHERE event_id=? AND user_id=?').get(ev.id, u.id);
  if (u?.role === 'kaarigar') application = db.prepare('SELECT status FROM applications WHERE event_id=? AND user_id=?').get(ev.id, u.id);
  res.render('event', { ev, kaarigars, crafts, craft, total: all.length, rsvped, application, past: ev.date < today(),
    title: `${ev.name} | Kaarigar Expo`, desc: `${ev.name} on ${ev.date} at ${ev.location}. ${all.length} artisans taking part.` });
});

// ---------- auth ----------
app.get('/register', (req, res) => res.render('register', { title: 'Join | Kaarigar Expo', form: {}, desc: 'Register as a visitor or a kaarigar.' }));
app.post('/register', upload.single('photo'), (req, res) => {
  const { name, email, password, role, craft_type, description } = req.body;
  const form = { name, email, role, craft_type, description };
  const fail = m => res.status(400).render('register', { title: 'Join', form, error: m, desc: '' });
  if (!['visitor', 'kaarigar'].includes(role)) return fail('Choose a role.');
  if (!name?.trim() || !/^\S+@\S+\.\S+$/.test(email || '')) return fail('Enter a valid name and email.');
  if ((password || '').length < 6) return fail('Password must be at least 6 characters.');
  if (role === 'kaarigar' && !craft_type?.trim()) return fail('Craft type is required for kaarigars.');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email.toLowerCase())) return fail('That email is already registered.');
  const tx = db.transaction(() => {
    const id = db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES (?,?,?,?)')
      .run(name.trim(), email.toLowerCase(), bcrypt.hashSync(password, 10), role).lastInsertRowid;
    if (role === 'kaarigar') db.prepare('INSERT INTO kaarigar_profiles(user_id,craft_type,description,photo) VALUES (?,?,?,?)')
      .run(id, craft_type.trim(), (description || '').slice(0, 500), req.file ? req.file.filename : null);
    return id;
  });
  const id = tx();
  req.session.user = { id, name: name.trim(), role };
  flash(req, 'ok', 'Welcome to Kaarigar Expo!');
  res.redirect(role === 'kaarigar' ? '/kaarigar' : '/events');
});
app.get('/login', (req, res) => res.render('login', { title: 'Log in | Kaarigar Expo', desc: 'Log in to Kaarigar Expo.' }));
app.post('/login', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE email=?').get((req.body.email || '').toLowerCase());
  if (!u || !bcrypt.compareSync(req.body.password || '', u.password_hash)) {
    return res.status(401).render('login', { title: 'Log in', desc: '', error: 'Wrong email or password.' });
  }
  req.session.regenerate(() => {
    req.session.user = { id: u.id, name: u.name, role: u.role };
    res.redirect(u.role === 'admin' ? '/admin' : u.role === 'kaarigar' ? '/kaarigar' : '/events');
  });
});
app.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

// ---------- visitor ----------
app.post('/events/:id/rsvp', need('visitor'), (req, res) => {
  const ev = db.prepare('SELECT id FROM events WHERE id=?').get(req.params.id);
  if (!ev) return res.sendStatus(404);
  db.prepare('INSERT OR IGNORE INTO rsvps(event_id,user_id) VALUES (?,?)').run(ev.id, req.session.user.id);
  flash(req, 'ok', 'You are registered for this event.');
  res.redirect('/events/' + ev.id);
});
app.post('/events/:id/cancel-rsvp', need('visitor'), (req, res) => {
  db.prepare('DELETE FROM rsvps WHERE event_id=? AND user_id=?').run(req.params.id, req.session.user.id);
  flash(req, 'ok', 'RSVP cancelled.'); res.redirect('/events/' + req.params.id);
});

// ---------- kaarigar ----------
app.get('/kaarigar', need('kaarigar'), (req, res) => {
  const me = req.session.user.id;
  const profile = db.prepare('SELECT * FROM kaarigar_profiles WHERE user_id=?').get(me);
  const applications = db.prepare(`SELECT a.status, e.id event_id, e.name, e.date, e.location FROM applications a
    JOIN events e ON e.id=a.event_id WHERE a.user_id=? ORDER BY e.date`).all(me);
  const open = db.prepare(`SELECT * FROM events WHERE date>=? AND id NOT IN (SELECT event_id FROM applications WHERE user_id=?) ORDER BY date`).all(today(), me);
  res.render('kaarigar', { profile, applications, open, title: 'My dashboard | Kaarigar Expo', desc: '' });
});
app.post('/events/:id/apply', need('kaarigar'), (req, res) => {
  const ev = db.prepare('SELECT id,date FROM events WHERE id=?').get(req.params.id);
  if (!ev || ev.date < today()) return res.status(400).render('error', { title: 'Closed', msg: 'This event is not open for applications.' });
  db.prepare('INSERT OR IGNORE INTO applications(event_id,user_id) VALUES (?,?)').run(ev.id, req.session.user.id);
  flash(req, 'ok', 'Application sent. The admin will review it.');
  res.redirect('/kaarigar');
});

// ---------- admin ----------
app.get('/admin/login', (req, res) => {
  if (req.session.user?.role === 'admin') return res.redirect('/admin');
  res.render('login', { title: 'Admin login | Kaarigar Expo', desc: '', admin: true });
});
app.post('/admin/login', (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE email=? AND role='admin'").get((req.body.email || '').toLowerCase());
  if (!u || !bcrypt.compareSync(req.body.password || '', u.password_hash)) {
    return res.status(401).render('login', { title: 'Admin login | Kaarigar Expo', desc: '', admin: true, error: 'Wrong admin email or password.' });
  }
  req.session.regenerate(() => { req.session.user = { id: u.id, name: u.name, role: 'admin' }; res.redirect('/admin'); });
});
app.get('/admin', need('admin'), (req, res) => {
  const events = db.prepare(`SELECT e.*,
    (SELECT COUNT(*) FROM applications WHERE event_id=e.id AND status='pending') pending,
    (SELECT COUNT(*) FROM applications WHERE event_id=e.id AND status='approved') approved,
    (SELECT COUNT(*) FROM rsvps WHERE event_id=e.id) visitors FROM events e ORDER BY date DESC`).all();
  const kaarigars = db.prepare(`SELECT u.id,u.name,u.email,p.craft_type,p.description,p.photo FROM users u
    JOIN kaarigar_profiles p ON p.user_id=u.id ORDER BY u.id DESC`).all();
  const pending = db.prepare(`SELECT a.id, e.id event_id, e.name event_name, u.name, u.email, p.craft_type, p.description, p.photo
    FROM applications a JOIN events e ON e.id=a.event_id JOIN users u ON u.id=a.user_id
    JOIN kaarigar_profiles p ON p.user_id=u.id WHERE a.status='pending' ORDER BY a.id`).all();
  res.render('admin', { events, kaarigars, pending, title: 'Admin | Kaarigar Expo', desc: '' });
});
app.post('/admin/events', need('admin'), (req, res) => {
  const { name, date, location, description } = req.body;
  if (!name?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !location?.trim()) {
    flash(req, 'error', 'Name, a valid date and location are required.'); return res.redirect('/admin');
  }
  db.prepare('INSERT INTO events(name,date,location,description) VALUES (?,?,?,?)').run(name.trim(), date, location.trim(), (description || '').slice(0, 1000));
  flash(req, 'ok', 'Event created.'); res.redirect('/admin');
});
app.get('/admin/events/:id', need('admin'), (req, res) => {
  const ev = db.prepare('SELECT * FROM events WHERE id=?').get(req.params.id);
  if (!ev) return res.status(404).render('error', { title: 'Not found', msg: 'Event not found.' });
  const applications = db.prepare(`SELECT a.id,a.status,u.name,u.email,p.craft_type,p.description,p.photo FROM applications a
    JOIN users u ON u.id=a.user_id JOIN kaarigar_profiles p ON p.user_id=u.id WHERE a.event_id=?
    ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.id`).all(ev.id);
  const visitors = db.prepare(`SELECT u.name,u.email,r.created_at FROM rsvps r JOIN users u ON u.id=r.user_id WHERE r.event_id=? ORDER BY r.id`).all(ev.id);
  res.render('admin-event', { ev, applications, visitors, title: ev.name + ' | Admin', desc: '' });
});
app.post('/admin/applications/:id/:action', need('admin'), (req, res) => {
  const status = { approve: 'approved', reject: 'rejected' }[req.params.action];
  if (!status) return res.sendStatus(400);
  const a = db.prepare('SELECT event_id FROM applications WHERE id=?').get(req.params.id);
  if (!a) return res.sendStatus(404);
  db.prepare('UPDATE applications SET status=? WHERE id=?').run(status, req.params.id);
  res.redirect(req.body.back === 'dash' ? '/admin' : '/admin/events/' + a.event_id);
});

// ---------- seo ----------
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /kaarigar\nSitemap: ${res.locals.baseUrl}/sitemap.xml\n`));
app.get('/sitemap.xml', (req, res) => {
  const b = res.locals.baseUrl;
  const urls = ['/', '/events', '/kaarigars', ...db.prepare('SELECT id FROM events').all().map(e => '/events/' + e.id)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(u => `<url><loc>${b}${u}</loc></url>`).join('')}</urlset>`);
});

app.use((req, res) => res.status(404).render('error', { title: 'Not found', msg: 'Page not found.' }));
app.use((err, req, res, next) => { console.error(err); res.status(500).render('error', { title: 'Error', msg: 'Something went wrong.' }); });

const port = process.env.PORT || 3000;
if (require.main === module) app.listen(port, () => console.log('Kaarigar Expo running on http://localhost:' + port));
module.exports = app;
