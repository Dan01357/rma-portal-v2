import React, { useState, useMemo, useEffect } from 'react';
import VatPriceInput from './VatPriceInput';
import { 
  X, 
  CheckCircle, 
  AlertTriangle, 
  Edit3, 
  Save, 
  RefreshCw, 
  Barcode, 
  Upload, 
  Camera,
  Image as ImageIcon,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  UserCheck,
  Building2,
  ChevronDown,
  Trash2,
  Layers
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { authService } from '../services/authService';
import { notificationService } from '../services/notificationService';
import { isMissingBarcodeReport, getRealPhotos } from '../utils/rmaHelpers';
import ImageLightboxModal from './ImageLightboxModal';
import TablePagination from './TablePagination';
import SupplierInput from './SupplierInput';
import ProductAutoSuggest from './ProductAutoSuggest';
import CameraCaptureModal from './CameraCaptureModal';
import ConfirmActionModal from './ConfirmActionModal';
import { emitAppToast } from '../utils/appToast';
import { stampWatermarkOnImage } from '../utils/cameraWatermark';
import { supabase } from '../supabaseClient';

export default function PendingBarcodesModal({ isOpen, onClose, pendingList = [], onUpdated, currentUser, isEmbeddedPage = false }) {
  const [selectedBarcode, setSelectedBarcode] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState('id');
  const [sortDirection, setSortDirection] = useState('desc');
  const [lightboxPhoto, setLightboxPhoto] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const canVerify = ['super_admin', 'admin', 'inventory_staff'].includes(currentUser?.role);
  const canDeletePending = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';

  // AE & Company state
  const [employees, setEmployees] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [selectedAe, setSelectedAe] = useState(null);
  const [aeSearch, setAeSearch] = useState('');
  const [isAeDropdownOpen, setIsAeDropdownOpen] = useState(false);
  const [company, setCompany] = useState('Pingcon / Bonita');

  const [formData, setFormData] = useState({
    code: '',
    name: '',
    supplierName: '',
    price: '',
    priceWithVat: '',
    brandName: '',
    unitName: 'pc',
    imageUrl: ''
  });
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);
  const [skuError, setSkuError] = useState(null);
  const [nameError, setNameError] = useState(null);
  const [applyToAllMatching, setApplyToAllMatching] = useState(true);
  const [pendingBatchConfirm, setPendingBatchConfirm] = useState(false);

  // Map exact real barcodes -> all pending RMAs sharing that exact barcode (zero extra DB queries)
  const pendingByExactBarcode = useMemo(() => {
    const map = new Map();
    for (const item of pendingList || []) {
      if (!item || isMissingBarcodeReport(item)) continue;
      const bc = String(item.barcode || '').trim();
      if (!bc || /^(RMA-|MANIFEST|NO-?LABEL-)/i.test(bc)) continue;
      if (!map.has(bc)) map.set(bc, []);
      map.get(bc).push(item);
    }
    return map;
  }, [pendingList]);

  const matchingPendingRmas = useMemo(() => {
    if (!selectedBarcode) return [];
    if (isMissingBarcodeReport(selectedBarcode)) return [selectedBarcode];
    const bc = String(selectedBarcode.barcode || '').trim();
    const list = bc ? pendingByExactBarcode.get(bc) : null;
    return Array.isArray(list) && list.length > 0 ? list : [selectedBarcode];
  }, [selectedBarcode, pendingByExactBarcode]);

  useEffect(() => {
    if (isOpen) {
      setLoadingEmployees(true);
      authService.getEmployees()
        .then(list => setEmployees(list || []))
        .catch(err => console.warn('Failed to fetch employees in PendingBarcodesModal:', err))
        .finally(() => setLoadingEmployees(false));
    }
  }, [isOpen]);

  const handleSelect = (item) => {
    setSelectedBarcode(item);
    const itemBarcode = String(item.barcode || '').trim();
    const rawCode = String(item.code || item.sku || '').trim();
    const isCodeValid = rawCode && rawCode !== itemBarcode && !rawCode.toLowerCase().includes('awaiting') && !rawCode.toLowerCase().includes('unidentified');
    const photoList = getRealPhotos(item.photos);

    setFormData({
      code: isCodeValid ? rawCode : '',
      name: item.name && !item.name.includes('Unidentified') ? item.name : '',
      supplierName: item.supplier_name && item.supplier_name !== 'Pending Assignment' ? item.supplier_name : '',
      price: item.price ? String(item.price) : '',
      priceWithVat: item.price_with_vat ? String(item.price_with_vat) : '',
      brandName: item.brand_name || '',
      unitName: item.unit_name || 'pc',
      imageUrl: (photoList.length > 0 ? photoList[0] : '')
    });

    if (item.ae_name || item.ae_email) {
      setSelectedAe({
        name: item.ae_name || '',
        email: item.ae_email || '',
        department: item.ae_department || 'Account Executive'
      });
    } else {
      setSelectedAe(null);
    }

    const sup = String(item.supplier_name || '').toLowerCase();
    const nameStr = String(item.name || '').toLowerCase();
    if (sup.includes('a2z') || sup.includes('keysys') || nameStr.includes('a2z') || nameStr.includes('keysys')) {
      setCompany('A2Z2GO / Keysys');
    } else {
      setCompany('Pingcon / Bonita');
    }

    setAeSearch('');
    setIsAeDropdownOpen(false);
    setStatusMsg(null);
    setSkuError(null);
    setNameError(null);
    setApplyToAllMatching(true);
    setPendingBatchConfirm(false);
  };

  const handleAutoPopulate = (item) => {
    if (!item) return;
    setFormData(prev => ({
      ...prev,
      name: item.name || prev.name,
      code: item.code || item.sku || prev.code,
      supplierName: item.supplierName || item.supplier_name || '',
      price: (item.price !== undefined && item.price !== null && Number(item.price) > 0) ? String(Number(item.price).toFixed(2)) : '',
      priceWithVat: (item.priceWithVat !== undefined && item.priceWithVat !== null && Number(item.priceWithVat) > 0)
        ? String(Number(item.priceWithVat).toFixed(2))
        : (item.price && Number(item.price) > 0 ? String((Number(item.price) * 1.12).toFixed(2)) : ''),
      unitName: item.unitName || item.unit_name || 'pc',
      brandName: item.brandName || item.brand || '',
      imageUrl: item.imageUrl || ''
    }));
    setNameError(null);
    setSkuError(null);
  };

  const uploadWatermarkedProductFile = async (rawFile) => {
    if (!rawFile) return;

    // Instant local preview so operator never waits on stamping/uploading
    let localPreview = '';
    try {
      localPreview = URL.createObjectURL(rawFile);
      setFormData(prev => ({ ...prev, imageUrl: localPreview }));
    } catch {}

    setIsUploadingImage(true);
    try {
      const stamped = await stampWatermarkOnImage(rawFile, {
        tagText: currentUser?.name || 'Admin Catalog'
      });
      const url = await catalogService.uploadPhoto(stamped, null, 'product', {
        sku: formData.code?.trim() || formData.barcode?.trim(),
        name: formData.name?.trim()
      });
      if (url) {
        setFormData(prev => ({ ...prev, imageUrl: url }));
      }
    } catch (err) {
      console.warn('Image upload error:', err);
    } finally {
      if (localPreview) {
        try { URL.revokeObjectURL(localPreview); } catch {}
      }
      setIsUploadingImage(false);
    }
  };

  const handleImageFile = async (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;
    await uploadWatermarkedProductFile(file);
  };

  const [deletingId, setDeletingId] = useState(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState(null);

  const handleDeletePending = (item) => {
    setPendingDeleteItem(item);
  };

  const executeDeletePending = async () => {
    const item = pendingDeleteItem;
    if (!item) return;
    setDeletingId(item.id || item.barcode);
    try {
      await catalogService.deletePendingBarcode(item.barcode, item.id);
      setPendingDeleteItem(null);
      if (onUpdated) onUpdated();
    } catch (e) {
      console.warn('Failed to delete pending barcode:', e);
      emitAppToast(e?.message || 'Failed to delete pending barcode.', 'error');
      setPendingDeleteItem(null);
    } finally {
      setDeletingId(null);
    }
  };

  // Filter employees for AE Search
  const filteredEmployees = useMemo(() => {
    const q = aeSearch.toLowerCase().trim();
    if (!q) return employees.slice(0, 15);
    return employees.filter(emp => 
      (emp.name || '').toLowerCase().includes(q) ||
      (emp.email || emp.company_email || '').toLowerCase().includes(q) ||
      (emp.department || '').toLowerCase().includes(q)
    );
  }, [employees, aeSearch]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedBarcode) return;
    if (!formData.name.trim()) {
      setStatusMsg({ type: 'error', text: 'Please enter a product name.' });
      return;
    }

    const willBatchUpdate = matchingPendingRmas.length > 1 && applyToAllMatching;
    if (willBatchUpdate && !pendingBatchConfirm) {
      setPendingBatchConfirm(true);
      setStatusMsg(null);
      return;
    }

    // Deduplication removed: 1 SKU from company can have more than one barcode assignation
    setIsSaving(true);
    setStatusMsg(null);

    try {
      const targetIds = willBatchUpdate
        ? matchingPendingRmas.map((r) => r.report_id ?? r.id).filter((id) => id !== null && id !== undefined)
        : [selectedBarcode.report_id ?? selectedBarcode.id].filter((id) => id !== null && id !== undefined);

      const res = await catalogService.updateBarcodeDetails({
        barcode: selectedBarcode.barcode,
        code: formData.code,
        name: formData.name,
        supplierName: formData.supplierName,
        price: formData.price,
        priceWithVat: formData.priceWithVat || (Number(formData.price) * 1.12).toFixed(2),
        brandName: formData.brandName,
        unitName: formData.unitName,
        imageUrl: formData.imageUrl,
        aeName: selectedAe?.name || null,
        aeEmail: selectedAe?.email || null,
        ae_name: selectedAe?.name || null,
        ae_email: selectedAe?.email || null,
        company: company,
        targetReportIds: targetIds,
        applyToAllMatching: willBatchUpdate
      });

      const finalCount = Number(res?.updatedCount) || targetIds.length || 1;
      setPendingBatchConfirm(false);
      setStatusMsg({ 
        type: 'success', 
        text: finalCount > 1
          ? `Barcode ${selectedBarcode.barcode} verified! Updated all ${finalCount} pending RMAs with "${formData.name}"${formData.code?.trim() ? ` (SKU: ${formData.code.trim()})` : ''}.`
          : `Barcode ${selectedBarcode.barcode} is now verified! Future scans will automatically display "${formData.name}" and its reference photo.`
      });

      setTimeout(() => {
        setSelectedBarcode(null);
        if (onUpdated) onUpdated();
      }, 1500);
    } catch (err) {
      console.error('Update error:', err);
      setStatusMsg({ type: 'error', text: 'Failed to update: ' + err.message });
    } finally {
      setIsSaving(false);
    }
  };

  // Filter & sort pending barcodes
  const processedPendingList = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    let list = pendingList.filter(item => {
      const b = String(item.barcode || '');
      if (b.startsWith('RMA-')) {
        return false;
      }
      if (!q) return true;
      return (
        (item.barcode || '').toLowerCase().includes(q) ||
        String(item.id || '').includes(q) ||
        (item.name || '').toLowerCase().includes(q) ||
        (item.supplier_name || '').toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortField === 'id') {
        const idA = Number(a.id) || 0;
        const idB = Number(b.id) || 0;
        return sortDirection === 'asc' ? idA - idB : idB - idA;
      }
      return 0;
    });

    return list;
  }, [pendingList, searchQuery, sortField, sortDirection]);

  // Paginated slice
  const paginatedList = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return processedPendingList.slice(start, start + pageSize);
  }, [processedPendingList, currentPage, pageSize]);

  // Early return strictly placed AFTER hooks to prevent React error #310
  if (!isOpen && !isEmbeddedPage) return null;

  return (
    <div className={isEmbeddedPage
      ? 'w-full'
      : 'fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in'
    }>
      <div className={isEmbeddedPage
        ? 'bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-800 w-full p-4 sm:p-6 space-y-4'
        : 'bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-xl w-full p-4 sm:p-6 space-y-4 max-h-[92dvh] sm:max-h-[92vh] overflow-y-auto overscroll-contain pb-safe my-0 sm:my-auto'
      }>
        {/* Mobile Drag Indicator */}
        {!isEmbeddedPage && <div className="bottom-sheet-handle sm:hidden" />}
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 rounded-2xl shadow-inner">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                  Pending Unknown Barcodes
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0">
                  {processedPendingList.length} Pending
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Filter, sort, paginate & update product details with Customer AE assignment.
              </p>
            </div>
          </div>
          {!isEmbeddedPage && (
            <button
              onClick={onClose}
              aria-label="Close Pending Barcodes Modal"
              className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Status notice */}
        {statusMsg && (
          <div className={`p-3 rounded-2xl text-xs font-semibold flex items-center gap-2 ${
            statusMsg.type === 'success' 
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' 
              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
          }`}>
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* List of unverified barcodes OR edit form */}
        {!selectedBarcode ? (
          <div className="space-y-3">
            {pendingList.length === 0 ? (
              <div className="text-center py-8 space-y-2">
                <CheckCircle className="w-10 h-10 text-emerald-500 mx-auto" />
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">All Barcodes Verified</h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 max-w-sm mx-auto">
                  When a reporter scans an unrecorded barcode, it will appear here so you can add its name, supplier, Customer AE, and reference photo.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Search & Sort Controls */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setCurrentPage(1);
                      }}
                      placeholder="Filter pending by barcode, RMA#, or item..."
                      className="w-full pl-9 pr-8 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-blue-500 shadow-xs"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCurrentPage(1);
                        }}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (sortField === 'id') {
                        setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
                      } else {
                        setSortField('id');
                        setSortDirection('desc');
                      }
                      setCurrentPage(1);
                    }}
                    className="px-2.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors shrink-0 border border-slate-200/80 dark:border-slate-700"
                    title="Toggle sort order (Newest / Oldest)"
                  >
                    <span className="text-[11px]">{sortDirection === 'desc' ? 'Newest' : 'Oldest'}</span>
                    {sortField === 'id' && (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-600 dark:text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-600 dark:text-blue-400" />)}
                  </button>
                </div>

                {/* List Items (single modal scroll region — no nested scrollbar) */}
                <div className="space-y-2">
                  {paginatedList.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400 font-semibold">
                      No pending barcodes match "{searchQuery}"
                    </div>
                  ) : (
                    paginatedList.map((item, idx) => {
                      const photoList = getRealPhotos(item.photos);
                      const isUnlabeled = isMissingBarcodeReport(item);
                      const exactBc = String(item.barcode || '').trim();
                      const sharedCount = (!isUnlabeled && exactBc) ? (pendingByExactBarcode.get(exactBc)?.length || 1) : 1;

                      return (
                        <div 
                          key={item.id || item.barcode}
                          className="p-3 bg-slate-50 dark:bg-slate-800/70 hover:bg-blue-50/50 dark:hover:bg-slate-700/60 border border-slate-200 dark:border-slate-700 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {photoList.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setLightboxPhoto({
                                  images: photoList,
                                  initialIndex: 0,
                                  url: photoList[0],
                                  title: item.name || `Pending Item (${item.barcode})`,
                                  subtitle: `RMA #${item.rma_number || 'N/A'} • Barcode: ${item.barcode}`
                                })}
                                className="w-10 h-10 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 shrink-0 hover:scale-105 transition-transform cursor-zoom-in shadow-xs"
                                title="Click to view full photo proof"
                              >
                                <img
                                  src={photoList[0]}
                                  alt="Proof"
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
                              <Barcode className="w-6 h-6 text-slate-400 shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-black text-[10px] text-amber-900 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/80 px-1.5 py-0.5 rounded-md">
                                  #{(currentPage - 1) * pageSize + idx + 1}
                                </span>
                                <span className="font-mono font-bold text-slate-900 dark:text-white text-xs break-all">
                                  {item.barcode}
                                </span>
                                {item.rma_number && (
                                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                    {item.rma_number}
                                  </span>
                                )}
                                {sharedCount > 1 && (
                                  <span
                                    data-testid="pending-shared-barcode-badge"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-black bg-indigo-100 dark:bg-indigo-950/80 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800"
                                    title={`${sharedCount} pending RMAs share exact barcode ${item.barcode} — assign SKU once to update all`}
                                  >
                                    <Layers className="w-3 h-3 shrink-0" />
                                    <span>{sharedCount} RMAs share this barcode</span>
                                  </span>
                                )}
                                {isUnlabeled && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                                    🏷️ Missing Barcode / Unlabeled
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 break-words mt-0.5">
                                {item.name || 'Unidentified item scanned by staff'}
                              </div>
                            </div>
                          </div>

                          {canVerify ? (
                            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                              <button
                                type="button"
                                onClick={() => handleSelect(item)}
                                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Enter Details</span>
                            </button>
                            {canDeletePending && (
                            <button
                              type="button"
                              disabled={deletingId === (item.id || item.barcode)}
                              onClick={() => handleDeletePending(item)}
                              title="Dismiss / Remove this pending barcode"
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                              aria-label="Delete pending barcode"
                            >
                              {deletingId === (item.id || item.barcode) ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin text-rose-500" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                            )}
                          </div>
                        ) : (
                          <span className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-400 text-xs font-bold rounded-xl">
                            Read-Only
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
                </div>

                {/* Table Pagination */}
                <TablePagination
                  currentPage={currentPage}
                  totalItems={processedPendingList.length}
                  pageSize={pageSize}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={setPageSize}
                  pageSizeOptions={[5, 10, 25, 50]}
                  itemLabel="barcodes"
                />
              </div>
            )}
          </div>
        ) : (
          /* Edit Form */
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="p-3 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-2xl flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400 tracking-wider">
                  Target Barcode
                </span>
                <div className="font-mono font-black text-slate-900 dark:text-white text-base">
                  {selectedBarcode.barcode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedBarcode(null);
                  setPendingBatchConfirm(false);
                }}
                className="text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white underline cursor-pointer"
              >
                Back to List
              </button>
            </div>

            {matchingPendingRmas.length > 1 && (
              <div
                data-testid="pending-batch-sku-banner"
                className="p-3.5 bg-indigo-50/90 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-2xl space-y-2"
              >
                <div className="flex items-start gap-2">
                  <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs font-black text-indigo-950 dark:text-indigo-200">
                      Batch SKU Assignment: {matchingPendingRmas.length} pending RMAs share exact barcode <span className="font-mono">{selectedBarcode.barcode}</span>
                    </div>
                    <div className="text-[11px] text-indigo-800/90 dark:text-indigo-300 font-mono break-words">
                      {matchingPendingRmas
                        .slice(0, 5)
                        .map((r) => r.rma_number || `RMA #${r.id}`)
                        .join(', ')}
                      {matchingPendingRmas.length > 5 ? ` +${matchingPendingRmas.length - 5} more` : ''}
                    </div>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-indigo-950 dark:text-indigo-100 cursor-pointer select-none pt-1 border-t border-indigo-200/70 dark:border-indigo-800/70">
                  <input
                    type="checkbox"
                    data-testid="pending-batch-apply-checkbox"
                    checked={applyToAllMatching}
                    onChange={(e) => {
                      setApplyToAllMatching(e.target.checked);
                      setPendingBatchConfirm(false);
                    }}
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-indigo-300 dark:border-indigo-700 cursor-pointer"
                  />
                  <span>Update all {matchingPendingRmas.length} pending RMAs with this exact barcode together</span>
                </label>
              </div>
            )}

            <div className="space-y-3 font-semibold">
              <div>
                <label className="block text-slate-700 dark:text-slate-300 mb-1">Product Name *</label>
                <ProductAutoSuggest
                  mode="name"
                  required
                  placeholder="e.g. Laptop Lenovo ThinkPad / Oreo Biscuit"
                  value={formData.name}
                  onChange={(val) => {
                    setFormData(prev => ({ ...prev, name: val }));
                    setNameError(null);
                  }}
                  onSelectProduct={handleAutoPopulate}
                  error={nameError}
                  className={`w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border ${
                    nameError ? 'border-rose-500 focus:border-rose-600' : 'border-slate-300 dark:border-slate-700 focus:border-blue-600'
                  } rounded-xl text-slate-900 dark:text-white focus:outline-none focus:bg-white dark:focus:bg-slate-800 text-xs sm:text-sm`}
                />
              </div>

              {/* CUSTOMER AE SELECTOR */}
              <div className="p-3 bg-blue-50/60 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 rounded-2xl space-y-2 relative">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-2">
                  <label className="block text-xs font-black text-blue-950 dark:text-blue-300">
                    Customer Account Executive (AE) <span className="text-slate-500 dark:text-slate-400 font-semibold">(Optional)</span>
                  </label>
                  <span className="text-[10px] text-blue-700 dark:text-blue-400 font-semibold">
                    Receives CC on report emails
                  </span>
                </div>

                {selectedAe ? (
                  <div className="p-2.5 bg-white dark:bg-slate-800 border border-blue-300 dark:border-blue-700 rounded-xl flex items-center justify-between gap-2 shadow-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-black text-slate-900 dark:text-white text-xs truncate">
                          {selectedAe.name}
                        </div>
                        <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400 truncate">
                          {selectedAe.email}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAe(null);
                        setIsAeDropdownOpen(true);
                      }}
                      className="px-2.5 py-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg text-[11px] font-bold shrink-0 transition-colors"
                    >
                      Change AE
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={aeSearch}
                        onFocus={() => setIsAeDropdownOpen(true)}
                        onChange={(e) => {
                          setAeSearch(e.target.value);
                          setIsAeDropdownOpen(true);
                        }}
                        placeholder={loadingEmployees ? 'Loading staff directory...' : 'Search employee by name or company email...'}
                        className="w-full pl-9 pr-8 py-2 bg-white dark:bg-slate-800 border border-blue-300 dark:border-blue-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-blue-600 shadow-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setIsAeDropdownOpen(prev => !prev)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isAeDropdownOpen && (
                      <div className="absolute z-20 left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl divide-y divide-slate-100 dark:divide-slate-700">
                        {filteredEmployees.length === 0 ? (
                          <div className="p-3 text-center text-slate-400 text-xs">
                            No employees found matching "{aeSearch}".
                          </div>
                        ) : (
                          filteredEmployees.map((emp, idx) => {
                            const empEmail = emp.email || emp.company_email || '';
                            return (
                              <button
                                key={emp.id || empEmail || idx}
                                type="button"
                                onClick={() => {
                                  setSelectedAe({
                                    name: emp.name,
                                    email: empEmail,
                                    department: emp.department || 'Account Executive'
                                  });
                                  setIsAeDropdownOpen(false);
                                  setAeSearch('');
                                }}
                                className="w-full p-2.5 text-left hover:bg-blue-50 dark:hover:bg-slate-700/60 transition-colors flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 dark:text-white text-xs truncate">
                                    {emp.name}
                                  </div>
                                  <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                    {empEmail} {emp.department ? `• ${emp.department}` : ''}
                                  </div>
                                </div>
                                <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase shrink-0">
                                  Select
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>



              {/* Optional Product Reference Photo */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl space-y-2">
                <span className="block text-slate-700 dark:text-slate-300 font-bold">
                  Reference Product Photo (Optional)
                </span>

                <div className="flex items-center gap-3">
                  {formData.imageUrl ? (
                    <div className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 shrink-0 group">
                      <button
                        type="button"
                        onClick={() => setLightboxPhoto({
                          url: formData.imageUrl,
                          title: formData.name || `Barcode ${selectedBarcode.barcode}`,
                          subtitle: `Reference Photo for ${selectedBarcode.barcode}`
                        })}
                        className="w-full h-full block cursor-zoom-in"
                        title="Click to zoom reference photo"
                      >
                        <img src={formData.imageUrl} alt="Reference" className="w-full h-full object-cover" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, imageUrl: '' })}
                        className="absolute top-0.5 right-0.5 p-0.5 bg-black/70 text-white rounded-full hover:bg-rose-600 transition-colors"
                        title="Remove photo"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center text-slate-400 bg-white dark:bg-slate-800 shrink-0">
                      <ImageIcon className="w-5 h-5 mb-0.5 opacity-60" />
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">No Image</span>
                    </div>
                  )}

                  <div className="flex-1 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setIsCameraOpen(true)}
                      className="flex-1 min-w-[120px] py-2 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Take Photo</span>
                    </button>

                    <label className="flex-1 min-w-[130px] py-2 px-3 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-xl text-center cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 shadow-xs transition-colors">
                      {isUploadingImage ? <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" /> : <Upload className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />}
                      <span>{isUploadingImage ? 'Uploading in background...' : 'Upload from Gallery'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageFile}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">SKU / Item Code</label>
                  <ProductAutoSuggest
                    mode="code"
                    placeholder="e.g. P124124141"
                    value={formData.code}
                    onChange={(val) => {
                      setFormData(prev => ({ ...prev, code: val }));
                      setSkuError(null);
                    }}
                    onSelectProduct={handleAutoPopulate}
                    error={skuError}
                    className={`w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border ${
                      skuError ? 'border-rose-500 focus:border-rose-600' : 'border-slate-300 dark:border-slate-700 focus:border-blue-600'
                    } rounded-xl text-slate-900 dark:text-white font-mono focus:outline-none focus:bg-white dark:focus:bg-slate-800 text-xs sm:text-sm`}
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Supplier Name</label>
                  <SupplierInput
                    placeholder="e.g. Liwayway (Oishi), Mondelez, Nestle"
                    value={formData.supplierName}
                    onChange={(val) => setFormData({ ...formData, supplierName: val })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800 text-xs sm:text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div className="sm:col-span-2">
                  <VatPriceInput
                    price={formData.price}
                    priceWithVat={formData.priceWithVat}
                    onChange={({ price: nextNonVat, priceWithVat: nextWithVat }) => {
                      setFormData((prev) => ({
                        ...prev,
                        price: nextNonVat,
                        priceWithVat: nextWithVat
                      }));
                    }}
                    defaultMode="non_vat"
                    label="Unit Price (PHP)"
                    compact
                    testIdPrefix="pending-barcode-vat-price"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Unit</label>
                  <select
                    value={formData.unitName || 'pc'}
                    onChange={(e) => setFormData({ ...formData, unitName: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800 cursor-pointer"
                  >
                    <option value="pc">pc (piece)</option>
                  <option value="case">case</option>
                  </select>
                </div>
              </div>
            </div>

            {pendingBatchConfirm && matchingPendingRmas.length > 1 && applyToAllMatching && (
              <div
                data-testid="pending-batch-confirm-box"
                className="p-3.5 bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 dark:border-amber-700 rounded-2xl space-y-1.5"
              >
                <div className="text-xs font-black text-amber-950 dark:text-amber-200">
                  Confirm Batch Update ({matchingPendingRmas.length} RMAs)
                </div>
                <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-300 leading-relaxed">
                  {formData.code?.trim() ? (
                    <>
                      You are about to assign SKU <strong className="font-mono">{formData.code.trim()}</strong> ({formData.name.trim()}) to all <strong>{matchingPendingRmas.length} pending RMAs</strong> sharing exact barcode <strong className="font-mono">{selectedBarcode.barcode}</strong>.
                    </>
                  ) : (
                    <>
                      You are about to save product details for <strong>{formData.name.trim()}</strong> <em>(no SKU code entered)</em> to all <strong>{matchingPendingRmas.length} pending RMAs</strong> sharing exact barcode <strong className="font-mono">{selectedBarcode.barcode}</strong>.
                    </>
                  )}
                </p>
              </div>
            )}

            <div className="pt-3 flex justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  if (pendingBatchConfirm) {
                    setPendingBatchConfirm(false);
                  } else {
                    setSelectedBarcode(null);
                  }
                }}
                className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-bold cursor-pointer"
              >
                {pendingBatchConfirm ? 'Back' : 'Cancel'}
              </button>
              <button
                type="submit"
                data-testid="pending-barcode-submit-btn"
                disabled={isSaving}
                className={`px-5 py-2.5 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-md cursor-pointer ${
                  pendingBatchConfirm
                    ? 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-600/20'
                    : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                }`}
              >
                {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>
                  {matchingPendingRmas.length > 1 && applyToAllMatching
                    ? (pendingBatchConfirm
                        ? `Confirm & Update All ${matchingPendingRmas.length} RMAs`
                        : `Save & Update ${matchingPendingRmas.length} RMAs`)
                    : 'Save & Verify Barcode'}
                </span>
              </button>
            </div>
          </form>
        )}

      </div>

      {/* Fullscreen Image Lightbox Modal */}
      <ImageLightboxModal
        isOpen={Boolean(lightboxPhoto)}
        imageUrl={lightboxPhoto?.url}
        images={lightboxPhoto?.images || (lightboxPhoto?.url ? [lightboxPhoto.url] : [])}
        initialIndex={lightboxPhoto?.initialIndex || 0}
        title={lightboxPhoto?.title}
        subtitle={lightboxPhoto?.subtitle}
        onClose={() => setLightboxPhoto(null)}
      />

      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title="Pending SKU Photo — Live Camera"
        tagName={currentUser?.name || 'Admin Catalog'}
        onCapture={(files) => {
          if (files?.[0]) {
            uploadWatermarkedProductFile(files[0]);
          }
        }}
      />

      <ConfirmActionModal
        isOpen={Boolean(pendingDeleteItem)}
        onClose={() => { if (!deletingId) setPendingDeleteItem(null); }}
        onConfirm={executeDeletePending}
        title="Dismiss & Delete Pending Barcode?"
        subtitle="Removes this unregistered barcode from the Awaiting SKU queue."
        itemName={pendingDeleteItem?.barcode || 'Pending Barcode'}
        itemDetails={pendingDeleteItem?.product_name || pendingDeleteItem?.description || ''}
        consequenceText="This barcode will be removed from the pending review queue. Existing RMA reports referencing it are not deleted."
        tone="danger"
        icon="trash"
        confirmLabel="Delete Pending Barcode"
        loadingLabel="Deleting..."
        isLoading={Boolean(deletingId)}
      />
    </div>
  );
}
