/* Service-role client for Edge Functions. The key comes from the platform.
   Never read it from the request and never return it. */
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

function serviceKey() {
  const direct = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY') || '';
  if (direct) return direct;
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS') || '';
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    return parsed && parsed.default ? String(parsed.default) : '';
  } catch (e) {
    return '';
  }
}

function serviceClient() {
  const url = Deno.env.get('SUPABASE_URL') || '';
  const key = serviceKey();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

export { serviceClient };
