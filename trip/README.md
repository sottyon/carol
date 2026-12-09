# Carol's 80th: trip vote (`/trip/`)

- `index.html` is the family page: browse options, rank picks, tick dates, vote, live results. No login.
- `admin.html` is the password-protected editor: paste an Airbnb, hotel or flight link to auto-fill details, add date options, edit page text, review or remove votes, and change the admin password.
- `supabase/functions/link-reader/` is the edge function that opens a pasted link and extracts details (title, photo, location, bedrooms, rating, dates, flight route). It checks the admin password before doing anything.

All data lives in the dedicated Supabase project `carol-80th-trip` (separate from other projects). Tables are locked down; the pages talk only to password-checked or vote-only database functions. The publishable key in the HTML is meant to be public. The admin password is never stored in this repo (only a bcrypt hash in the database).

Some sites (Airbnb especially) block automatic reading. When that happens the link reader keeps whatever is in the link itself (dates, guest count) and the admin fills in the rest by hand.
