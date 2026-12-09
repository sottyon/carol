# Carol's 80th: trip vote (`/trip/`)

- `index.html` is the family landing page. Visitors enter their first name and the family trip password, then explore destinations (stays with stats, Google Flights search and saved fares from their airport, and a per-person price estimate), rank their top three, tick dates, vote and see live results. The site address (`/`) redirects here.
- `admin.html` is the password-protected editor: add destinations, paste an Airbnb, hotel or flight link to auto-fill details for a destination, add date options, edit page text, review or hide votes, and change the family trip password and the admin password.
- `supabase/functions/link-reader/` is the edge function that opens a pasted link and extracts details. It checks the admin password before doing anything.
- `../old-site.html` is the previous home page, kept for reference.

All data lives in the dedicated Supabase project `carol-80th-trip`. Tables are locked down. The pages call only password-checked database functions (`trip_*` for the family, `admin_*` for the admin), so options, dates and votes are not readable without the trip password. Passwords are stored only as bcrypt hashes, never in this repo. The publishable key in the HTML is meant to be public.

Some sites (Airbnb especially) block automatic reading. When that happens the link reader keeps whatever is in the link itself (dates, guest count) and the admin fills in the rest by hand.
