/* Remote station config. The key below is the public publishable key.
   Never put a service-role key in this file. If the station server does not
   answer, sign-in says so and the demo roster on this device still works. */
self.VATC_CONFIG = {
  useSupabase: true,
  supabaseUrl: 'https://jjvbfasxkcthmmyfwgcj.supabase.co',
  supabasePublishableKey: 'sb_publishable_tmWYtw45y1ZNw0pvFNKswQ_JsP9o8Xm',
  workerUrl: 'https://vector-build.vector-atc.workers.dev'
};
