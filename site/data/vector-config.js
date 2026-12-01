/* Remote station config. useSupabase stays false until the schema is applied
   and the two demo Auth users exist. While false, sign-in keeps using
   data/mock-users.json. The key below is the public publishable key.
   Never put a service-role key in this file. */
self.VATC_CONFIG = {
  useSupabase: false,
  supabaseUrl: 'https://jjvbfasxkcthmmyfwgcj.supabase.co',
  supabasePublishableKey: 'sb_publishable_tmWYtw45y1ZNw0pvFNKswQ_JsP9o8Xm',
  workerUrl: ''
};
