import { createClient } from "@supabase/supabase-js";

const env = typeof import.meta !== "undefined" && import.meta.env ? import.meta.env : {};

const supabaseUrl = String(env.VITE_SUPABASE_URL || "").trim();
const supabaseKey = String(
  env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || ""
).trim();

const parecePlaceholder =
  !supabaseUrl ||
  !supabaseKey ||
  supabaseUrl.includes("SEU-PROJETO") ||
  supabaseKey.includes("sua-chave-publica");

export const isSupabaseConfigured = !parecePlaceholder;

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : null;
