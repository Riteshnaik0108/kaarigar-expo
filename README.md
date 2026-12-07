# Kaarigar Expo – Mela Registration Platform

A server-rendered web app for a mela (an exhibition where artisans showcase their crafts) with three roles: **Admin**, **Kaarigar** (artisan) and **Visitor**.

**Stack:** Node.js, Express, EJS templates, SQLite (better-sqlite3), express-session, bcryptjs, multer (photo upload).
Pages are rendered on the server, so they are fast and crawlable without JavaScript.

## Run locally
```bash
npm install
npm start          # http://localhost:3000
```
Optional env vars: `PORT`, `SESSION_SECRET`, `BASE_URL`, `DB_PATH`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.

Admin (event company) logs in at **/admin/login** (link in the header and footer). A default admin is seeded on first run: **admin@kaarigar.expo / admin123** (override with the env vars above, and change it in production).

## Features
- **Admin:** create events (name, date, location, description); see all registered kaarigars; per event, approve or reject kaarigar applications; see visitors who RSVPed.
- **Kaarigar:** register with name, craft type, description and optional photo; apply to upcoming events; dashboard shows each application as pending / approved / rejected.
- **Public gallery:** "Meet the Kaarigars" page and a featured-artisans section on the home page, both with a craft-type filter (also on each event page).
- **Visitor:** browse upcoming events; register/RSVP (and cancel); see the approved kaarigars for each event.
- **Responsive:** mobile-first CSS, grid cards, scrollable tables.
- **SEO:** semantic HTML, unique `<title>` and meta description per page, canonical and Open Graph tags, schema.org `Event` JSON-LD, `sitemap.xml`, `robots.txt`; private pages are `noindex`.
- **Auth:** email + password, hashed with bcrypt, session cookie, role-based route guards.

## Assumptions
- A kaarigar registers once (profile) and then applies to each event separately; admin approval is per event.
- Only approved kaarigars are shown publicly on an event page.
- Past events are hidden from the listing and closed for RSVP/applications.
- Admin accounts are not self-registered (seeded instead).

## Built vs. skipped
Built: everything above.
Skipped for time: CSRF tokens, rate limiting, password reset / email verification, editing or deleting events and profiles, image resizing, pagination, automated tests, a persistent session store (the default in-memory store resets on restart).

## Deploying
Any Node host works (Render, Railway, Fly.io). Start command `npm start`. Because SQLite and uploads live on disk (`data/`, `uploads/`), attach a persistent disk/volume to those folders, and set `SESSION_SECRET` and `BASE_URL`.
