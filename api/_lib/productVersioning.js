/**
 * Serverless copy of Product Barcode & SKU / Metadata Versioning utilities
 * (mirrors src/utils/productVersioning.js for Vercel API routes under api/).
 */
export {
  extractCleanBrandAndPcs,
  encodeBrandWithPcs,
  generateVersionId,
  createVersionSnapshot,
  parseRawVersionsArray,
  normalizeProductVersions,
  getDefaultProductVersion,
  applyDefaultVersionToProduct,
  buildTopLevelDbFieldsFromVersion,
  hasTrackedMetadataChanged,
  mergeProductVersionOnSave,
  switchDefaultProductVersion,
  deleteProductVersionFromList,
  buildSkuBarcodeRelationships
} from '../../src/utils/productVersioning.js';
