import { createClient } from '@supabase/supabase-js';

// Dummy WebSocket class to avoid Node.js Realtime WebSocket instantiation error in serverless environments
class NoopWebSocketTransport {}

/**
 * Free-Tier Connection Optimization:
 * Serverless lambdas run over HTTPS/PostgREST.
 * Caching on globalThis reuses TCP/TLS connections and HTTP keep-alive agents across warm Vercel invocations,
 * preventing connection spikes against Supabase's free-tier pool.
 * Note: If using direct PostgreSQL connections (e.g. pg / prisma), use Supavisor Transaction Pooler port 6543.
 *
 * Requires SUPABASE_URL / VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY
 * from environment variables — zero hardcoded project URL or key fallbacks.
 */
function getSupabaseClient() {
  if (globalThis._supabaseServerlessClient) {
    return globalThis._supabaseServerlessClient;
  }

  const supabaseUrl = String(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const supabaseKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      'Missing required Supabase environment variables (SUPABASE_URL / VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY).'
    );
  }

  const client = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    realtime: {
      transport: NoopWebSocketTransport,
    },
  });

  globalThis._supabaseServerlessClient = client;
  return client;
}

export const supabase = new Proxy(
  {},
  {
    get(_target, prop) {
      const client = getSupabaseClient();
      const value = client[prop];
      return typeof value === 'function' ? value.bind(client) : value;
    },
  }
);


