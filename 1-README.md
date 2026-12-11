# SUAS Portal

Web portal with QR check-in, built on React 19 + Vite + Tailwind 4, with Supabase as the backend.

## Stack
- React 19 + TypeScript, Vite 8, Tailwind 4
- Supabase (auth + Postgres) — schema in `supabase_schema.sql`
- QR generation and scanning: `qrcode.react`, `html5-qrcode`

## Run locally
```bash
git clone https://github.com/u0sf/suas-portal
cd suas-portal
npm install
# create .env with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

## Database
Run `supabase_schema.sql` in the Supabase SQL editor. It creates the tables and policies the app expects.

## Main flow
[one line: who signs in, what they scan, what gets recorded]

## Screenshots
[add 2 screenshots: the check-in screen and the admin view]
