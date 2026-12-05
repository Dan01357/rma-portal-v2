/**
 * Official Operating Company Profiles for ALL Printable Forms:
 * - Supplier Debit Claim & Pickup Validation Form
 * - Supplier Replacement / Exchange & Pickup Form
 * - Customer Buffer Replacement & Handover Form
 * - Customer Credit Memo / Return Handover Form & Finance Credit Memo Voucher
 */

export const COMPANY_PROFILES = [
  {
    name: 'Pingcon Marketing Corporation',
    shortLabel: 'PINGCON',
    address: '73 Kaingin Road Apolonio Samson 1106 Quezon City'
  },
  {
    name: 'Keysys, Inc.',
    shortLabel: 'KEYSYS',
    address: '37 Insurance St. Brgy Sangandaan Quezon City, 1116'
  },
  {
    name: 'A2Z2GO Marketing Corp.',
    shortLabel: 'A2Z2GO',
    address: '37 Insurance St. Brgy Sangandaan Quezon City, 1116'
  },
  {
    name: 'Bonita Tissue Clean Corp.',
    shortLabel: 'BONITA',
    address: 'Lot 4 1st Metro Industrial Compound Baesa 1106 Quezon City'
  }
];

export const DEFAULT_COMPANY_NAME = COMPANY_PROFILES[0].name;

/**
 * Resolves a company name (or metadata object) into its full profile { name, shortLabel, address }.
 * Falls back cleanly to Pingcon Marketing Corporation if blank or unrecognized.
 */
export function resolveCompanyProfile(input) {
  const rawName = typeof input === 'string'
    ? input
    : (
        input?.our_company_name ||
        input?.ourCompanyName ||
        input?.company_name ||
        input?.company ||
        ''
      );
  const clean = String(rawName || '').trim().toLowerCase();
  if (clean) {
    const exact = COMPANY_PROFILES.find((c) => c.name.toLowerCase() === clean);
    if (exact) return exact;
    const partial = COMPANY_PROFILES.find(
      (c) => clean.includes(c.shortLabel.toLowerCase()) || c.name.toLowerCase().includes(clean)
    );
    if (partial) return partial;
  }
  return COMPANY_PROFILES[0];
}
