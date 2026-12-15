import { createClient } from "@supabase/supabase-js";
import "../js/config/supabase-config.js";

const config = window.PELERINAGE_SUPABASE_CONFIG;

export const supabaseClient =
  config?.url && config.publishableKey
    ? createClient(config.url, config.publishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;
