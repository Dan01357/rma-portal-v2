import { z, StandardErrorSchema, PaginationQuerySchema } from './common.js';

export const ProductVersionSchema = z.object({
  version_id: z.string().openapi({ example: 'v_1733990000000_ab12' }),
  code: z.string().nullable().optional().openapi({ example: 'OISHI-PRAWN-50G-V2' }),
  name: z.string().openapi({ example: 'Oishi Prawn Crackers 50g (New Pack)' }),
  price: z.number().default(0).openapi({ example: 25.00 }),
  price_with_vat: z.number().default(0).openapi({ example: 28.00 }),
  supplier_name: z.string().optional().openapi({ example: 'Liwayway Marketing' }),
  brand_name: z.string().nullable().optional().openapi({ example: 'Oishi' }),
  unit_name: z.string().default('pc').openapi({ example: 'pack' }),
  pieces_per_case: z.number().int().nullable().optional().openapi({ example: 24 }),
  image_url: z.string().nullable().optional(),
  ae_name: z.string().nullable().optional(),
  ae_email: z.string().nullable().optional(),
  company: z.string().nullable().optional(),
  is_default: z.boolean().default(false).openapi({ example: true }),
  label: z.string().nullable().optional().openapi({ example: '2026 Price Increase' }),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
  updated_by: z.string().nullable().optional()
}).openapi('ProductVersion');

export const ProductSchema = z.object({
  id: z.number().int().openapi({ example: 341 }),
  barcode: z.string().openapi({ example: '4800016644833' }),
  ean_code: z.string().nullable().optional().openapi({ description: 'Physical item barcode (EAN / UPC)', example: '4800016644833' }),
  code: z.string().nullable().optional().openapi({ description: 'Internal SKU / Product Code (mirrors active Default version)', example: 'OISHI-PRAWN-50G' }),
  name: z.string().openapi({ example: 'Oishi Prawn Crackers 50g' }),
  price: z.number().default(0).openapi({ example: 24.50 }),
  price_with_vat: z.number().default(0).openapi({ example: 27.44 }),
  supplier_name: z.string().default('Savemore').openapi({ example: 'Liwayway Marketing' }),
  brand_name: z.string().nullable().optional().openapi({ example: 'Oishi' }),
  unit_name: z.string().default('pc').openapi({ example: 'pack' }),
  image_url: z.string().nullable().optional().openapi({ example: 'https://example.com/product.jpg' }),
  ae_name: z.string().nullable().optional().openapi({ description: 'Assigned Customer Account Executive', example: 'Jaezelle Benito' }),
  ae_email: z.string().nullable().optional().openapi({ description: 'Assigned Customer AE Email', example: 'jaezelle.benito@pingconmarketing.com' }),
  is_verified: z.boolean().default(true).openapi({ example: true }),
  sku_versions: z.array(ProductVersionSchema).optional().openapi({ description: 'Case A: Same-row historical & current SKU/price/info versions for this barcode' }),
  default_version_id: z.string().nullable().optional().openapi({ description: 'Active Default version_id used by barcode scanner auto-fill', example: 'v_1733990000000_ab12' }),
  barcode_role: z.enum(['active', 'new', 'old']).optional().openapi({ description: 'Case B: Transition role when multiple barcodes share an SKU', example: 'new' }),
  replaces_barcode: z.string().nullable().optional().openapi({ description: 'Case B: Old barcode replaced by this new barcode', example: '4800016644001' }),
  replaced_by_barcode: z.string().nullable().optional().openapi({ description: 'Case B: New barcode that superseded this old barcode', example: '4800016644833' }),
  created_at: z.string().datetime().optional(),
  updated_at: z.string().datetime().optional()
}).openapi('Product');

export const CreateProductSchema = z.object({
  id: z.number().int().optional().openapi({ description: 'Optional numeric product ID to update an existing catalog row directly', example: 341 }),
  barcode: z.string().min(1, 'Barcode is required').openapi({ example: '4800016644833' }),
  ean_code: z.string().optional().openapi({ example: '4800016644833' }),
  name: z.string().min(1, 'Product name is required').openapi({ example: 'Oishi Prawn Crackers 50g' }),
  code: z.string().optional().openapi({ example: 'P2678P' }),
  price: z.number().optional().default(0).openapi({ example: 24.50 }),
  price_with_vat: z.number().optional().default(0).openapi({ example: 27.44 }),
  supplier_name: z.string().optional().default('Savemore').openapi({ example: 'Liwayway Marketing' }),
  brand_name: z.string().optional().openapi({ example: 'Oishi' }),
  unit_name: z.string().optional().default('pc').openapi({ example: 'pack' }),
  image_url: z.string().optional().openapi({ example: 'https://example.com/item.jpg' }),
  ae_name: z.string().optional().openapi({ example: 'Jaezelle Benito' }),
  ae_email: z.string().optional().openapi({ example: 'jaezelle.benito@pingconmarketing.com' }),
  version_mode: z.enum(['auto', 'new_version', 'update_in_place']).optional().openapi({ description: 'Case A: Whether to append a new same-row version or update the active Default in place', example: 'new_version' }),
  version_label: z.string().optional().openapi({ description: 'Optional change note for the saved version', example: '2026 Price Update' }),
  set_as_default: z.boolean().optional().default(true).openapi({ description: 'Whether the new version becomes the active Default for scanner auto-fill' }),
  barcode_role: z.enum(['active', 'new', 'old']).optional().openapi({ description: 'Case B: Explicit Old/New barcode transition role' }),
  replaces_barcode: z.string().optional().openapi({ description: 'Case B: Old barcode replaced by this barcode' }),
  replaced_by_barcode: z.string().optional().openapi({ description: 'Case B: New barcode replacing this barcode' })
}).openapi('CreateProductRequest');

export function registerProductRoutes(registry) {
  // GET /api/v1/products/lookup (Public Serverless Proxy + Reverse Geocode)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/products/lookup',
    summary: 'Public Barcode/Product Lookup & Pinpoint GPS Reverse-Geocode Proxy',
    description: 'Secure server-side proxy resolving barcodes/SKUs across Supabase & ERPLY catalog (Unique Barcode: 1 Barcode = 1 Row; Shared SKU: 1 SKU -> Many Barcodes, returning `matchedBy`, `alternateMatchesCount`, and `alternateMatches` when an SKU maps to multiple barcodes), OR reverse-geocoding dock GPS coordinates (`?action=reverse-geocode&lat=...&lon=...`) using Priority 1 Known Warehouse / Dock Geofence Anchors (`rma_settings.known_gps_locations`, seeded Pingcon Warehouse 64 Mendez Rd, Baesa, Quezon City 1106), Priority 2 Google Maps Geocoding API, and Priority 3 Nominatim `zoom=18` Street+ZIP resolution (`API_ROUTE_COUNT === 12`).',
    tags: ['Products & Catalog'],
    request: {
      query: z.object({
        action: z.enum(['reverse-geocode']).optional().openapi({ description: 'Set to `reverse-geocode` with `lat` and `lon` to resolve human-readable address details', example: 'reverse-geocode' }),
        lat: z.string().optional().openapi({ description: 'GPS latitude for reverse-geocode action', example: '14.5764' }),
        lon: z.string().optional().openapi({ description: 'GPS longitude for reverse-geocode action', example: '121.0851' }),
        barcode: z.string().optional().openapi({ description: 'Barcode or SKU code to scan and resolve', example: '4800016644833' }),
        search: z.string().optional().openapi({ description: 'Keyword search across product names and SKUs', example: 'Bonita' }),
        limit: z.string().optional().openapi({ description: 'Maximum products to return', example: '25' })
      })
    },
    responses: {
      200: {
        description: 'Product lookup or reverse-geocode result',
        content: {
          'application/json': {
            schema: z.object({
              success: z.boolean().openapi({ example: true }),
              found: z.boolean().optional().openapi({ example: true }),
              source: z.string().optional().openapi({ example: 'known_gps_anchor' }),
              anchorName: z.string().optional().openapi({ example: 'Pingcon Warehouse' }),
              distanceMeters: z.number().optional().openapi({ example: 0 }),
              product: ProductSchema.nullable().optional(),
              matchedBy: z.enum(['barcode', 'sku']).optional().openapi({ example: 'barcode' }),
              alternateMatchesCount: z.number().int().optional().openapi({ example: 1 }),
              alternateMatches: z.array(ProductSchema).optional(),
              products: z.array(ProductSchema).optional(),
              street: z.string().optional().openapi({ example: '64 Mendez Rd' }),
              barangay: z.string().optional().openapi({ example: 'Baesa' }),
              city: z.string().optional().openapi({ example: 'Quezon City' }),
              region: z.string().optional().openapi({ example: 'Metro Manila' }),
              zip: z.string().optional().openapi({ example: '1106' }),
              formatted: z.string().optional().openapi({ example: '64 Mendez Rd, Baesa, Quezon City, Metro Manila 1106' }),
              lines: z.array(z.string()).optional()
            })
          }
        }
      }
    }
  });

  // GET /api/v1/products
  registry.registerPath({
    method: 'get',
    path: '/api/v1/products',
    summary: 'Search & List Products Catalog',
    description: 'Retrieve items from the wholesale master catalog filtered by barcode, SKU code, or keyword search.',
    tags: ['Products & Catalog'],
    request: {
      query: PaginationQuerySchema.extend({
        barcode: z.string().optional().openapi({ description: 'Filter by exact product barcode', example: '4800016644833' }),
        code: z.string().optional().openapi({ description: 'Filter by SKU item code', example: 'P2678P' }),
        search: z.string().optional().openapi({ description: 'Search name or barcode', example: 'Crackers' })
      })
    },
    responses: {
      200: {
        description: 'Matching products',
        content: {
          'application/json': {
            schema: z.object({
              success: z.boolean().openapi({ example: true }),
              client: z.string().openapi({ example: 'Arlito' }),
              total: z.number().openapi({ example: 450 }),
              limit: z.number().openapi({ example: 50 }),
              offset: z.number().openapi({ example: 0 }),
              data: z.array(ProductSchema)
            })
          }
        }
      },
      401: { description: 'Unauthorized', content: { 'application/json': { schema: StandardErrorSchema } } }
    }
  });

  // POST /api/v1/products
  registry.registerPath({
    method: 'post',
    path: '/api/v1/products',
    summary: 'Create or Upsert Product (Unique Barcode / Multi-Barcode SKU)',
    description: 'Creates or updates a product matched by numeric `id` or unique `barcode` (1 Barcode = 1 Row; Case A preserves prior SKU/price/name versions in `sku_versions` on the same row and mirrors the selected `default_version_id` onto top-level columns for scanner auto-fill). Case B: Multiple barcodes may share the same SKU (`code`) as separate rows linked via `barcode_role` (`old`/`new`), `replaces_barcode`, and `replaced_by_barcode`.',
    tags: ['Products & Catalog'],
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: CreateProductSchema
          }
        }
      }
    },
    responses: {
      201: {
        description: 'Product upserted',
        content: {
          'application/json': {
            schema: z.object({
              success: z.boolean().openapi({ example: true }),
              message: z.string().openapi({ example: 'Product saved successfully.' }),
              data: ProductSchema
            })
          }
        }
      },
      400: { description: 'Bad request', content: { 'application/json': { schema: StandardErrorSchema } } }
    }
  });

  // GET /api/v1/products/{id}
  registry.registerPath({
    method: 'get',
    path: '/api/v1/products/{id}',
    summary: 'Get Product Details',
    description: 'Retrieve a product by its numeric ID or its barcode.',
    tags: ['Products & Catalog'],
    request: {
      params: z.object({
        id: z.string().openapi({ description: 'Numeric ID or Barcode', example: '4800016644833' })
      })
    },
    responses: {
      200: {
        description: 'Product found',
        content: {
          'application/json': {
            schema: z.object({
              success: z.boolean().openapi({ example: true }),
              data: ProductSchema
            })
          }
        }
      },
      404: { description: 'Product not found', content: { 'application/json': { schema: StandardErrorSchema } } }
    }
  });
}
