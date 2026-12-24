// Local fallback config.
// On Vercel, scripts/build-web.mjs automatically injects SUPABASE_URL and SUPABASE_ANON_KEY
// from your Vercel Environment Variables (never commit a service_role key!).
export const PASSKIT_CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  SITE_URL: 'https://pass-kit-alpha.vercel.app',
};
