import { test, expect } from '@playwright/test';
import path from 'path';
import { readSupabasePublicEnv } from './helpers/testUtils.js';

// Zero dependency on live Supabase Auth or live DB egress
test.use({ storageState: { cookies: [], origins: [] } });

const LONG_EMAIL = 'warehouse.coordinator.operations@pingconmarketing.com';
const INVITE_TOKEN = 'inv_test_header_layout_12345';

async function setupPublicInviteHeaderMocks(page) {
  const { supaUrl } = readSupabasePublicEnv();
  let projectRef = 'lschluviltzsknptwgrz';
  try {
    if (supaUrl) projectRef = new URL(supaUrl).hostname.split('.')[0] || projectRef;
  } catch {}
  const authStorageKey = `sb-${projectRef}-auth-token`;

  const futureExpiry = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const mockSupabaseSession = {
    access_token: 'mock-invite-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'mock-invite-refresh-token',
    user: {
      id: '11111111-2222-3333-4444-555555555555',
      aud: 'authenticated',
      role: 'authenticated',
      email: LONG_EMAIL,
      user_metadata: { full_name: 'Warehouse Coordinator', email: LONG_EMAIL }
    }
  };

  const mockInviteRow = {
    id: 'inv-header-layout-test',
    token: INVITE_TOKEN,
    authorized_email: LONG_EMAIL,
    authorized_emails: [LONG_EMAIL],
    entity_name: '',
    store_branch: '',
    stream_type: 'supplier_outbound',
    status: 'active',
    is_active: true,
    is_test: true,
    no_expiry: false,
    expires_at: futureExpiry
  };

  const mockSessionReports = [
    {
      id: 99001,
      rma_number: 'RMA-TEST-2026-00901-HDR1',
      product_name: 'Bonita Facial Tissue 200 Pulls',
      barcode: '4801234567890',
      quantity: 3,
      status: 'pending',
      is_test: true,
      created_at: new Date().toISOString()
    },
    {
      id: 99002,
      rma_number: 'RMA-TEST-2026-00902-HDR2',
      product_name: 'Pingcon Jumbo Roll Tissue',
      barcode: '4801234567891',
      quantity: 2,
      status: 'pending',
      is_test: true,
      created_at: new Date().toISOString()
    }
  ];

  await page.addInitScript(({ key, session, sessionReports }) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(session));
      window.sessionStorage.setItem('rma_portal_session_qrs_test', JSON.stringify(sessionReports));
      window.localStorage.setItem('rma_portal_test_mode', 'true');
    } catch {}
  }, { key: authStorageKey, session: mockSupabaseSession, sessionReports: mockSessionReports });

  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    const accept = req.headers()['accept'] || '';
    const isSingle = accept.includes('application/vnd.pgrst.object+json');

    if (url.includes('supabase.co/auth/v1/')) {
      if (url.includes('/user')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ user: mockSupabaseSession.user })
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSupabaseSession)
      });
    }

    if (url.includes('supabase.co/rest/v1/')) {
      const parsed = new URL(url);
      const table = parsed.pathname.split('/rest/v1/')[1]?.split('?')[0] || '';

      if (table === 'rma_invites' || table === 'customer_rma_invites') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? mockInviteRow : [mockInviteRow])
        });
      }

      if (table === 'rma_settings') {
        const keyParam = parsed.searchParams.get('key') || '';
        if (keyParam.includes('customer_rma_invites_store')) {
          const settingsRow = {
            key: 'customer_rma_invites_store',
            value: [mockInviteRow]
          };
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(isSingle ? settingsRow : [settingsRow])
          });
        }
      }

      if (table === 'rma_reports') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? mockSessionReports[0] : mockSessionReports)
        });
      }

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(isSingle ? null : [])
      });
    }

    return route.continue();
  });
}

function boxesOverlap(a, b) {
  return !(
    a.x + a.width <= b.x + 0.5 ||
    b.x + b.width <= a.x + 0.5 ||
    a.y + a.height <= b.y + 0.5 ||
    b.y + b.height <= a.y + 0.5
  );
}

test.describe('Public Portal Invite-Link Header Layout (Desktop & Mobile)', () => {
  for (const vp of [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 375, height: 812 }
  ]) {
    test(`zero overlap between authorized email and Session QRs on ${vp.name} (${vp.width}x${vp.height})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await setupPublicInviteHeaderMocks(page);

      await page.goto(`/?token=${INVITE_TOKEN}#access_token=mock-invite-access-token&token_type=bearer`, { waitUntil: 'domcontentloaded' });

      const header = page.getByTestId('public-portal-header');
      const identity = page.getByTestId('public-portal-identity');
      const emailTitle = page.getByTestId('public-portal-email-title');
      const actions = page.getByTestId('public-portal-actions');
      const sessionQrsBtn = page.getByTestId('public-portal-session-qrs-btn');

      await expect(header).toBeVisible({ timeout: 15000 });
      await expect(emailTitle).toContainText(LONG_EMAIL);
      await expect(header).toContainText('Authorized Return Intake Active');
      await expect(sessionQrsBtn).toBeVisible();
      await expect(sessionQrsBtn).toContainText('Session QRs (2)');

      const identityBox = await identity.boundingBox();
      const emailBox = await emailTitle.boundingBox();
      const actionsBox = await actions.boundingBox();
      const qrsBox = await sessionQrsBtn.boundingBox();
      const headerBox = await header.boundingBox();

      expect(identityBox).not.toBeNull();
      expect(emailBox).not.toBeNull();
      expect(actionsBox).not.toBeNull();
      expect(qrsBox).not.toBeNull();
      expect(headerBox).not.toBeNull();

      // Strictly zero bounding-box overlap between identity/email and action buttons
      expect(boxesOverlap(identityBox, actionsBox)).toBe(false);
      expect(boxesOverlap(emailBox, qrsBox)).toBe(false);

      // Email title stays contained within the header pill without horizontal overflow
      expect(emailBox.x + emailBox.width).toBeLessThanOrEqual(headerBox.x + headerBox.width + 1);

      const overflowCheck = await page.evaluate(() => {
        const emailEl = document.querySelector('[data-testid="public-portal-email-title"]');
        return {
          docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          emailOverflow: emailEl ? emailEl.scrollWidth > emailEl.clientWidth + 1 : false
        };
      });
      expect(overflowCheck.docOverflow).toBe(false);
      expect(overflowCheck.emailOverflow).toBe(false);

      if (process.env.CAPTURE_AUDIT_DIR) {
        await header.screenshot({
          path: path.join(process.env.CAPTURE_AUDIT_DIR, `public-portal-header-${vp.name}.png`)
        });
      }
    });
  }
});
