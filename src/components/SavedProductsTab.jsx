import React, { useState, useMemo, useEffect } from 'react';
import { 
  Package, 
  Search, 
  Plus, 
  Edit3, 
  Trash2, 
  CheckCircle, 
  Image as ImageIcon, 
  ExternalLink, 
  X, 
  RefreshCw, 
  List, 
  LayoutGrid, 
  Copy, 
  Check,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Filter,
  RotateCcw,
  Layers,
  History,
  Building2,
  ArrowRight,
  ArrowLeft,
  Star
} from 'lucide-react';
import ImageLightboxModal from './ImageLightboxModal';
import TablePagination from './TablePagination';
import { copyTextSafe } from '../utils/clipboard';
import { useIsDesktopMd } from '../hooks/useIsDesktopMd';
import { buildItemSuppliersIndex, getItemKnownSuppliers, isRealSupplierName } from '../utils/rmaHelpers';
import { normalizeProductVersions, buildSkuBarcodeRelationships } from '../utils/productVersioning';

/**
 * Pure presentational multi-supplier display helper (strictly display-only;
 * zero changes to supplier resolution, filtering, emailing, or RMA logic).
 */
function SupplierDisplayBadgeGroup({ suppliers = [], alignRight = false }) {
  const [expanded, setExpanded] = useState(false);
  const safeList = Array.isArray(suppliers) && suppliers.length > 0 ? suppliers : ['Pending Assignment'];

  if (safeList.length <= 1) {
    const label = safeList[0] || 'Pending Assignment';
    const isPending = !isRealSupplierName(label);
    return (
      <div
        data-testid="product-suppliers-single"
        className={`inline-flex items-center gap-1 max-w-full ${alignRight ? 'justify-end' : 'justify-start'}`}
        title={isPending ? 'Supplier pending assignment' : `Single supplier: ${label}`}
      >
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-bold border max-w-full ${
          isPending
            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            : 'bg-slate-100/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200/90 dark:border-slate-700'
        }`}>
          <Building2 className={`w-2.5 h-2.5 shrink-0 ${isPending ? 'text-amber-500 dark:text-amber-400' : 'text-slate-400 dark:text-slate-500'}`} />
          <span className="truncate">{isPending ? 'Pending Assignment' : label}</span>
        </span>
      </div>
    );
  }

  const primarySupplier = safeList[0];
  const additionalSuppliers = safeList.slice(1);
  const visibleAdditional = expanded ? additionalSuppliers : additionalSuppliers.slice(0, 1);
  const hiddenCount = Math.max(0, additionalSuppliers.length - visibleAdditional.length);

  return (
    <div
      data-testid="product-suppliers-multi"
      className={`space-y-1 max-w-full ${alignRight ? 'flex flex-col items-end' : ''}`}
      title={`Multiple known suppliers (${safeList.length}): ${safeList.join(', ')}`}
    >
      <div className={`flex items-center gap-1 flex-wrap ${alignRight ? 'justify-end' : 'justify-start'}`}>
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/90 dark:border-indigo-800 whitespace-nowrap">
          <Building2 className="w-2.5 h-2.5 shrink-0" />
          {safeList.length} Suppliers
        </span>
        <span
          data-testid="product-supplier-primary"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-tight bg-slate-100 dark:bg-slate-700/90 text-slate-900 dark:text-white border border-slate-300/90 dark:border-slate-600"
          title={`Primary catalog supplier: ${primarySupplier}`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
          <span className="truncate max-w-[140px]">{primarySupplier}</span>
        </span>
      </div>

      <div className={`flex flex-wrap items-center gap-1 ${alignRight ? 'justify-end' : 'justify-start'}`}>
        {visibleAdditional.map((sup, idx) => (
          <span
            key={`${sup}-${idx}`}
            data-testid="product-supplier-additional"
            className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold leading-tight bg-blue-50/90 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 border border-blue-200/80 dark:border-blue-800/80"
            title={`Additional known supplier: ${sup}`}
          >
            <span className="truncate max-w-[140px]">{sup}</span>
          </span>
        ))}
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-indigo-100/80 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-200/80 dark:hover:bg-indigo-900 transition-colors cursor-pointer"
            title={`Show ${hiddenCount} more supplier${hiddenCount > 1 ? 's' : ''}`}
          >
            +{hiddenCount} more
          </button>
        )}
        {expanded && additionalSuppliers.length > 1 && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9.5px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            Less
          </button>
        )}
      </div>
    </div>
  );
}

export default function SavedProductsTab({ 
  products = [], 
  reports = [],
  isLoading = false,
  onAddProduct, 
  onEditProduct, 
  onDeleteProduct,
  onBulkDeleteProduct,
  onSetDefaultVersion,
  currentUser 
}) {
  const [filterQuery, setFilterQuery] = useState('');
  const [filterSupplier, setFilterSupplier] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortField, setSortField] = useState('id');
  const [sortDirection, setSortDirection] = useState('desc');
  const [selectedLightbox, setSelectedLightbox] = useState(null);
  const [versionModalProduct, setVersionModalProduct] = useState(null);
  const [switchingVersionId, setSwitchingVersionId] = useState(null);
  const [versionSwitchError, setVersionSwitchError] = useState(null);
  const [copiedBarcode, setCopiedBarcode] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedProductIds, setSelectedProductIds] = useState(new Set());
  
  // Automatically prune orphan product selection IDs whenever products list updates
  useEffect(() => {
    setSelectedProductIds(prev => {
      if (prev.size === 0) return prev;
      const valid = new Set(products.flatMap(p => [p.id, p.barcode].filter(Boolean)));
      const next = new Set([...prev].filter(id => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [products]);
  
  // File Explorer view type toggle: default to 'table' (rows list) as requested
  const isDesktopMd = useIsDesktopMd();
  const [viewMode, setViewMode] = useState(() => {
    return localStorage.getItem('rma_saved_products_view_mode') || 'table';
  });

  const canEdit = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
  const canDelete = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';

  const handleSetViewMode = (mode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('rma_saved_products_view_mode', mode);
    } catch (e) {}
  };

  const copyToClipboard = (barcode) => {
    if (!barcode) return;
    copyTextSafe(barcode);
    setCopiedBarcode(barcode);
    setTimeout(() => setCopiedBarcode(null), 2000);
  };

  // Display-only index of all real suppliers seen across existing catalog & RMA records
  const itemSuppliersIndex = useMemo(() => {
    return buildItemSuppliersIndex(products, reports);
  }, [products, reports]);

  // Derive unique suppliers for the filter dropdown (including suppliers from existing records)
  const uniqueSuppliers = useMemo(() => {
    const set = new Set();
    products.forEach(p => {
      const known = getItemKnownSuppliers(p, itemSuppliersIndex);
      if (known.length > 0) {
        known.forEach(s => set.add(s));
      } else {
        const s = p.supplier_name || p.supplierName;
        if (s && s.trim()) set.add(s.trim());
      }
    });
    return Array.from(set).sort();
  }, [products, itemSuppliersIndex]);

  // Detect shared SKUs (1 SKU -> Many Barcodes) & Old <-> New Barcode relationships (Case B)
  // plus count barcodes with multiple SKU/info versions (Case A)
  const { skuCounts, sharedSkuRowsCount, versionedRowsCount, skuRelationships } = useMemo(() => {
    const sMap = new Map();
    let versionedRows = 0;
    products.forEach(p => {
      const s = String(p.code || p.sku || '').trim().toLowerCase();
      if (s) sMap.set(s, (sMap.get(s) || 0) + 1);
      if (normalizeProductVersions(p).length > 1) versionedRows++;
    });
    const relationships = buildSkuBarcodeRelationships(products);
    let sharedRows = 0;
    products.forEach(p => {
      const rel = relationships.byId.get(p.id) || relationships.byBarcode.get(String(p.barcode || '').trim());
      if (rel?.isSharedSku) sharedRows++;
    });
    return {
      skuCounts: sMap,
      sharedSkuRowsCount: sharedRows,
      versionedRowsCount: versionedRows,
      skuRelationships: relationships
    };
  }, [products]);

  // Keep versionModalProduct synchronized when products list refreshes after a Default switch
  const activeVersionModalProduct = useMemo(() => {
    if (!versionModalProduct) return null;
    return (
      products.find(p => (versionModalProduct.id && p.id === versionModalProduct.id) || p.barcode === versionModalProduct.barcode) ||
      versionModalProduct
    );
  }, [versionModalProduct, products]);

  const handleQuickSwitchDefaultVersion = async (product, versionId) => {
    if (!onSetDefaultVersion || !product?.id || !versionId) return;
    setSwitchingVersionId(versionId);
    setVersionSwitchError(null);
    try {
      await onSetDefaultVersion(product, versionId);
    } catch (err) {
      setVersionSwitchError(err?.message || 'Failed to switch default version.');
    } finally {
      setSwitchingVersionId(null);
    }
  };

  // Handle column header sorting
  const handleSort = (field) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setCurrentPage(1);
  };

  // Filter and sort products
  const processedProducts = useMemo(() => {
    const q = filterQuery.toLowerCase().trim();

    let list = products.filter(p => {
      const knownSuppliers = getItemKnownSuppliers(p, itemSuppliersIndex);
      const fallbackSupplier = (p.supplier_name || p.supplierName || '').trim();

      // Text search
      if (q) {
        const matchesSupplier = knownSuppliers.some(s => s.toLowerCase().includes(q)) ||
          fallbackSupplier.toLowerCase().includes(q);
        const matches = (
          (p.name || '').toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q) ||
          (p.code || '').toLowerCase().includes(q) ||
          String(p.id || '').includes(q) ||
          matchesSupplier
        );
        if (!matches) return false;
      }

      // Supplier filter (matches primary or any supplier seen in existing records)
      if (filterSupplier !== 'all') {
        const filterLower = filterSupplier.toLowerCase();
        const matchesFilter =
          knownSuppliers.some(s => s.toLowerCase() === filterLower) ||
          fallbackSupplier.toLowerCase() === filterLower;
        if (!matchesFilter) return false;
      }

      // Status / Mapping filter
      if (filterStatus === 'verified' && p.is_verified === false) return false;
      if (filterStatus === 'pending' && p.is_verified !== false) return false;
      if (filterStatus === 'shared') {
        const rel = skuRelationships.byId.get(p.id) || skuRelationships.byBarcode.get(String(p.barcode || '').trim());
        if (!rel?.isSharedSku) return false;
      }
      if (filterStatus === 'versioned') {
        if (normalizeProductVersions(p).length <= 1) return false;
      }

      return true;
    });

    // Sorting
    list.sort((a, b) => {
      let valA, valB;
      switch (sortField) {
        case 'id':
          valA = Number(a.id) || 0;
          valB = Number(b.id) || 0;
          break;
        case 'barcode':
          valA = String(a.barcode || '').toLowerCase();
          valB = String(b.barcode || '').toLowerCase();
          break;
        case 'code':
          valA = String(a.code || a.sku || '').toLowerCase();
          valB = String(b.code || b.sku || '').toLowerCase();
          break;
        case 'name':
          valA = String(a.name || '').toLowerCase();
          valB = String(b.name || '').toLowerCase();
          break;
        case 'price':
          valA = Number(a.price_with_vat || a.price || 0);
          valB = Number(b.price_with_vat || b.price || 0);
          break;
        case 'supplier':
          valA = String(a.supplier_name || a.supplierName || '').toLowerCase();
          valB = String(b.supplier_name || b.supplierName || '').toLowerCase();
          break;
        case 'status':
          valA = a.is_verified !== false ? 1 : 0;
          valB = b.is_verified !== false ? 1 : 0;
          break;
        default:
          valA = a.id;
          valB = b.id;
      }

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }, [products, filterQuery, filterSupplier, filterStatus, sortField, sortDirection, skuCounts, skuRelationships, itemSuppliersIndex]);

  // Paginated slice
  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return processedProducts.slice(start, start + pageSize);
  }, [processedProducts, currentPage, pageSize]);

  const hasActiveFilters = filterQuery || filterSupplier !== 'all' || filterStatus !== 'all';

  const resetFilters = () => {
    setFilterQuery('');
    setFilterSupplier('all');
    setFilterStatus('all');
    setCurrentPage(1);
    setSelectedProductIds(new Set());
  };

  // Bulk Selection Helpers
  const isAllPageSelected = useMemo(() => {
    if (paginatedProducts.length === 0) return false;
    return paginatedProducts.every(p => selectedProductIds.has(p.id || p.barcode));
  }, [paginatedProducts, selectedProductIds]);

  const toggleSelectProduct = (id) => {
    setSelectedProductIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllPage = () => {
    setSelectedProductIds(prev => {
      const next = new Set(prev);
      if (isAllPageSelected) {
        paginatedProducts.forEach(p => next.delete(p.id || p.barcode));
      } else {
        paginatedProducts.forEach(p => next.add(p.id || p.barcode));
      }
      return next;
    });
  };

  const selectAllFiltered = () => {
    const next = new Set();
    processedProducts.forEach(p => next.add(p.id || p.barcode));
    setSelectedProductIds(next);
  };

  const clearSelection = () => {
    setSelectedProductIds(new Set());
  };

  const selectedProductsList = useMemo(() => {
    return products.filter(p => selectedProductIds.has(p.id || p.barcode));
  }, [products, selectedProductIds]);

  const renderSortIndicator = (field) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-300 group-hover:text-slate-400 shrink-0 ml-1" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-indigo-600 shrink-0 ml-1" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-indigo-600 shrink-0 ml-1" />
    );
  };

  return (
    <div className="space-y-4 w-full min-w-0 box-border">
      {/* Top Controls Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-3xl p-4 sm:p-5 shadow-sm w-full min-w-0 box-border">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0 shadow-inner">
            <Package className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                Verified Products Catalog
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 shrink-0">
                {products.length} Items in DB
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Custom catalog items saved with verified barcodes & reference photos.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2.5 w-full sm:w-auto shrink-0 flex-wrap">
          {/* File Explorer Style View Type Switcher */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-900/80 p-1 rounded-2xl border border-slate-200/80 dark:border-slate-700 shrink-0">
            <button
              type="button"
              onClick={() => handleSetViewMode('table')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
              }`}
              title="Rows / Table View (with SN column)"
            >
              <List className="w-3.5 h-3.5" />
              <span>Rows List</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('grid')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
              }`}
              title="Grid Cards View"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Grid Cards</span>
            </button>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={onAddProduct}
              className="px-3.5 sm:px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md shadow-blue-600/20 transition-all shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Product</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter / Search & Sort Controls Toolbar */}
      <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-3xl p-3.5 sm:p-4 shadow-sm space-y-3 w-full min-w-0 box-border">
        <div className="flex flex-col md:flex-row md:items-center gap-2.5 w-full min-w-0">
          {/* Search Box */}
          <div className="relative w-full md:flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 shrink-0" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => {
                setFilterQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search by SN (#), product name, barcode, SKU, or supplier..."
              className="w-full min-w-0 pl-10 pr-9 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 transition-all box-border"
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => {
                  setFilterQuery('');
                  setCurrentPage(1);
                }}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Supplier & Status Dropdown Filters in responsive layout */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:items-center gap-2 w-full md:w-auto min-w-0">
            <select
              value={filterSupplier}
              onChange={(e) => {
                setFilterSupplier(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full md:w-auto min-w-0 px-3 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 transition-all cursor-pointer truncate box-border"
            >
              <option value="all">All Suppliers ({uniqueSuppliers.length})</option>
              {uniqueSuppliers.map(sup => (
                <option key={sup} value={sup}>{sup}</option>
              ))}
            </select>

            {/* Status Dropdown Filter */}
            <select
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full md:w-auto min-w-0 px-3 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 transition-all cursor-pointer truncate box-border"
            >
              <option value="all">All Status</option>
              <option value="verified">Verified Only</option>
              <option value="pending">Pending Verification</option>
              <option value="shared">Shared SKUs / Old-New Barcodes ({sharedSkuRowsCount})</option>
              <option value="versioned">Versioned Barcodes ({versionedRowsCount})</option>
            </select>

            {/* Reset Filters Button */}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="w-full md:w-auto px-3 py-2.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-200 rounded-2xl text-xs font-bold flex items-center justify-center gap-1 transition-colors shrink-0 cursor-pointer box-border"
                title="Reset all filters"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Filter Summary & Active Sort Notice */}
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1 pt-0.5 font-medium">
          <div>
            Showing <strong className="text-slate-900 dark:text-white font-bold">{processedProducts.length}</strong> of {products.length} products
            {hasActiveFilters && <span className="text-indigo-600 dark:text-indigo-400 font-bold ml-1.5">• Filter active</span>}
          </div>
          <div className="text-slate-400 dark:text-slate-500">
            Click column headers to sort (<strong className="text-slate-700 dark:text-slate-300 capitalize">{sortField}</strong> {sortDirection === 'asc' ? '▲' : '▼'})
          </div>
        </div>
      </div>

      {/* Products Content: Loading / Empty / Table / Grid */}
      {isLoading ? (
        <div className="py-16 text-center text-slate-400 space-y-2 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-3xl p-6">
          <RefreshCw className="w-6 h-6 mx-auto animate-spin text-indigo-600 dark:text-indigo-400" />
          <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Loading custom catalog from Supabase...</p>
        </div>
      ) : processedProducts.length === 0 ? (
        <div className="py-14 text-center text-slate-400 space-y-2 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-3xl p-6 shadow-sm">
          <Package className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
            {hasActiveFilters ? 'No products match the selected filters' : 'No saved products in custom database yet'}
          </p>
          <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline"
              >
                Click here to clear all filters
              </button>
            ) : (
              'When you verify pending barcodes or add items, they will appear here with instant edit and delete controls.'
            )}
          </p>
          {canEdit && !hasActiveFilters && (
            <button
              type="button"
              onClick={onAddProduct}
              className="mt-3 px-4 py-2 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold rounded-xl text-xs inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Your First Product</span>
            </button>
          )}
        </div>
      ) : (
        <>
        {viewMode === 'table' && isDesktopMd && (
        /* ============================================================ */
        /* VIEW 1: PRODUCTION-LEVEL ROW LIST / TABLE VIEW WITH SORTABLE HEADERS */
        /* ============================================================ */
        <div className="bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-3xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-700 text-[10.5px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 select-none">
                  {/* Select All Checkbox Header */}
                  <th className="py-2.5 px-1.5 w-7 text-center">
                    <input
                      type="checkbox"
                      checked={isAllPageSelected}
                      onChange={toggleSelectAllPage}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                      title={isAllPageSelected ? "Deselect all on this page" : "Select all on this page"}
                    />
                  </th>
                  <th 
                    onClick={() => handleSort('id')}
                    className="py-2.5 px-1.5 font-black text-slate-900 dark:text-white w-10 cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors group"
                    title="Click to sort by Serial Number"
                  >
                    <div className="flex items-center">
                      <span>SN</span>
                      {renderSortIndicator('id')}
                    </div>
                  </th>
                  <th className="py-2.5 px-1 w-10 text-center">Photo</th>
                  <th 
                    onClick={() => handleSort('barcode')}
                    className="py-2.5 px-1.5 font-bold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors group"
                    title="Click to sort by Barcode"
                  >
                    <div className="flex items-center">
                      <span>Barcode</span>
                      {renderSortIndicator('barcode')}
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('code')}
                    className="py-2.5 px-1.5 font-bold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors group"
                    title="Click to sort by SKU / Code"
                  >
                    <div className="flex items-center">
                      <span>SKU / Code</span>
                      {renderSortIndicator('code')}
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('name')}
                    className="py-2.5 px-1.5 font-bold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors group"
                    title="Click to sort by Product Name"
                  >
                    <div className="flex items-center">
                      <span>Product Name</span>
                      {renderSortIndicator('name')}
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('price')}
                    className="py-2.5 px-1.5 text-right font-bold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors group whitespace-nowrap"
                    title="Click to sort by Price"
                  >
                    <div className="flex items-center justify-end">
                      <span>Price (w/ VAT)</span>
                      {renderSortIndicator('price')}
                    </div>
                  </th>
                  <th 
                    onClick={() => handleSort('supplier')}
                    className="py-2.5 px-1.5 font-bold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors group"
                    title="Click to sort by Supplier"
                  >
                    <div className="flex items-center">
                      <span>Supplier</span>
                      {renderSortIndicator('supplier')}
                    </div>
                  </th>
                  <th className="py-2.5 px-1.5 font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    Customer AE
                  </th>
                  <th 
                    onClick={() => handleSort('status')}
                    className="py-2.5 px-1 text-center font-bold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors group"
                    title="Click to sort by Status"
                  >
                    <div className="flex items-center justify-center">
                      <span>Status</span>
                      {renderSortIndicator('status')}
                    </div>
                  </th>
                  <th className="py-2.5 px-1.5 text-right font-bold w-16 whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 font-medium">
                {paginatedProducts.map((product, idx) => {
                  const hasPhoto = Boolean(product.image_url || product.imageUrl);
                  const photoSrc = product.image_url || product.imageUrl;
                  const isCopied = copiedBarcode === product.barcode;
                  const isSelected = selectedProductIds.has(product.id || product.barcode);
                  const cleanSkuLower = String(product.code || product.sku || '').trim().toLowerCase();
                  const sharedSkuCount = cleanSkuLower ? (skuCounts.get(cleanSkuLower) || 0) : 0;
                  const skuRel = skuRelationships.byId.get(product.id) || skuRelationships.byBarcode.get(String(product.barcode || '').trim());
                  const isSharedSku = Boolean(skuRel?.isSharedSku || sharedSkuCount > 1);
                  const productVersions = normalizeProductVersions(product);
                  const hasMultipleVersions = productVersions.length > 1;
                  const primaryCatalogSupplier = String(product.supplier_name || product.supplierName || '').trim();
                  const hasAssignedCatalogSupplier = isRealSupplierName(primaryCatalogSupplier);
                  const knownSuppliers = hasAssignedCatalogSupplier ? getItemKnownSuppliers(product, itemSuppliersIndex) : [];
                  const displaySuppliers = hasAssignedCatalogSupplier
                    ? (knownSuppliers.length > 0 ? knownSuppliers : [primaryCatalogSupplier])
                    : ['Pending Assignment'];

                  return (
                    <tr 
                      key={product.id || product.barcode} 
                      className={`transition-colors group ${
                        isSelected 
                          ? 'bg-indigo-50/80 dark:bg-indigo-950/50' 
                          : 'hover:bg-indigo-50/30 dark:hover:bg-slate-700/40'
                      }`}
                    >
                      {/* Individual Row Checkbox */}
                      <td className="py-2 px-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectProduct(product.id || product.barcode)}
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                        />
                      </td>

                      {/* 1. SN (SERIAL NUMBER / DATABASE ID) COLUMN - AT FAR LEFT */}
                      <td className="py-2 px-1.5 font-mono">
                        <span className="font-black text-indigo-900 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/90 dark:border-indigo-800 px-1.5 py-0.5 rounded-lg text-[10.5px] tracking-tight shadow-xs">
                          #{(currentPage - 1) * pageSize + idx + 1}
                        </span>
                      </td>

                      {/* 2. Photo thumbnail with Clickable Zoom Lightbox */}
                      <td className="py-2 px-1 text-center">
                        {hasPhoto ? (
                          <button
                            type="button"
                            onClick={() => setSelectedLightbox({
                              url: photoSrc,
                              title: product.name,
                              subtitle: `Barcode: ${product.barcode} • SN #${product.id} • ${product.supplier_name || 'Pending Assignment'}`
                            })}
                            className="w-9 h-9 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 inline-block hover:opacity-85 hover:scale-105 transition-all shadow-xs cursor-zoom-in"
                            title="Click to zoom reference photo in fullscreen"
                          >
                            <img 
                              src={photoSrc} 
                              alt={product.name} 
                              onError={(e) => {
                                if (!e.currentTarget.dataset.err) {
                                  e.currentTarget.dataset.err = '1';
                                  e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.75'%3E%3Crect width='18' height='18' x='3' y='3' rx='2'/%3E%3Ccircle cx='9' cy='9' r='2'/%3E%3Cpath d='m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21'/%3E%3C/svg%3E";
                                }
                              }}
                              className="w-full h-full object-cover" 
                            />
                          </button>
                        ) : (
                          <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center mx-auto border border-slate-200/80 dark:border-slate-700">
                            <ImageIcon className="w-4 h-4" />
                          </div>
                        )}
                      </td>

                      {/* 3. Barcode with copy button & Old/New Barcode transition indicator (Case B) */}
                      <td className="py-2 px-1.5 min-w-[155px]">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1 font-mono font-bold text-slate-800 dark:text-slate-200 text-[11px]">
                            <span>{product.barcode}</span>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(product.barcode)}
                              className="p-0.5 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-colors shrink-0"
                              title="Copy barcode"
                            >
                              {isCopied ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                          {skuRel?.role === 'old' && (
                            <div className="flex flex-wrap items-center gap-1 font-sans">
                              <span
                                data-testid="barcode-role-old"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800 whitespace-nowrap"
                              >
                                Old Barcode
                              </span>
                              {skuRel.replacedByBarcodes?.slice(0, 1).map((newBc) => (
                                <button
                                  key={newBc}
                                  type="button"
                                  onClick={() => {
                                    setFilterQuery(newBc);
                                    setCurrentPage(1);
                                  }}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer whitespace-nowrap"
                                  title={`Jump to New Barcode ${newBc}`}
                                >
                                  <ArrowRight className="w-2.5 h-2.5 shrink-0" />
                                  <span>New: {newBc}</span>
                                </button>
                              ))}
                            </div>
                          )}
                          {skuRel?.role === 'new' && (
                            <div className="flex flex-wrap items-center gap-1 font-sans">
                              <span
                                data-testid="barcode-role-new"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 whitespace-nowrap"
                              >
                                New Barcode
                              </span>
                              {skuRel.replacesBarcodes?.slice(0, 1).map((oldBc) => (
                                <button
                                  key={oldBc}
                                  type="button"
                                  onClick={() => {
                                    setFilterQuery(oldBc);
                                    setCurrentPage(1);
                                  }}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition-colors cursor-pointer whitespace-nowrap"
                                  title={`Jump to Old Barcode ${oldBc}`}
                                >
                                  <ArrowLeft className="w-2.5 h-2.5 shrink-0" />
                                  <span>Old: {oldBc}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* 4. SKU / Code with Same-Row Version Badge (Case A) & Shared SKU badge (Case B) */}
                      <td className="py-2 px-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        <div className="space-y-1">
                          {product.code ? (
                            <span className="font-bold text-slate-700 dark:text-slate-200 block whitespace-nowrap">
                              {product.code}
                            </span>
                          ) : (
                            <span className="text-slate-300 dark:text-slate-600 italic">—</span>
                          )}
                          <div className="flex flex-wrap items-center gap-1 font-sans">
                            {hasMultipleVersions && (
                              <button
                                type="button"
                                data-testid="product-versions-badge"
                                onClick={() => {
                                  setVersionSwitchError(null);
                                  setVersionModalProduct(product);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-indigo-50 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 transition-colors cursor-pointer whitespace-nowrap"
                                title="View SKU & info history or switch Default version for scanner"
                              >
                                <History className="w-2.5 h-2.5 shrink-0" />
                                <span>Default • {productVersions.length} Versions</span>
                              </button>
                            )}
                            {isSharedSku && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 whitespace-nowrap">
                                <Layers className="w-2.5 h-2.5 shrink-0" />
                                Shared ({skuRel?.sharedCount || sharedSkuCount} Barcodes)
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 5. Product Name */}
                      <td className="py-2 px-1.5 font-bold text-slate-900 dark:text-white max-w-[160px] truncate" title={product.name}>
                        {product.name}
                      </td>

                      {/* 6. Price (w/ VAT) */}
                      <td className="py-2 px-1.5 text-right font-mono font-black text-emerald-600 dark:text-emerald-400 text-xs whitespace-nowrap">
                        ₱{Number(product.price_with_vat || product.priceWithVat || product.price || 0).toFixed(2)}
                      </td>

                      {/* 7. Supplier(s) - display-only visual clarity for single vs. multiple suppliers */}
                      <td className="py-2 px-1.5 font-semibold text-xs text-slate-700 dark:text-slate-300 min-w-[165px] max-w-[260px]">
                        <SupplierDisplayBadgeGroup suppliers={displaySuppliers} />
                      </td>

                      {/* 8. Customer AE */}
                      <td className="py-2 px-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 truncate max-w-[105px]">
                        {product.ae_name ? (
                          <div title={`${product.ae_name} (${product.ae_email || ''})`}>
                            <div className="font-bold text-slate-800 dark:text-slate-200 truncate">{product.ae_name}</div>
                            {product.ae_email && (
                              <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate">{product.ae_email}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400 text-[11px] font-bold">Unassigned</span>
                        )}
                      </td>

                      {/* 9. Status */}
                      <td className="py-2 px-1 text-center">
                        <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                          product.is_verified !== false 
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' 
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                        }`}>
                          {product.is_verified !== false ? 'VERIFIED' : 'PENDING'}
                        </span>
                      </td>

                      {/* 10. Actions: Edit & Delete */}
                      <td className="py-2 px-1.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => onEditProduct(product)}
                              className="p-1 text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition-colors"
                              title="Edit product"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => onDeleteProduct(product)}
                              className="p-1 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors"
                              title="Delete product"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Floating Bulk Action Bar for Table */}
          {selectedProductIds.size > 0 && (
            <div className="p-3 sm:px-4 bg-slate-900/95 dark:bg-slate-950/95 text-white border-t border-slate-700 flex flex-wrap items-center justify-between gap-3 animate-in fade-in">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center text-xs font-black">
                  {selectedProductIds.size}
                </span>
                <span className="text-xs font-bold text-slate-200">
                  {selectedProductIds.size} product{selectedProductIds.size > 1 ? 's' : ''} selected
                </span>
                {selectedProductIds.size < processedProducts.length && (
                  <button
                    type="button"
                    onClick={selectAllFiltered}
                    className="text-xs text-indigo-300 hover:text-white underline font-semibold ml-1 cursor-pointer"
                  >
                    Select all {processedProducts.length} filtered
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={clearSelection}
                  className="px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                >
                  Deselect
                </button>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => onBulkDeleteProduct && onBulkDeleteProduct(selectedProductsList)}
                    className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected ({selectedProductIds.size})</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <TablePagination
            currentPage={currentPage}
            totalItems={processedProducts.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[10, 25, 50, 100]}
            itemLabel="verified products"
          />
        </div>
        )}

        {/* ============================================================ */}
        {/* VIEW 2: FILE EXPLORER STYLE GRID CARDS (Auto on <md)         */}
        {/* ============================================================ */}
        {(!isDesktopMd || viewMode !== 'table') && (
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3.5">
            {paginatedProducts.map((product, idx) => {
            const hasPhoto = Boolean(product.image_url || product.imageUrl);
            const photoSrc = product.image_url || product.imageUrl;
            const isSelected = selectedProductIds.has(product.id || product.barcode);
            const cleanSkuLower = String(product.code || product.sku || '').trim().toLowerCase();
            const sharedSkuCount = cleanSkuLower ? (skuCounts.get(cleanSkuLower) || 0) : 0;
            const skuRel = skuRelationships.byId.get(product.id) || skuRelationships.byBarcode.get(String(product.barcode || '').trim());
            const isSharedSku = Boolean(skuRel?.isSharedSku || sharedSkuCount > 1);
            const productVersions = normalizeProductVersions(product);
            const hasMultipleVersions = productVersions.length > 1;
            const primaryCatalogSupplier = String(product.supplier_name || product.supplierName || '').trim();
            const hasAssignedCatalogSupplier = isRealSupplierName(primaryCatalogSupplier);
            const knownSuppliers = hasAssignedCatalogSupplier ? getItemKnownSuppliers(product, itemSuppliersIndex) : [];
            const displaySuppliers = hasAssignedCatalogSupplier
              ? (knownSuppliers.length > 0 ? knownSuppliers : [primaryCatalogSupplier])
              : ['Pending Assignment'];

            return (
              <div 
                key={product.id || product.barcode}
                className={`border rounded-3xl p-4 shadow-sm hover:shadow-md transition-all flex flex-col justify-between space-y-3 group ${
                  isSelected
                    ? 'bg-indigo-50/90 dark:bg-indigo-950/60 border-indigo-500'
                    : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-500'
                }`}
              >
                <div>
                  {/* Top: Checkbox + SN Badge + Verified Badge */}
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectProduct(product.id || product.barcode)}
                        className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                      />
                      <span className="font-mono font-black text-xs text-indigo-900 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/80 border border-indigo-200/80 dark:border-indigo-800 px-2 py-0.5 rounded-lg">
                        SN #{(currentPage - 1) * pageSize + idx + 1}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      VERIFIED
                    </span>
                  </div>

                  {/* Photo & Details */}
                  <div className="flex items-start gap-3">
                    {hasPhoto ? (
                      <div 
                        onClick={() => setSelectedLightbox({
                          url: photoSrc,
                          title: product.name,
                          subtitle: `Barcode: ${product.barcode} • SN #${product.id} • ${product.supplier_name || 'Pending Assignment'}`
                        })}
                        className="w-16 h-16 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 shrink-0 cursor-zoom-in hover:opacity-90 relative"
                        title="Click to zoom reference photo in fullscreen"
                      >
                        <img src={photoSrc} alt={product.name} className="w-full h-full object-cover" />
                      </div>
                    ) : (
                      <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-400 dark:text-indigo-400 flex items-center justify-center shrink-0 border border-indigo-100 dark:border-indigo-900">
                        <ImageIcon className="w-6 h-6" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      {product.code && (
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 font-bold truncate mb-0.5">
                          SKU: <span className="text-slate-800 dark:text-slate-200">{product.code}</span>
                        </div>
                      )}
                      
                      <h4 className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm line-clamp-2 leading-tight">
                        {product.name}
                      </h4>
                      
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1 truncate">
                        Barcode: <strong className="text-slate-800 dark:text-slate-200">{product.barcode}</strong>
                      </div>

                      {(hasMultipleVersions || isSharedSku || skuRel?.role === 'old' || skuRel?.role === 'new') && (
                        <div className="flex flex-wrap items-center gap-1 mt-1.5">
                          {skuRel?.role === 'old' && (
                            <span
                              data-testid="barcode-role-old"
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800"
                            >
                              Old Barcode
                              {skuRel.replacedByBarcodes?.[0] ? ` → ${skuRel.replacedByBarcodes[0]}` : ''}
                            </span>
                          )}
                          {skuRel?.role === 'new' && (
                            <span
                              data-testid="barcode-role-new"
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800"
                            >
                              New Barcode
                              {skuRel.replacesBarcodes?.[0] ? ` ← ${skuRel.replacesBarcodes[0]}` : ''}
                            </span>
                          )}
                          {hasMultipleVersions && (
                            <button
                              type="button"
                              data-testid="product-versions-badge"
                              onClick={() => {
                                setVersionSwitchError(null);
                                setVersionModalProduct(product);
                              }}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-indigo-50 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 transition-colors cursor-pointer"
                            >
                              <History className="w-2.5 h-2.5" />
                              Default • {productVersions.length} Versions
                            </button>
                          )}
                          {isSharedSku && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              <Layers className="w-2.5 h-2.5" />
                              Shared SKU ({skuRel?.sharedCount || sharedSkuCount} Barcodes)
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Metadata: Price & Supplier(s) & AE */}
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-700/60 flex items-start justify-between gap-2 text-xs">
                    <div className="shrink-0">
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 block font-medium">Price (w/ VAT)</span>
                      <span className="font-black text-emerald-600 dark:text-emerald-400 font-mono text-sm">
                        ₱{Number(product.price_with_vat || product.priceWithVat || product.price || 0).toFixed(2)}
                      </span>
                    </div>

                    <div className="text-right min-w-0 flex-1">
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 block font-medium mb-0.5">
                        {displaySuppliers.length > 1 ? `Suppliers (${displaySuppliers.length})` : 'Supplier'}
                      </span>
                      <SupplierDisplayBadgeGroup suppliers={displaySuppliers} alignRight />
                    </div>
                  </div>

                  {/* AE Info row */}
                  <div className="mt-2 pt-1.5 border-t border-slate-100/80 dark:border-slate-700/40 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400 dark:text-slate-500">Customer AE:</span>
                    <span className="font-bold text-slate-700 dark:text-slate-200 truncate max-w-[180px]">
                      {product.ae_name ? `${product.ae_name}` : <span className="text-amber-600 dark:text-amber-400">Unassigned</span>}
                    </span>
                  </div>
                </div>

                {/* Actions: Edit & Delete */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60 flex flex-wrap items-center justify-end gap-1.5">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onEditProduct(product)}
                      className="px-3 py-1.5 bg-slate-50 dark:bg-slate-700/60 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors"
                      title="Edit product details & photo"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Edit</span>
                    </button>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => onDeleteProduct(product)}
                      className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors"
                      title="Delete product permanently"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>

              </div>
            );
          })}
        </div>

        {/* Floating Bulk Action Bar for Grid Cards */}
        {selectedProductIds.size > 0 && (
          <div className="p-3 sm:px-4 bg-slate-900/95 dark:bg-slate-950/95 text-white rounded-2xl border border-slate-700 flex flex-wrap items-center justify-between gap-3 animate-in fade-in">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center text-xs font-black">
                {selectedProductIds.size}
              </span>
              <span className="text-xs font-bold text-slate-200">
                {selectedProductIds.size} product{selectedProductIds.size > 1 ? 's' : ''} selected
              </span>
              {selectedProductIds.size < processedProducts.length && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="text-xs text-indigo-300 hover:text-white underline font-semibold ml-1 cursor-pointer"
                >
                  Select all {processedProducts.length} filtered
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={clearSelection}
                className="px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              >
                Deselect
              </button>
              {canDelete && (
                <button
                  type="button"
                  onClick={() => onBulkDeleteProduct && onBulkDeleteProduct(selectedProductsList)}
                  className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Selected ({selectedProductIds.size})</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Grid View Pagination */}
        <TablePagination
          currentPage={currentPage}
          totalItems={processedProducts.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[10, 25, 50, 100]}
          itemLabel="verified products"
        />
      </div>
      )}
      </>
      )}

      {/* Barcode SKU & Info Versions Quick Switcher Modal (Case A) */}
      {activeVersionModalProduct && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in"
          onClick={() => setVersionModalProduct(null)}
        >
          <div
            data-testid="barcode-versions-modal"
            className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full flex flex-col max-h-[88dvh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 rounded-xl shrink-0">
                  <History className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                    SKU &amp; Info Versions
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    Barcode: {activeVersionModalProduct.barcode}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVersionModalProduct(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Future barcode scans automatically prefill and save using the currently selected <strong className="text-slate-800 dark:text-slate-200">Default</strong> version below.
              </p>

              {versionSwitchError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                  {versionSwitchError}
                </div>
              )}

              {normalizeProductVersions(activeVersionModalProduct).map((ver, vIdx) => (
                <div
                  key={ver.version_id}
                  data-testid={ver.is_default ? 'version-card-default' : 'version-card-history'}
                  className={`p-3 rounded-2xl border transition-all space-y-1.5 ${
                    ver.is_default
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-black text-xs text-slate-900 dark:text-white">
                          {ver.code || 'No SKU'}
                        </span>
                        {ver.is_default ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-900/70 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700">
                            <Star className="w-2.5 h-2.5 fill-current" />
                            Default (Scanner)
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                            Version {vIdx + 1}
                          </span>
                        )}
                        {ver.label && (
                          <span className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                            • {ver.label}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                        {ver.name}
                      </div>
                    </div>

                    {canEdit && onSetDefaultVersion && !ver.is_default && (
                      <button
                        type="button"
                        data-testid="version-set-default-btn"
                        disabled={switchingVersionId === ver.version_id}
                        onClick={() => handleQuickSwitchDefaultVersion(activeVersionModalProduct, ver.version_id)}
                        className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-[11px] font-extrabold shrink-0 transition-colors cursor-pointer"
                      >
                        {switchingVersionId === ver.version_id ? 'Switching...' : 'Set as Default'}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      ₱{Number(ver.price_with_vat || ver.price || 0).toFixed(2)} w/ VAT
                    </span>
                    <span>Supplier: <strong className="text-slate-800 dark:text-slate-200">{ver.supplier_name || '—'}</strong></span>
                    <span>Unit: <strong className="text-slate-800 dark:text-slate-200">{ver.unit_name || 'pc'}</strong></span>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3.5 sm:px-5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = activeVersionModalProduct;
                    setVersionModalProduct(null);
                    if (onEditProduct) onEditProduct(target);
                  }}
                  className="px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Edit / Add Version</span>
                </button>
              ) : <div />}
              <button
                type="button"
                onClick={() => setVersionModalProduct(null)}
                className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox Modal */}
      <ImageLightboxModal
        isOpen={Boolean(selectedLightbox)}
        imageUrl={selectedLightbox?.url}
        images={selectedLightbox?.images || (selectedLightbox?.url ? [selectedLightbox.url] : [])}
        initialIndex={0}
        title={selectedLightbox?.title}
        subtitle={selectedLightbox?.subtitle}
        onClose={() => setSelectedLightbox(null)}
      />
    </div>
  );
}
