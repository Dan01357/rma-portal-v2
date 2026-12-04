import { test, expect } from '@playwright/test';
import {
  attachStrictGuards,
  gotoAdmin,
  navigateAdminSidebar,
  getRowMenuAction
} from './helpers/testUtils.js';

const SUPER_ADMIN_EMAIL = 'finance2@keysysincorporated.com';

function makeEmployeesFixture(overrideRoleForPrimary = 'super_admin') {
  return [
    {
      id: 1,
      name: overrideRoleForPrimary === 'super_admin' ? 'Danilo Alvaro Jr. (Super Admin)' : 'Danilo Alvaro Jr.',
      email: SUPER_ADMIN_EMAIL,
      role: overrideRoleForPrimary,
      is_active: true,
      department: 'Finance Systems / IT'
    },
    {
      id: 2,
      name: 'Alleli F. Almaida',
      email: 'alleli.almaida@ph.keysys.com',
      role: 'admin',
      is_active: true,
      department: 'Finance'
    },
    {
      id: 3,
      name: 'Aila Marie B. Bacsal',
      email: 'aila.bacsal@ph.keysys.com',
      role: 'inventory_staff',
      is_active: true,
      department: 'Warehouse'
    },
    {
      id: 4,
      name: 'Audit Viewer User',
      email: 'viewer.qa@keysysincorporated.com',
      role: 'viewer',
      is_active: true,
      department: 'Audit'
    }
  ];
}

async function setupRoleEnvironment(page, roleToTest) {
  let currentEmployees = makeEmployeesFixture(roleToTest);
  const adminUsersMutations = [];

  await page.route('**/rest/v1/admin_users*', async (route) => {
    const req = route.request();
    const method = req.method();
    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(currentEmployees)
      });
      return;
    }

    let bodyJson = null;
    try {
      bodyJson = req.postDataJSON();
    } catch {
      bodyJson = req.postData();
    }
    adminUsersMutations.push({ method, url: req.url(), body: bodyJson });

    if (method === 'PATCH') {
      const match = req.url().match(/email=eq\.([^&]+)/i);
      const targetEmail = match ? decodeURIComponent(match[1]).toLowerCase() : '';
      currentEmployees = currentEmployees.map((emp) =>
        emp.email.toLowerCase() === targetEmail ? { ...emp, ...(bodyJson || {}) } : emp
      );
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(currentEmployees.filter((e) => e.email.toLowerCase() === targetEmail))
      });
      return;
    }

    if (method === 'POST') {
      const incoming = Array.isArray(bodyJson) ? bodyJson : [bodyJson];
      for (const row of incoming) {
        if (!row?.email) continue;
        const idx = currentEmployees.findIndex((e) => e.email.toLowerCase() === row.email.toLowerCase());
        if (idx >= 0) currentEmployees[idx] = { ...currentEmployees[idx], ...row };
        else currentEmployees.push({ id: currentEmployees.length + 1, ...row });
      }
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(incoming)
      });
      return;
    }

    await route.continue();
  });

  // Also ensure localStorage matches the mocked role before App initializes
  await page.addInitScript((role) => {
    try {
      const raw = localStorage.getItem('rma_portal_admin_session');
      if (raw) {
        const parsed = JSON.parse(raw);
        parsed.role = role;
        localStorage.setItem('rma_portal_admin_session', JSON.stringify(parsed));
      }
    } catch {}
  }, roleToTest);

  return {
    getEmployees: () => currentEmployees,
    setEmployees: (next) => {
      currentEmployees = next;
    },
    adminUsersMutations
  };
}

test.describe('Suite 11: Member Roles, Live Role Updates & Permission Matrix', () => {
  test('Super Admin can update member roles, HR Center sync preserves custom roles, and live session sync updates currentUser role', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const guard = attachStrictGuards(page);
    const env = await setupRoleEnvironment(page, 'super_admin');

    // Mock HR Center endpoint without `role` field to verify existing customized roles are preserved
    await page.route('**/hr-center-pingcon.laravel.cloud/api/v1/employees*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: [
            {
              full_name: 'Alleli F. Almaida',
              company_email: 'alleli.almaida@ph.keysys.com',
              status: 'active',
              department: 'Finance'
            },
            {
              full_name: 'Audit Viewer User',
              company_email: 'viewer.qa@keysysincorporated.com',
              status: 'active',
              department: 'Audit'
            }
          ]
        })
      });
    });

    await gotoAdmin(page);

    // Super Admin exclusive sidebar items are visible
    const desktopSidebar = page.locator('[data-testid="admin-sidebar-desktop"]');
    await expect(desktopSidebar.locator('button[data-sidebar-item="roles_access"]')).toBeVisible();
    await expect(desktopSidebar.locator('button[data-sidebar-item="settings"]')).toBeVisible();
    await expect(desktopSidebar.locator('button[data-sidebar-item="warehouse_locations"]')).toBeVisible();
    await expect(desktopSidebar.locator('button[data-sidebar-item="api_keys"]')).toBeVisible();

    await navigateAdminSidebar(page, 'roles_access');
    const empPanel = page.locator('main');
    await expect(empPanel.getByText('Employee Access & Roles Management')).toBeVisible();

    // Update Inventory Staff -> Admin via dropdown
    const staffRow = empPanel.locator('div.rounded-2xl', { hasText: 'aila.bacsal@ph.keysys.com' }).first();
    await expect(staffRow).toBeVisible();
    const roleSelect = staffRow.locator('select');
    await expect(roleSelect).toHaveValue('inventory_staff');
    await roleSelect.selectOption('admin');
    await expect(empPanel.getByText(/Updated role for aila\.bacsal@ph\.keysys\.com to admin/i)).toBeVisible();

    // Verify PATCH was dispatched with { role: 'admin' }
    const patchOp = env.adminUsersMutations.find((m) => m.method === 'PATCH');
    expect(patchOp).toBeTruthy();
    expect(patchOp.body.role).toBe('admin');

    // Run HR Center Sync (mocked without `role` field) -> must preserve Alleli as 'admin' and Audit Viewer as 'viewer'
    await empPanel.getByRole('button', { name: /HR Center API Sync/i }).click();
    const apiKeyInput = empPanel.locator('input[placeholder*="Bearer API Key" i]');
    await apiKeyInput.fill('pw-mock-hr-key');
    await empPanel.getByRole('button', { name: /Sync Now/i }).click();
    await expect(empPanel.getByText(/Successfully synchronized 2 company employee accounts/i)).toBeVisible();

    const upserts = env.adminUsersMutations.filter((m) => m.method === 'POST');
    const alleliUpsert = upserts.flatMap((u) => u.body).find((r) => r.email === 'alleli.almaida@ph.keysys.com');
    const viewerUpsert = upserts.flatMap((u) => u.body).find((r) => r.email === 'viewer.qa@keysysincorporated.com');
    expect(alleliUpsert?.role).toBe('admin');
    expect(viewerUpsert?.role).toBe('viewer');

    // Live session role sync: simulate another Super Admin updating current user's role to 'viewer' and firing sync
    env.setEmployees(makeEmployeesFixture('viewer'));
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('rma-employees-changed'));
    });

    // Header badge updates and Super Admin-only route redirects out of roles_access
    await expect(page.locator('header').getByText('viewer', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(desktopSidebar.locator('button[data-sidebar-item="roles_access"]')).toBeHidden();

    guard.assertClean('Super Admin role update & HR sync preservation');
  });

  test('Admin role: full operational/catalog/CM/delete access, blocked from Super Admin exclusive routes', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const guard = attachStrictGuards(page);
    await setupRoleEnvironment(page, 'admin');

    await gotoAdmin(page);

    const desktopSidebar = page.locator('[data-testid="admin-sidebar-desktop"]');
    await expect(desktopSidebar.locator('button[data-sidebar-item="roles_access"]')).toBeHidden();
    await expect(desktopSidebar.locator('button[data-sidebar-item="settings"]')).toBeHidden();
    await expect(desktopSidebar.locator('button[data-sidebar-item="warehouse_locations"]')).toBeHidden();
    await expect(desktopSidebar.locator('button[data-sidebar-item="api_keys"]')).toBeHidden();

    // Credit Memos Ledger shows Issue Credit Memo for Admin
    await navigateAdminSidebar(page, 'credit_memos');
    await expect(page.getByRole('button', { name: /Issue Credit Memo/i })).toBeVisible();

    // RMA Invites: can create invites, but Test Mode Sandbox toggle is hidden
    await navigateAdminSidebar(page, 'rma_invites');
    await expect(page.locator('main').getByRole('button', { name: /Generate Customer Return Invite/i })).toBeVisible();
    await expect(page.locator('main').getByRole('button', { name: /Test Mode Sandbox/i })).toBeHidden();

    // Supplier Directory: can Add Supplier Contact
    await navigateAdminSidebar(page, 'supplier_directory');
    await expect(page.getByRole('button', { name: /Add Supplier Contact/i })).toBeVisible();

    guard.assertClean('Admin role permissions');
  });

  test('Inventory Staff role: can verify pending barcodes & assign SKUs, blocked from Credit Memos, deletes & Super Admin routes', async ({
    page
  }) => {
    test.setTimeout(120_000);
    const guard = attachStrictGuards(page);
    await setupRoleEnvironment(page, 'inventory_staff');

    // Ensure at least one pending unknown barcode & one customer report exist cleanly for deterministic verification
    await page.route('**/rest/v1/pending_barcodes*', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: 9001,
              barcode: '4809998887776',
              name: 'Unidentified Item PW',
              reported_by: 'Store 1',
              created_at: new Date().toISOString()
            }
          ])
        });
        return;
      }
      await route.continue();
    });

    await gotoAdmin(page);

    const desktopSidebar = page.locator('[data-testid="admin-sidebar-desktop"]');
    await expect(desktopSidebar.locator('button[data-sidebar-item="roles_access"]')).toBeHidden();
    await expect(desktopSidebar.locator('button[data-sidebar-item="settings"]')).toBeHidden();

    // 1. Awaiting SKU Queue (PendingBarcodesModal): Inventory Staff MUST see "Enter Details" & NOT see delete trash icon
    await navigateAdminSidebar(page, 'pending_barcodes');
    await expect(page.getByText('Pending Unknown Barcodes')).toBeVisible();
    const enterDetailsBtn = page.getByRole('button', { name: /Enter Details/i }).first();
    await expect(enterDetailsBtn).toBeVisible();
    await expect(page.getByRole('button', { name: /Delete pending barcode/i })).toHaveCount(0);
    await enterDetailsBtn.click();
    await expect(page.getByRole('button', { name: /Back to List/i })).toBeVisible();
    await page.getByRole('button', { name: /Back to List/i }).click();

    // 2. Saved Products: Inventory Staff cannot edit or delete products
    await navigateAdminSidebar(page, 'products');
    await expect(page.getByRole('button', { name: /Add New Product/i })).toHaveCount(0);

    // 3. Credit Memos Ledger: Inventory Staff cannot issue Credit Memos
    await navigateAdminSidebar(page, 'credit_memos');
    await expect(page.getByRole('button', { name: /Issue Credit Memo/i })).toHaveCount(0);

    // 4. Customer Returns: Inventory Staff can operate 4-Choice and Assign SKU, but NOT Issue Credit Memo or Move to Trash
    await navigateAdminSidebar(page, 'customer_reports');
    const firstRow = page.locator('tbody tr').first();
    if (await firstRow.isVisible().catch(() => false)) {
      const moreBtn = firstRow.getByRole('button', { name: /More actions/i }).first();
      if (await moreBtn.isVisible().catch(() => false)) {
        await moreBtn.click();
        const menu = page.locator('[role="menu"]').last();
        await expect(menu.getByRole('menuitem', { name: /\+ Credit Memo/i })).toHaveCount(0);
        await expect(menu.getByRole('menuitem', { name: /Move to Trash/i })).toHaveCount(0);
        await page.keyboard.press('Escape');
      }
    }

    guard.assertClean('Inventory Staff role permissions');
  });

  test('Viewer role: strictly read-only across all tabs and modals', async ({ page }) => {
    test.setTimeout(120_000);
    const guard = attachStrictGuards(page);
    await setupRoleEnvironment(page, 'viewer');

    await page.route('**/rest/v1/pending_barcodes*', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: 9002,
              barcode: '4801112223334',
              name: 'Viewer Test Barcode',
              reported_by: 'Store 2',
              created_at: new Date().toISOString()
            }
          ])
        });
        return;
      }
      await route.continue();
    });

    await gotoAdmin(page);

    const desktopSidebar = page.locator('[data-testid="admin-sidebar-desktop"]');
    await expect(desktopSidebar.locator('button[data-sidebar-item="roles_access"]')).toBeHidden();
    await expect(desktopSidebar.locator('button[data-sidebar-item="settings"]')).toBeHidden();

    // 1. Customer Returns: no 4-Choice, no Archive, no Move to Trash, no + Credit Memo; Details opens read-only viewer modal
    await navigateAdminSidebar(page, 'customer_reports');
    await expect(page.getByRole('button', { name: /\+ Set Supplier & Email/i })).toHaveCount(0);
    const firstCustomerRow = page.locator('tbody tr').first();
    if (await firstCustomerRow.isVisible().catch(() => false)) {
      await expect(firstCustomerRow.getByRole('button', { name: /4-Choice|Edit Claim/i })).toHaveCount(0);
      const detailsBtn = firstCustomerRow.getByRole('button', { name: /Details/i }).first();
      await expect(detailsBtn).toBeVisible();

      const moreBtn = firstCustomerRow.getByRole('button', { name: /More actions/i }).first();
      if (await moreBtn.isVisible().catch(() => false)) {
        await moreBtn.click();
        const menu = page.locator('[role="menu"]').last();
        await expect(menu.getByRole('menuitem', { name: /Case Close/i })).toHaveCount(0);
        await expect(menu.getByRole('menuitem', { name: /Archive to Vault/i })).toHaveCount(0);
        await expect(menu.getByRole('menuitem', { name: /Move to Trash/i })).toHaveCount(0);
        await expect(menu.getByRole('menuitem', { name: /\+ Credit Memo/i })).toHaveCount(0);
        await page.keyboard.press('Escape');
      }

      // Open Details -> read-only Viewer banner, NO Admin Verification OTP gate, NO Edit Details
      await detailsBtn.click();
      await expect(page.getByText(/Viewer Mode \(Read-Only\)/i)).toBeVisible();
      await expect(page.getByText(/Admin Verification Required/i)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Edit Details & Documents/i })).toHaveCount(0);
      await page.getByRole('button', { name: /Done \/ Close/i }).click();
    }

    // 2. Supplier Claims: no 4-Choice, no + Set Supplier & Email, no Archive, no Move to Trash
    await navigateAdminSidebar(page, 'supplier_claims');
    await expect(page.getByRole('button', { name: /\+ Set Supplier & Email/i })).toHaveCount(0);
    const firstSupplierRow = page.locator('tbody tr').first();
    if (await firstSupplierRow.isVisible().catch(() => false)) {
      await expect(firstSupplierRow.getByRole('button', { name: /4-Choice|Edit Claim/i })).toHaveCount(0);
    }

    // 3. Awaiting SKU Queue: Read-Only badge, no Enter Details, no Delete
    await navigateAdminSidebar(page, 'pending_barcodes');
    await expect(page.getByText('Read-Only').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Enter Details/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Delete pending barcode/i })).toHaveCount(0);

    // 4. Credit Memos Ledger: no Issue Credit Memo
    await navigateAdminSidebar(page, 'credit_memos');
    await expect(page.getByRole('button', { name: /Issue Credit Memo/i })).toHaveCount(0);

    // 5. Supplier Directory: Read-Only Access, no Add/Edit/Delete
    await navigateAdminSidebar(page, 'supplier_directory');
    await expect(page.getByText(/Read-Only Access/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Add Supplier Contact/i })).toHaveCount(0);

    // 6. RMA Invites: Viewer Mode banner, no Generate / Revoke / Delete
    await navigateAdminSidebar(page, 'rma_invites');
    await expect(page.getByText(/Viewer Mode: You can view and copy existing RMA invite links/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Generate Customer Return Invite/i })).toHaveCount(0);

    guard.assertClean('Viewer role strict read-only permissions');
  });
});
