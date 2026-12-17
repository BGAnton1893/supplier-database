# Supplier database

The website at https://butler-globe-suppliers.netlify.app

- `public/` is the site. Every push to `main` publishes it through Netlify.
- `supabase/database.sql` is the structure and access rules of the database.
- `supabase/claude-function.ts` is the `claude` Edge Function.

Suppliers, passwords and the Claude API key are not kept here. They live in Supabase.
Each publish uses 15 of the 300 monthly credits on Netlify's free plan, so group changes into one push.
