import { supabase } from '../supabaseClient';

const AUTH_STORAGE_KEY = 'rma_portal_admin_session';
const HR_API_KEY_STORAGE = 'pingcon_hr_api_key';

const EMPLOYEES_CACHE_TTL_MS = 300_000;
let employeesCache = null;
let employeesCacheAt = 0;
let employeesInFlight = null;

function invalidateEmployeesCache() {
  employeesCache = null;
  employeesCacheAt = 0;
}

// Default initial company employee directory (Strictly Company Emails)
const DEFAULT_EMPLOYEES = [
  {
    name: 'Danilo Alvaro Jr. (Super Admin)',
    email: 'finance2@keysysincorporated.com',
    role: 'super_admin',
    is_active: true,
    department: 'Finance Systems / IT'
  },
  {
    name: 'Alleli F. Almaida',
    email: 'alleli.almaida@ph.keysys.com',
    role: 'admin',
    is_active: true,
    department: 'Finance'
  },
  {
    name: 'Analiza B. Benosa',
    email: 'finance@a2z2go.net',
    role: 'admin',
    is_active: true,
    department: 'Finance'
  },
  {
    name: 'Glencel O. Azogue',
    email: 'accountspayable@keysysincorporated.com',
    role: 'admin',
    is_active: true,
    department: 'Accounts Payable'
  },
  {
    name: 'Jarmen A. Cachero',
    email: 'finance4@keysysincorporated.com',
    role: 'admin',
    is_active: true,
    department: 'Finance Systems'
  },
  {
    name: 'Mark John A. Aquino',
    email: 'mark.aquino@a2z2go.net',
    role: 'admin',
    is_active: true,
    department: 'A2Z2GO Procurement'
  },
  {
    name: 'Ralph Raven A. Alido',
    email: 'ralph.alido@a2z2go.net',
    role: 'admin',
    is_active: true,
    department: 'A2Z2GO Operations'
  },
  {
    name: 'Mary T. Gan',
    email: 'mgan@pingconmarketing.com',
    role: 'admin',
    is_active: true,
    department: 'Executive Management'
  },
  {
    name: 'Aila Marie B. Bacsal',
    email: 'aila.bacsal@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Warehouse'
  },
  {
    name: 'Daniel M. Alcantara',
    email: 'daniel.alcantara@pingcon.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Sales'
  },
  {
    name: 'Jeffrey U. Amandy',
    email: 'jeffrey.amandy@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Karen Joy R. Amarille',
    email: 'karen.amarille@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Inna V. Amparo',
    email: 'inna.amparo@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Kimberly Joie F. Antazo',
    email: 'kimeberly.antazo@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Michael R. Arcangel',
    email: 'michael.arcangel@keysysincorporated.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Gilbert S. Arevalo',
    email: 'gilbert.arevalo@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'John Raymond A. Azuela',
    email: 'john.azuela@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'James Christian A. Baldosa',
    email: 'james.baldosa@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Marifel M. Balonzo',
    email: 'marifel.mata@pingcon.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Luisito Barnuevo',
    email: 'luisito.barnuevo@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Jade Martin Batula',
    email: 'jade.batula@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Bless P. Bautista',
    email: 'bless.bautista@pingcon.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Grace C. Cabanela',
    email: 'grace.cabanela@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Mary Jane N. Cerezo',
    email: 'mary.cerezo@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  },
  {
    name: 'Mario U. Cernias',
    email: 'mario.cernias@ph.keysys.com',
    role: 'inventory_staff',
    is_active: true,
    department: 'Pingcon Operations'
  }
];

// Cross-tab broadcast channel for instantaneous authentication synchronization
const authChannel = typeof window !== 'undefined' && window.BroadcastChannel 
  ? new BroadcastChannel('rma_auth_bus') 
  : null;

export const authService = {
  getHrApiKey() {
    return localStorage.getItem(HR_API_KEY_STORAGE) || import.meta.env.VITE_HR_API_KEY || '';
  },

  setHrApiKey(key) {
    if (key) localStorage.setItem(HR_API_KEY_STORAGE, key.trim());
    else localStorage.removeItem(HR_API_KEY_STORAGE);
  },

  getCurrentUser() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  /**
   * Complete, secure logout across all local caches and broadcast to all open tabs
   */
  async logout() {
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem('rma_portal_admin_session');
      localStorage.removeItem('rma_admin_session_v2');
      localStorage.removeItem('rma_quick_auth_admin');
      
      sessionStorage.removeItem(AUTH_STORAGE_KEY);
      sessionStorage.removeItem('rma_portal_admin_session');
      sessionStorage.removeItem('rma_admin_session_v2');
      sessionStorage.removeItem('rma_quick_auth_admin');
      sessionStorage.removeItem('rma_login_pending_email');
      
      // Clear any cached OTPs
      try {
        Object.keys(sessionStorage).forEach(k => {
          if (k.startsWith('otp_')) sessionStorage.removeItem(k);
        });
      } catch (e) {}

      // Broadcast logout across all tabs immediately
      try {
        authChannel?.postMessage({ type: 'LOGOUT', timestamp: Date.now() });
        localStorage.setItem('rma_logout_sync', String(Date.now()));
      } catch (e) {}

      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    } catch (e) {
      console.warn('Supabase auth signOut notice:', e);
    }
  },

  /**
   * Listen for logout or session changes across tabs
   */
  onAuthChange(callback) {
    if (typeof window === 'undefined') return () => {};
    
    const handleBroadcast = (e) => {
      if (e.data?.type === 'LOGOUT') callback({ type: 'LOGOUT' });
    };

    const handleStorage = (e) => {
      if (e.key === 'rma_logout_sync' || (e.key === AUTH_STORAGE_KEY && !e.newValue)) {
        callback({ type: 'LOGOUT' });
      }
    };

    authChannel?.addEventListener('message', handleBroadcast);
    window.addEventListener('storage', handleStorage);

    return () => {
      authChannel?.removeEventListener('message', handleBroadcast);
      window.removeEventListener('storage', handleStorage);
    };
  },

  /**
   * Fetch employee directory from Supabase admin_users table (deduplicated with short TTL cache)
   */
  async getEmployees(forceRefresh = false) {
    if (!forceRefresh && employeesCache && Date.now() - employeesCacheAt < EMPLOYEES_CACHE_TTL_MS) {
      return employeesCache;
    }
    if (!forceRefresh && employeesInFlight) {
      return employeesInFlight;
    }

    const request = (async () => {
      try {
        const { data, error } = await supabase
          .from('admin_users')
          .select('*')
          .order('role', { ascending: true })
          .order('name', { ascending: true });

        if (error || !data || data.length === 0) {
          return DEFAULT_EMPLOYEES;
        }
        employeesCache = data;
        employeesCacheAt = Date.now();
        return data;
      } catch (e) {
        console.warn('Error fetching employees from Supabase:', e);
        return DEFAULT_EMPLOYEES;
      } finally {
        if (employeesInFlight === request) {
          employeesInFlight = null;
        }
      }
    })();

    employeesInFlight = request;
    return request;
  },

  /**
   * Sync active employees from Pingcon HR Center API
   * Strictly extracts COMPANY EMAILS from the HR system/sheet, ignoring personal accounts.
   * Endpoint: https://hr-center-pingcon.laravel.cloud/api/v1/employees
   */
  async syncFromHRCenter(apiKey) {
    const key = apiKey || this.getHrApiKey();
    if (!key) {
      throw new Error('HR Center API Key is required. Please obtain your key from the developer tools.');
    }

    try {
      const res = await fetch('https://hr-center-pingcon.laravel.cloud/api/v1/employees?per_page=150', {
        headers: {
          'Authorization': `Bearer ${key.trim()}`,
          'Accept': 'application/json'
        }
      });

      if (!res.ok) {
        throw new Error(`HR Center API returned status ${res.status}: ${res.statusText}`);
      }

      const json = await res.json();
      const hrList = Array.isArray(json) ? json : (json.data || []);

      if (!hrList.length) {
        return { count: 0, message: 'No employees found in HR Center response.' };
      }

      // Load existing roles so HR sync does not overwrite customized admin/viewer roles
      const existingRoleByEmail = new Map();
      try {
        const { data: existingRows } = await supabase
          .from('admin_users')
          .select('email, role');
        if (Array.isArray(existingRows)) {
          for (const existing of existingRows) {
            const em = String(existing?.email || '').toLowerCase().trim();
            if (em && existing?.role) {
              existingRoleByEmail.set(em, existing.role);
            }
          }
        }
      } catch (e) {
        console.warn('Could not read existing admin_users roles before HR sync:', e);
      }

      // Upsert into Supabase admin_users with COMPANY EMAIL PRIORITY
      const rows = [];
      for (const emp of hrList) {
        // Look for company email field
        const companyEmail = (
          emp.company_email ||
          emp.companyEmail ||
          emp.company_email_address ||
          emp.work_email ||
          emp.official_email ||
          emp.corporate_email ||
          ''
        ).toLowerCase().trim();

        let chosenEmail = companyEmail;

        // Fallback only if no designated company email, and ensure it is NOT a personal email
        if (!chosenEmail || chosenEmail === 'n/a') {
          const rawEmail = (emp.email || '').toLowerCase().trim();
          if (rawEmail && !rawEmail.includes('@gmail.com') && !rawEmail.includes('@yahoo.com') && !rawEmail.includes('@hotmail.com')) {
            chosenEmail = rawEmail;
          }
        }

        // If this is Danilo Alvaro, enforce finance2@keysysincorporated.com as Super Admin
        const empName = emp.full_name || emp.name || `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || 'Employee';
        const isDanilo = empName.toLowerCase().includes('danilo') && empName.toLowerCase().includes('alvaro');

        if (isDanilo) {
          chosenEmail = 'finance2@keysysincorporated.com';
        }

        if (!chosenEmail || chosenEmail === 'n/a') {
          continue; // Skip employees without a valid company email
        }

        const preservedRole = existingRoleByEmail.get(chosenEmail);
        rows.push({
          name: isDanilo ? 'Danilo Alvaro Jr. (Super Admin)' : empName,
          email: chosenEmail,
          role: isDanilo ? 'super_admin' : (emp.role || preservedRole || 'inventory_staff'),
          is_active: emp.status !== 'resigned' && emp.status !== 'inactive' && emp.is_active !== false,
          department: emp.department || emp.department_name || (isDanilo ? 'Finance Systems / IT' : 'General')
        });
      }

      // Upsert rows into Supabase admin_users
      for (const row of rows) {
        await supabase
          .from('admin_users')
          .upsert([row], { onConflict: 'email' });
      }

      this.setHrApiKey(key);
      invalidateEmployeesCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('rma-employees-changed'));
      }
      return { 
        count: rows.length, 
        message: `Successfully synchronized ${rows.length} company employee accounts with official company emails!` 
      };
    } catch (err) {
      throw new Error(`Failed to sync from HR Center API: ${err.message}`);
    }
  },

  /**
   * Super Admin action: Toggle active vs resigned status
   */
  async setEmployeeStatus(id, email, isActive) {
    const actor = this.getCurrentUser();
    if (actor && actor.role !== 'super_admin') {
      throw new Error('Only Super Admin can change employee active status.');
    }
    const cleanEmail = String(email || '').toLowerCase().trim();
    if (!cleanEmail) throw new Error('Employee email is required.');
    try {
      const { error } = await supabase
        .from('admin_users')
        .update({ is_active: Boolean(isActive), updated_at: new Date().toISOString() })
        .eq('email', cleanEmail);

      if (error) throw error;
      invalidateEmployeesCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('rma-employees-changed'));
      }
      return { success: true };
    } catch (e) {
      throw new Error(`Failed to update employee status: ${e.message}`);
    }
  },

  /**
   * Super Admin action: Update role (super_admin, admin, inventory_staff, viewer)
   */
  async setEmployeeRole(email, role) {
    const actor = this.getCurrentUser();
    if (actor && actor.role !== 'super_admin') {
      throw new Error('Only Super Admin can update member roles.');
    }
    const cleanEmail = String(email || '').toLowerCase().trim();
    const validRoles = ['super_admin', 'admin', 'inventory_staff', 'viewer'];
    if (!cleanEmail) throw new Error('Employee email is required.');
    if (!validRoles.includes(role)) {
      throw new Error(`Invalid role "${role}". Allowed roles: ${validRoles.join(', ')}.`);
    }
    try {
      const { error } = await supabase
        .from('admin_users')
        .update({ role, updated_at: new Date().toISOString() })
        .eq('email', cleanEmail);

      if (error) throw error;
      invalidateEmployeesCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('rma-employees-changed'));
      }
      return { success: true };
    } catch (e) {
      throw new Error(`Failed to update employee role: ${e.message}`);
    }
  },

  /**
   * Super Admin action: Add new employee with company email
   */
  async addEmployee({ name, email, role = 'inventory_staff', department = 'General' }) {
    const actor = this.getCurrentUser();
    if (actor && actor.role !== 'super_admin') {
      throw new Error('Only Super Admin can add employees.');
    }
    const cleanEmail = String(email || '').toLowerCase().trim();
    const validRoles = ['super_admin', 'admin', 'inventory_staff', 'viewer'];
    if (!validRoles.includes(role)) {
      throw new Error(`Invalid role "${role}". Allowed roles: ${validRoles.join(', ')}.`);
    }
    const row = {
      name: name.trim(),
      email: cleanEmail,
      role,
      is_active: true,
      department: department.trim()
    };

    const { error } = await supabase
      .from('admin_users')
      .upsert([row], { onConflict: 'email' });

    if (error) throw new Error(`Failed to add employee: ${error.message}`);
    invalidateEmployeesCache();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rma-employees-changed'));
    }
    return { success: true };
  },

  /**
   * OTP DISPATCH:
   * 1. Checks if email belongs to authorized company employee directory
   * 2. Checks if employee is ACTIVE (blocks resigned accounts)
   * 3. Generates OTP token in database for verification redundancy
   * 4. Dispatches genuine email via Supabase Auth signInWithOtp (using custom SMTP from finance2@keysysincorporated.com)
   */
  async requestOtp(email) {
    const cleanEmail = (email || '').toLowerCase().trim();
    if (!cleanEmail) throw new Error('Please enter your company email address.');

    // 1. Check employee directory in Supabase
    let employee = null;
    try {
      const { data, error } = await supabase
        .from('admin_users')
        .select('*')
        .eq('email', cleanEmail)
        .limit(1);

      if (!error && data && data.length > 0) {
        employee = data[0];
      }
    } catch (e) {
      console.warn('Supabase employee lookup notice:', e);
    }

    // Fallback to initial company employees
    if (!employee) {
      employee = DEFAULT_EMPLOYEES.find(e => e.email.toLowerCase() === cleanEmail);
    }

    if (!employee) {
      throw new Error(`Access Blocked: "${cleanEmail}" is not recognized as an authorized company employee email. Please use your official company email address.`);
    }

    // 2. Check if employee is resigned
    if (employee.is_active === false) {
      throw new Error(`Access Blocked: This employee account (${cleanEmail}) is marked as RESIGNED or INACTIVE. Access denied.`);
    }

    // 3. Generate 6-digit OTP code for local/database fallback
    const otpCode = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 minutes

    // Save to otp_tokens table
    try {
      await supabase
        .from('otp_tokens')
        .insert([{
          email: cleanEmail,
          otp_code: otpCode,
          expires_at: expiresAt,
          is_used: false
        }]);
    } catch (e) {
      console.warn('OTP token insert notice:', e);
    }

    // Store in session cache
    sessionStorage.setItem(`otp_${cleanEmail}`, JSON.stringify({
      code: otpCode,
      expiresAt: Date.now() + 10 * 60 * 1000
    }));

    // 4. Trigger Real Supabase Auth Email Dispatch via Custom SMTP
    let emailDispatched = false;
    let rateLimited = false;
    try {
      const { data, error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}/admin` : undefined
        }
      });
      if (!error) {
        emailDispatched = true;
        console.log(`[Supabase Auth] Real email OTP dispatched to ${cleanEmail}`);
      } else {
        console.warn('[Supabase Auth] signInWithOtp notice:', error.message);
        if (error.message && (error.message.includes('security purposes') || error.message.includes('429') || error.status === 429)) {
          rateLimited = true;
        }
      }
    } catch (e) {
      console.warn('[Supabase Auth] Dispatch error:', e);
    }

    // 5. Dual dispatch guarantee: If Supabase was rate-limited or failed, dispatch via our verified Google SMTP endpoint
    if (!emailDispatched) {
      try {
        await fetch('/api/send-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: 'finance2@keysysincorporated.com',
            fromName: 'Keysys RMA Portal (Authentication)',
            to: cleanEmail,
            subject: `Your RMA Portal Verification Code: ${otpCode}`,
            html: `
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 500px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background: #ffffff;">
                <div style="background: #1e3a8a; padding: 20px; border-radius: 12px; color: #ffffff; text-align: center;">
                  <h2 style="margin: 0; font-size: 18px; font-weight: 800;">Pingcon RMA Portal</h2>
                  <div style="font-size: 12px; opacity: 0.85; margin-top: 4px;">Staff Verification Code</div>
                </div>
                <div style="padding: 24px 16px; text-align: center;">
                  <p style="font-size: 13px; color: #475569; margin-bottom: 8px;">Hello <strong>${employee.name}</strong>,</p>
                  <p style="font-size: 13px; color: #64748b;">Your one-time login verification code for the RMA Operations Portal is:</p>
                  <div style="font-family: monospace; font-size: 32px; font-weight: 900; letter-spacing: 6px; color: #1e3a8a; margin: 20px 0; padding: 16px; background: #f8fafc; border: 2px dashed #cbd5e1; border-radius: 12px;">
                    ${otpCode}
                  </div>
                  <p style="font-size: 11px; color: #94a3b8;">This code is valid for 10 minutes. If you did not request this code, you may safely ignore this email.</p>
                </div>
              </div>
            `,
            text: `Your RMA Portal verification code is: ${otpCode}. Valid for 10 minutes.`
          })
        });
        emailDispatched = true;
        console.log(`[Direct SMTP] Fallback OTP email successfully dispatched to ${cleanEmail}`);
      } catch (err) {
        console.warn('Fallback direct OTP email dispatch notice:', err);
      }
    }

    return {
      success: true,
      email: cleanEmail,
      sender: 'finance2@keysysincorporated.com',
      employeeName: employee.name,
      role: employee.role,
      emailDispatched,
      rateLimited,
      message: rateLimited 
        ? `A verification code was already dispatched to ${cleanEmail}. Please check your inbox or spam.` 
        : `OTP sent to ${cleanEmail}. Valid for 10 minutes.`
    };
  },

  /**
   * VERIFY OTP & CREATE SESSION
   * Verifies against Supabase Auth, or database otp_tokens table
   */
  async verifyOtp(email, enteredCode) {
    const cleanEmail = (email || '').toLowerCase().trim();
    const cleanCode = (enteredCode || '').trim();

    if (!cleanCode) throw new Error('Please enter the OTP verification code.');

    let isValid = false;

    // 1a. Attempt verification with Supabase Auth OTP (type: 'email')
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanCode,
        type: 'email'
      });
      if (!error && (data?.session || data?.user)) {
        isValid = true;
      }
    } catch (e) {
      console.warn('Supabase Auth verify notice:', e);
    }

    // 1b. Attempt verification with Supabase Auth OTP (type: 'signup' for newly registered company accounts)
    if (!isValid) {
      try {
        const { data, error } = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token: cleanCode,
          type: 'signup'
        });
        if (!error && (data?.session || data?.user)) {
          isValid = true;
        }
      } catch (e) {}
    }

    // 1c. Attempt verification with token_hash (if user pastes token from email link)
    if (!isValid && cleanCode.length > 20) {
      try {
        const { data, error } = await supabase.auth.verifyOtp({
          token_hash: cleanCode,
          type: 'signup'
        });
        if (!error && (data?.session || data?.user)) {
          isValid = true;
        }
      } catch (e) {}
    }

    // 2. Fallback: Check Supabase otp_tokens table
    if (!isValid) {
      try {
        const { data, error } = await supabase
          .from('otp_tokens')
          .select('*')
          .eq('email', cleanEmail)
          .eq('otp_code', cleanCode)
          .eq('is_used', false)
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: false })
          .limit(1);

        if (!error && data && data.length > 0) {
          isValid = true;
          // Mark as used
          await supabase
            .from('otp_tokens')
            .update({ is_used: true })
            .eq('id', data[0].id);
        }
      } catch (e) {
        console.warn('Supabase OTP verify error:', e);
      }
    }

    // 3. Fallback: Check session cache
    if (!isValid) {
      try {
        const cached = sessionStorage.getItem(`otp_${cleanEmail}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed.code === cleanCode && Date.now() < parsed.expiresAt) {
            isValid = true;
            sessionStorage.removeItem(`otp_${cleanEmail}`);
          }
        }
      } catch (e) {
        console.warn('Session OTP check notice:', e);
      }
    }

    if (!isValid) {
      throw new Error('Invalid or expired OTP code. Please check your inbox or request a new code.');
    }

    // 4. Fetch employee details from admin_users
    let employee = null;
    try {
      const { data } = await supabase
        .from('admin_users')
        .select('*')
        .eq('email', cleanEmail)
        .limit(1);

      if (data && data.length > 0) employee = data[0];
    } catch {}

    if (!employee) {
      employee = DEFAULT_EMPLOYEES.find(e => e.email.toLowerCase() === cleanEmail) || {
        name: cleanEmail.split('@')[0],
        email: cleanEmail,
        role: 'inventory_staff',
        is_active: true
      };
    }

    const sessionUser = {
      id: employee.id || 1,
      name: employee.name,
      email: employee.email,
      role: employee.role || 'inventory_staff',
      department: employee.department || 'General',
      loggedInAt: new Date().toISOString()
    };

    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionUser));
    return { success: true, user: sessionUser };
  }
};
