import { createClient } from '@supabase/supabase-js';
import { INITIAL_PRODUCTS, INITIAL_TICKETS } from './data/mockData';

const supabaseUrl = String(import.meta.env?.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = String(import.meta.env?.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseUrl !== 'https://your-project.supabase.co'
);

const SUPABASE_CONFIG_ERROR_MSG =
  '[Supabase] Missing required VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variables.';

let hasLoggedMissingConfig = false;
const logMissingSupabaseConfig = () => {
  if (hasLoggedMissingConfig) return;
  hasLoggedMissingConfig = true;
  if (typeof console !== 'undefined' && typeof console.error === 'function') {
    console.error(SUPABASE_CONFIG_ERROR_MSG);
  }
};

const createMissingConfigError = () => ({
  message: SUPABASE_CONFIG_ERROR_MSG,
  code: 'SUPABASE_NOT_CONFIGURED',
  status: 503
});

const createUnconfiguredQueryBuilder = () => {
  const result = {
    data: null,
    error: createMissingConfigError(),
    count: 0,
    status: 503,
    statusText: 'Service Unavailable'
  };

  const proxy = new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop === 'symbol') return undefined;
        if (prop === 'then') {
          return (onFulfilled, onRejected) => Promise.resolve(result).then(onFulfilled, onRejected);
        }
        if (prop === 'catch') {
          return (onRejected) => Promise.resolve(result).catch(onRejected);
        }
        if (prop === 'finally') {
          return (onFinally) => Promise.resolve(result).finally(onFinally);
        }
        return () => proxy;
      }
    }
  );

  return proxy;
};

const createUnconfiguredChannel = () => {
  const channelStub = {
    on() {
      return channelStub;
    },
    subscribe(callback) {
      if (typeof callback === 'function') {
        const err = createMissingConfigError();
        if (typeof queueMicrotask === 'function') {
          queueMicrotask(() => callback('CHANNEL_ERROR', err));
        } else {
          Promise.resolve().then(() => callback('CHANNEL_ERROR', err));
        }
      }
      return channelStub;
    },
    unsubscribe: async () => 'ok',
    send: async () => 'error',
    track: async () => 'error',
    untrack: async () => 'error'
  };
  return channelStub;
};

const createUnconfiguredSupabaseClient = () => {
  const authBase = {
    async getSession() {
      logMissingSupabaseConfig();
      return { data: { session: null }, error: createMissingConfigError() };
    },
    async getUser() {
      logMissingSupabaseConfig();
      return { data: { user: null }, error: createMissingConfigError() };
    },
    onAuthStateChange() {
      logMissingSupabaseConfig();
      return { data: { subscription: { unsubscribe: () => {} } } };
    },
    async signOut() {
      return { error: null };
    }
  };

  const authProxy = new Proxy(authBase, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'symbol') return undefined;
      return async () => {
        logMissingSupabaseConfig();
        return { data: { user: null, session: null }, error: createMissingConfigError() };
      };
    }
  });

  const storageBucketStub = () => ({
    upload: async () => ({ data: null, error: createMissingConfigError() }),
    update: async () => ({ data: null, error: createMissingConfigError() }),
    remove: async () => ({ data: null, error: createMissingConfigError() }),
    list: async () => ({ data: [], error: createMissingConfigError() }),
    download: async () => ({ data: null, error: createMissingConfigError() }),
    createSignedUrl: async () => ({ data: null, error: createMissingConfigError() }),
    createSignedUrls: async () => ({ data: [], error: createMissingConfigError() }),
    getPublicUrl: () => ({ data: { publicUrl: '' } })
  });

  return {
    isStub: true,
    from() {
      logMissingSupabaseConfig();
      return createUnconfiguredQueryBuilder();
    },
    rpc() {
      logMissingSupabaseConfig();
      return createUnconfiguredQueryBuilder();
    },
    schema() {
      logMissingSupabaseConfig();
      return {
        from: () => createUnconfiguredQueryBuilder(),
        rpc: () => createUnconfiguredQueryBuilder()
      };
    },
    channel() {
      logMissingSupabaseConfig();
      return createUnconfiguredChannel();
    },
    removeChannel: async () => 'ok',
    removeAllChannels: async () => [],
    getChannels: () => [],
    auth: authProxy,
    storage: {
      from() {
        logMissingSupabaseConfig();
        return storageBucketStub();
      }
    },
    functions: {
      async invoke() {
        logMissingSupabaseConfig();
        return { data: null, error: createMissingConfigError() };
      }
    }
  };
};

if (!isSupabaseConfigured && typeof window !== 'undefined') {
  logMissingSupabaseConfig();
}

const PRODUCT_LIGHT_COLUMNS =
  'id, barcode, code, name, price, price_with_vat, supplier_name, brand_name, unit_name, image_url, is_verified, ae_name, ae_email, company, sku_versions, default_version_id, barcode_role, replaces_barcode, replaced_by_barcode, created_at, updated_at';

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : createUnconfiguredSupabaseClient();

// Local Storage Fallback Helpers
const STORAGE_KEYS = {
  PRODUCTS: 'wholesale_rma_products_v2',
  TICKETS: 'wholesale_rma_tickets_v2',
  SETTINGS: 'wholesale_rma_settings_v2'
};

export const getLocalProducts = () => {
  try {
    const cached = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
    if (!cached) {
      localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(INITIAL_PRODUCTS));
      return INITIAL_PRODUCTS;
    }
    return JSON.parse(cached);
  } catch (err) {
    console.warn('Error reading local products fallback:', err);
    return INITIAL_PRODUCTS;
  }
};

export const getLocalTickets = () => {
  try {
    const cached = localStorage.getItem(STORAGE_KEYS.TICKETS);
    if (!cached) {
      localStorage.setItem(STORAGE_KEYS.TICKETS, JSON.stringify(INITIAL_TICKETS));
      return INITIAL_TICKETS;
    }
    return JSON.parse(cached);
  } catch (err) {
    console.warn('Error reading local tickets fallback:', err);
    return INITIAL_TICKETS;
  }
};

export const saveLocalTickets = (tickets) => {
  try {
    localStorage.setItem(STORAGE_KEYS.TICKETS, JSON.stringify(tickets));
  } catch (err) {
    console.error('Failed to save to local storage:', err);
  }
};

// Unified Data Access Layer (Supabase + Local Fallback)

export const rmaApi = {
  async testConnection() {
    if (!isSupabaseConfigured) {
      return { 
        connected: false, 
        message: 'Offline Mock Mode active.'
      };
    }
    try {
      const { data, error } = await supabase.from('products').select('count', { count: 'exact', head: true });
      if (error) throw error;
      return {
        connected: true,
        mode: 'live',
        message: 'Connected to Supabase Database.'
      };
    } catch (err) {
      return {
        connected: false,
        mode: 'offline',
        message: `Supabase unreachable (${err.message || 'Network notice'}). Local storage active.`
      };
    }
  },

  async getProducts(limit = 2000) {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('products')
          .select(PRODUCT_LIGHT_COLUMNS)
          .order('updated_at', { ascending: false })
          .limit(limit);
        if (!error && data && data.length > 0) {
          return data;
        }
      } catch (e) {
        console.warn('Supabase products fetch failed, using local fallback:', e);
      }
    }
    return getLocalProducts();
  },

  /**
   * Fast Barcode / SKU Lookup:
   * 1. Check Supabase products table
   * 2. If not found, check local verified catalog
   */
  async findProductByBarcode(barcode) {
    const cleanBarcode = String(barcode).trim();
    if (!cleanBarcode) return null;

    // 1. Secure Serverless Proxy (/api/v1/products/lookup)
    try {
      const res = await fetch(`/api/v1/products/lookup?barcode=${encodeURIComponent(cleanBarcode)}`, {
        headers: { 'Accept': 'application/json' }
      });
      if (res && res.ok) {
        const json = await res.json();
        if (json.success && json.found && json.product) {
          return json.product;
        }
      }
    } catch (e) {}

    // 2. Direct Supabase lookup fallback
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('products')
          .select(PRODUCT_LIGHT_COLUMNS)
          .eq('barcode', cleanBarcode)
          .maybeSingle();

        if (!error && data) {
          return data;
        }
      } catch (e) {
        console.warn('Supabase barcode lookup failed, checking local catalog:', e);
      }
    }

    // 3. Local catalog fallback
    const localProds = getLocalProducts();
    return localProds.find(p => 
      String(p.barcode).trim().toLowerCase() === cleanBarcode.toLowerCase() ||
      String(p.sku || p.code || '').trim().toLowerCase() === cleanBarcode.toLowerCase()
    ) || null;
  },

  async searchLiveProducts(query, limit = 15) {
    if (!query) return [];
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('products')
          .select(PRODUCT_LIGHT_COLUMNS)
          .or(`name.ilike.%${query}%,barcode.ilike.%${query}%`)
          .limit(limit);
        if (!error && data) return data;
      } catch (e) {}
    }
    return getLocalProducts().filter(p => 
      (p.name && p.name.toLowerCase().includes(query.toLowerCase())) ||
      (p.barcode && p.barcode.includes(query))
    ).slice(0, limit);
  },

  async getLiveSuppliers(limit = 100) {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase.from('products').select('supplier_name').limit(limit);
        if (!error && data) {
          const list = Array.from(new Set(data.map(d => d.supplier_name).filter(Boolean)));
          return list.map((name, i) => ({ id: i + 1, name }));
        }
      } catch (e) {}
    }
    return [{ id: 1, name: 'Savemore' }];
  },

  async getTickets() {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('rma_tickets')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && data && data.length > 0) {
          return data;
        }
      } catch (e) {
        console.warn('Supabase tickets fetch failed, using local storage:', e);
      }
    }
    return getLocalTickets();
  },

  async createTicket(ticket) {
    // Attempt saving to Supabase
    let savedToSupabase = false;
    if (isSupabaseConfigured) {
      try {
        const { error } = await supabase.from('rma_tickets').insert([ticket]);
        if (!error) savedToSupabase = true;
      } catch (e) {
        console.warn('Supabase ticket insert failed, saving locally:', e);
      }
    }

    // Always update local storage for offline redundancy & instant UI reactivity
    const current = getLocalTickets();
    const updated = [ticket, ...current];
    saveLocalTickets(updated);

    return { ticket, savedToSupabase };
  },

  async updateTicket(id, updates) {
    if (isSupabaseConfigured) {
      try {
        await supabase.from('rma_tickets').update(updates).eq('id', id);
      } catch (e) {
        console.warn('Supabase ticket update failed, updating local storage:', e);
      }
    }

    const current = getLocalTickets();
    const updated = current.map(t => (t.id === id ? { ...t, ...updates } : t));
    saveLocalTickets(updated);
    return updated.find(t => t.id === id);
  },

  async uploadPhoto(file, rmaNumber = 'GENERAL') {
    if (!file) return null;

    // Helper: Client-side WebP compression (1280px max, 0.7 quality)
    const compress = (imgFile) => {
      if (!imgFile || !imgFile.type?.startsWith('image/') || imgFile.type === 'image/svg+xml') {
        return Promise.resolve(imgFile);
      }
      return new Promise((resolve) => {
        try {
          const img = new Image();
          const url = URL.createObjectURL(imgFile);
          img.onload = () => {
            URL.revokeObjectURL(url);
            let { width, height } = img;
            const maxDimension = 1280;
            if (width > maxDimension || height > maxDimension) {
              if (width > height) {
                height = Math.round((height * maxDimension) / width);
                width = maxDimension;
              } else {
                width = Math.round((width * maxDimension) / height);
                height = maxDimension;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            canvas.toBlob(
              (blob) => {
                if (blob) {
                  const cleanBase = imgFile.name ? imgFile.name.replace(/\.[^.]+$/, '') : 'photo';
                  resolve(new File([blob], `${cleanBase}.webp`, { type: 'image/webp', lastModified: Date.now() }));
                } else {
                  resolve(imgFile);
                }
              },
              'image/webp',
              0.7
            );
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(imgFile);
          };
          img.src = url;
        } catch (e) {
          resolve(imgFile);
        }
      });
    };

    const toBase64 = (f) => new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve('');
      reader.readAsDataURL(f);
    });

    try {
      const compressed = await compress(file);
      const base64Data = await toBase64(compressed);

      // 1. Primary: Google Drive serverless upload (with 1 automatic retry)
      let lastErrorMessage = '';
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const gdriveRes = await fetch('/api/upload-photo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileData: base64Data,
              fileName: compressed.name || `photo_${Date.now()}.webp`,
              mimeType: compressed.type || 'image/webp',
              rmaNumber
            })
          });
          if (gdriveRes.ok) {
            const json = await gdriveRes.json();
            const uploadedUrl = json.url || json.previewUrl;
            if (json.success && uploadedUrl && !/^data:image\//i.test(String(uploadedUrl))) {
              return uploadedUrl;
            }
          } else {
            lastErrorMessage = `Google Drive upload HTTP ${gdriveRes.status}`;
          }
        } catch (gdriveErr) {
          lastErrorMessage = gdriveErr?.message || 'Google Drive upload failed';
          console.warn(`Google Drive upload attempt ${attempt} failed:`, lastErrorMessage);
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 600));
        }
      }

      // 2. Secondary: Supabase Storage (never raw base64 into Postgres)
      if (isSupabaseConfigured && supabase) {
        try {
          const filename = `reports/${Date.now()}-${compressed.name ? compressed.name.replace(/[^a-zA-Z0-9.-]/g, '_') : 'photo.webp'}`;
          const { error } = await supabase.storage
            .from('rma-photos')
            .upload(filename, compressed, { cacheControl: '3600', upsert: true, contentType: compressed.type || 'image/webp' });

          if (!error) {
            const { data: publicData } = supabase.storage.from('rma-photos').getPublicUrl(filename);
            if (publicData?.publicUrl && !/^data:image\//i.test(String(publicData.publicUrl))) {
              return publicData.publicUrl;
            }
          } else {
            lastErrorMessage = error.message || lastErrorMessage;
          }
        } catch (e) {
          lastErrorMessage = e?.message || lastErrorMessage;
          console.warn('Supabase photo upload notice:', lastErrorMessage);
        }
      }

      // Never fall back to raw base64 data URLs (prevents Postgres egress bloat)
      throw new Error(
        `Photo upload failed (${lastErrorMessage || 'Google Drive and cloud storage unavailable'}). Please retry.`
      );
    } catch (err) {
      throw err instanceof Error
        ? err
        : new Error('Photo upload failed. Please retry.');
    }
  }
};
