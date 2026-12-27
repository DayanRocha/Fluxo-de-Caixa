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

// Fetch com timeout e retry automático para lidar com oscilações em dados móveis (4G/5G)
async function fetchComRetry(input, init = {}) {
  const maxTentativas = 3;
  const timeoutMs = 15000;
  let ultimoErro = null;

  for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const sinalExterno = init.signal;
      if (sinalExterno) {
        if (sinalExterno.aborted) controller.abort();
        else sinalExterno.addEventListener("abort", () => controller.abort(), { once: true });
      }

      const resposta = await fetch(input, {
        ...init,
        signal: controller.signal
      });
      clearTimeout(timer);
      return resposta;
    } catch (err) {
      clearTimeout(timer);
      ultimoErro = err;
      if (init.signal?.aborted || tentativa === maxTentativas) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, tentativa * 700));
    }
  }

  throw ultimoErro || new Error("Falha de conexão");
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      global: {
        fetch: fetchComRetry
      },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : null;
