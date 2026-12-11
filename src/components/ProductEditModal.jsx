import React, { useState, useEffect, useMemo } from 'react';
import VatPriceInput from './VatPriceInput';
import { 
  X, 
  Save, 
  Trash2, 
  Upload, 
  Camera,
  AlertCircle, 
  RefreshCw, 
  CheckCircle, 
  Package, 
  Image as ImageIcon, 
  ZoomIn, 
  Search, 
  UserCheck, 
  Building2,
  ChevronDown,
  Lock,
  Star,
  Layers
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { authService } from '../services/authService';
import { notificationService } from '../services/notificationService';
import ImageLightboxModal from './ImageLightboxModal';
import SupplierInput from './SupplierInput';
import ProductAutoSuggest from './ProductAutoSuggest';
import EmailRecipientsEditor from './EmailRecipientsEditor';
import CameraCaptureModal from './CameraCaptureModal';
import { stampWatermarkOnImage } from '../utils/cameraWatermark';

export default function ProductEditModal({ isOpen, onClose, product, savedProducts = [], onSaved, onDeleted, currentUser }) {
  const isEditing = Boolean(product && product.id && (typeof product.id === 'number' || (/^\d+$/.test(String(product.id).trim()) && !String(product.id).startsWith('prod_'))));
  // Lock barcode ONLY when assigning SKU to a newly scanned uncatalogued RMA (not when editing catalog or adding a new product)
  const isLockedScannedBarcode = Boolean(!isEditing && product && product.barcode);

  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [code, setCode] = useState('');
  const [isDefaultForBarcode, setIsDefaultForBarcode] = useState(true);
  const [isDefaultForSku, setIsDefaultForSku] = useState(true);
  const [supplierName, setSupplierName] = useState('');
  const [price, setPrice] = useState('');
  const [priceWithVat, setPriceWithVat] = useState('');
  const [unitName, setUnitName] = useState('pc');
  const [piecesPerCase, setPiecesPerCase] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [lightboxPhoto, setLightboxPhoto] = useState(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  // Customer AE (Account Executive) State
  const [selectedAe, setSelectedAe] = useState(null); // { name, email, department }
  const [aeSearch, setAeSearch] = useState('');
  const [isAeDropdownOpen, setIsAeDropdownOpen] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);

  // Company Division: 'Pingcon / Bonita' vs 'A2Z2GO / Keysys'
  const [company, setCompany] = useState('Pingcon / Bonita');

  const [isLoading, setIsLoading] = useState(false);
  const [errorNotice, setErrorNotice] = useState(null);
  const [skuError, setSkuError] = useState(null);
  const [nameError, setNameError] = useState(null);
  const [notifyOnSave, setNotifyOnSave] = useState(false);
  const isProductTestActive = typeof window !== 'undefined' && localStorage.getItem('rma_portal_test_mode') === 'true' && currentUser?.role === 'super_admin';
  const [productRecipients, setProductRecipients] = useState(() => {
    const prof = notificationService.getEmailProfile('product_update', isProductTestActive);
    return { toList: prof.toList || [], ccList: prof.ccList || [] };
  });

  useEffect(() => {
    if (isOpen) {
      const prof = notificationService.getEmailProfile('product_update', isProductTestActive);
      setProductRecipients({ toList: prof.toList || [], ccList: prof.ccList || [] });
    }
  }, [isOpen, isProductTestActive]);


  // Fetch employees from authService directory on open
  useEffect(() => {
    if (isOpen) {
      setLoadingEmployees(true);
      authService.getEmployees()
        .then(list => {
          setEmployees(list || []);
        })
        .catch(err => {
          console.warn('Failed to load employees for AE selection:', err);
        })
        .finally(() => {
          setLoadingEmployees(false);
        });
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      if (product) {
        const barcodeStr = product.barcode ? String(product.barcode).trim() : '';
        const rawName = String(product.name || '').trim();
        setName(rawName);
        setBarcode(barcodeStr);

        // SKU and Barcode are strictly different.
        // When assigning SKU or if code is equal to barcode or placeholder, default to BLANK.
        const rawCode = String(product.code || product.sku || '').trim();
        const isSameAsBarcode = Boolean(barcodeStr && rawCode === barcodeStr);
        const isPlaceholder = rawCode.toLowerCase().includes('awaiting') || rawCode.toLowerCase().includes('unidentified');
        const initialCode = (!isSameAsBarcode && !isPlaceholder) ? rawCode : '';
        setCode(initialCode);

        const rawInitSup = String(product.supplier_name || product.supplierName || product.supplier || '').trim();
        const isPlaceholderSup = /^(pending assignment|unassigned|warehouse|n\/a)$/i.test(rawInitSup);
        setSupplierName(isPlaceholderSup ? '' : rawInitSup);
        setPrice(product.price !== undefined ? String(product.price) : '0');
        setPriceWithVat(product.price_with_vat !== undefined ? String(product.price_with_vat) : String(product.priceWithVat || '0'));
        setUnitName(product.unit_name || product.unitName || 'pc');
        setPiecesPerCase(
          product.pieces_per_case !== undefined && product.pieces_per_case !== null
            ? String(product.pieces_per_case)
            : (product.piecesPerCase !== undefined && product.piecesPerCase !== null ? String(product.piecesPerCase) : '')
        );

        // Only preload image if it is an existing verified catalog product with an official image.
        // For unassigned barcodes or new SKU assignments, strictly start with empty state placeholder.
        const isVerifiedCatalogItem = Boolean(product.id && product.is_verified !== false);
        const catalogImage = isVerifiedCatalogItem ? (product.image_url || product.imageUrl || '') : '';
        setImageUrl(catalogImage);
        setPhotoPreview(catalogImage || null);

        // Prepopulate AE if saved
        if (product.ae_name || product.ae_email) {
          setSelectedAe({
            name: product.ae_name || '',
            email: product.ae_email || '',
            department: product.ae_department || 'Account Executive'
          });
        } else {
          setSelectedAe(null);
        }

        // Default unified company
        setCompany('Wholesale Distribution');
        setIsDefaultForBarcode(
          typeof product.is_default_for_barcode === 'boolean' ? product.is_default_for_barcode : true
        );
        setIsDefaultForSku(
          typeof product.is_default_for_sku === 'boolean' ? product.is_default_for_sku : true
        );
      } else {
        // Reset for new product
        setName('');
        setBarcode('');
        setCode('');
        setSupplierName('');
        setPrice('');
        setPriceWithVat('');
        setUnitName('pc');
        setPiecesPerCase('');
        setImageUrl('');
        setPhotoPreview(null);
        setSelectedAe(null);
        setCompany('Wholesale Distribution');
        setIsDefaultForBarcode(true);
        setIsDefaultForSku(true);
      }
      setPhotoFile(null);
      setAeSearch('');
      setIsAeDropdownOpen(false);
      setErrorNotice(null);
      setSkuError(null);
      setNameError(null);
      setNotifyOnSave(false);
      const prof = notificationService.getEmailProfile('product_update', isProductTestActive);
      setProductRecipients({ toList: prof.toList || [], ccList: prof.ccList || [] });
    }
  }, [isOpen, product, isProductTestActive]);

  const handleNameChange = (val) => {
    setName(val);
    setNameError(null);
  };

  const handleCodeChange = (val) => {
    setCode(val);
    setSkuError(null);
  };

  const handleAutoPopulate = (item) => {
    if (!item) return;
    if (item.name) setName(item.name);
    const candidateCode = String(item.code || item.sku || '').trim();
    const currentBarcode = String(barcode || item.barcode || '').trim();
    if (candidateCode && candidateCode !== currentBarcode && !candidateCode.toLowerCase().includes('awaiting') && !candidateCode.toLowerCase().includes('unidentified')) {
      setCode(candidateCode);
    } else {
      setCode('');
    }
    if (item.barcode && !barcode) setBarcode(item.barcode);

    // Auto populate existing data; if none leave blank, no fake data
    setSupplierName(item.supplierName || item.supplier_name || '');

    if (item.price !== undefined && item.price !== null && Number(item.price) > 0) {
      const p = Number(item.price);
      setPrice(p.toFixed(2));
      setPriceWithVat(item.priceWithVat && Number(item.priceWithVat) > 0 ? String(Number(item.priceWithVat).toFixed(2)) : (p * 1.12).toFixed(2));
    } else {
      setPrice('');
      setPriceWithVat('');
    }

    if (item.unitName || item.unit_name) {
      setUnitName(item.unitName || item.unit_name);
    } else {
      setUnitName('pc');
    }

    if (item.pieces_per_case || item.piecesPerCase) {
      setPiecesPerCase(String(item.pieces_per_case || item.piecesPerCase));
    } else {
      setPiecesPerCase('');
    }

    // Do NOT auto generate fake image. Only set if real image exists from catalog
    if (item.imageUrl) {
      setImageUrl(item.imageUrl);
      setPhotoPreview(item.imageUrl);
    } else if (!photoFile) {
      setImageUrl('');
      setPhotoPreview(null);
    }

    setNameError(null);
    setSkuError(null);
  };

  const handlePriceChange = (val) => {
    if (val === '' || /^\d*\.?\d{0,2}$/.test(val)) {
      setPrice(val);
      const num = parseFloat(val);
      if (!isNaN(num)) {
        setPriceWithVat((num * 1.12).toFixed(2));
      }
    }
  };

  const handlePriceBlur = () => {
    if (price !== '') {
      const p = Number((parseFloat(price) || 0).toFixed(2));
      setPrice(p.toFixed(2));
      setPriceWithVat((p * 1.12).toFixed(2));
    }
  };

  const handlePriceWithVatChange = (val) => {
    if (val === '' || /^\d*\.?\d{0,2}$/.test(val)) {
      setPriceWithVat(val);
    }
  };

  const handlePriceWithVatBlur = () => {
    if (priceWithVat !== '') {
      const p = Number((parseFloat(priceWithVat) || 0).toFixed(2));
      setPriceWithVat(p.toFixed(2));
    }
  };

  const applyWatermarkedProductFile = async (rawFile) => {
    if (!rawFile) return;
    const stamped = await stampWatermarkOnImage(rawFile, {
      tagText: currentUser?.name || 'Admin Catalog'
    });
    setPhotoFile(stamped);
    setPhotoPreview(URL.createObjectURL(stamped));
  };

  const handlePhotoSelect = async (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (file) {
      await applyWatermarkedProductFile(file);
    }
  };

  // Live sibling awareness for Many-to-Many SKU <-> Barcode mappings
  const siblingMappings = useMemo(() => {
    const cleanB = String(barcode || '').trim();
    const cleanC = String(code || '').trim().toLowerCase();
    const currentId = isEditing ? Number(product?.id) : null;
    const sameBarcode = cleanB
      ? savedProducts.filter(p => String(p.barcode || '').trim() === cleanB && (!currentId || Number(p.id) !== currentId))
      : [];
    const sameSku = cleanC
      ? savedProducts.filter(p => String(p.code || p.sku || '').trim().toLowerCase() === cleanC && (!currentId || Number(p.id) !== currentId))
      : [];
    return { sameBarcode, sameSku };
  }, [savedProducts, barcode, code, isEditing, product]);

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
    if (!barcode.trim() || !name.trim()) {
      setErrorNotice('Barcode and Product Name are required.');
      return;
    }

    setIsLoading(true);
    setErrorNotice(null);

    try {
      let finalImageUrl = imageUrl;
      if (photoFile) {
        finalImageUrl = await catalogService.uploadPhoto(photoFile, null, 'product', {
          sku: code.trim() || barcode.trim(),
          name: name.trim()
        });
      }

      const cleanPiecesPerCase = parseInt(piecesPerCase, 10) || null;

      const payload = {
        barcode: barcode.trim(),
        code: code.trim() || null,
        name: name.trim(),
        supplierName: supplierName.trim() || 'Savemore',
        price: Number((parseFloat(price) || 0).toFixed(2)),
        priceWithVat: Number((parseFloat(priceWithVat) || parseFloat(price) || 0).toFixed(2)),
        unitName: unitName.trim() || 'pc',
        pieces_per_case: cleanPiecesPerCase,
        piecesPerCase: cleanPiecesPerCase,
        imageUrl: finalImageUrl || null,
        aeName: selectedAe?.name || null,
        aeEmail: selectedAe?.email || null,
        ae_name: selectedAe?.name || null,
        ae_email: selectedAe?.email || null,
        company: company,
        isDefaultForBarcode: Boolean(isDefaultForBarcode),
        isDefaultForSku: Boolean(code.trim() && isDefaultForSku)
      };

      let savedProductData;
      if (isEditing) {
        const res = await catalogService.updateProduct(product.id, payload);
        savedProductData = res?.product || { id: product.id, ...payload };
      } else {
        const res = await catalogService.createProduct(payload);
        savedProductData = res?.product || payload;
      }

      if (notifyOnSave) {
        const isTestActive = typeof window !== 'undefined' && localStorage.getItem('rma_portal_test_mode') === 'true' && currentUser?.role === 'super_admin';
        notificationService.sendProductUpdateNotification(
          {
            product: savedProductData,
            isNew: !isEditing,
            editorName: currentUser?.name || currentUser?.email || 'Admin',
            customRecipients: productRecipients
          },
          isTestActive
        ).catch((mailErr) => {
          console.warn('Non-blocking error sending product update email:', mailErr);
        });
      }

      if (onSaved) onSaved({
        ...savedProductData,
        child_id: product?.child_id
      });
      onClose();
    } catch (err) {
      setErrorNotice(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-lg w-full flex flex-col max-h-[92dvh] sm:max-h-[92vh] overflow-hidden my-0 sm:my-auto">
        {/* Mobile Drag Indicator */}
        <div className="bottom-sheet-handle sm:hidden" />
        
        {/* Header */}
        <div className="p-4 sm:p-6 pb-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 rounded-2xl shadow-inner">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
                {isEditing ? 'Edit Product Details' : 'Add New Product to Catalog'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEditing 
                  ? 'Update product specs, price, Customer AE, and reference photo' 
                  : 'Register custom item into Supabase products database'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          
          {errorNotice && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300 rounded-2xl text-xs font-semibold flex items-center gap-2 animate-in fade-in">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{errorNotice}</span>
            </div>
          )}

          <form id="product-edit-form" onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            
            {/* Reference Image Preview & Upload */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Product Reference Photo
              </label>
              
              <div className="flex items-center gap-3">
                {photoPreview ? (
                  <div className="w-20 h-20 rounded-2xl overflow-hidden border-2 border-blue-400 bg-white dark:bg-slate-800 shadow-sm shrink-0 relative group">
                    <img src={photoPreview} alt="Preview" className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/45 text-white flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => setLightboxPhoto({
                          url: photoPreview,
                          title: name || 'Product Reference Photo',
                          subtitle: barcode ? `Barcode: ${barcode}` : ''
                        })}
                        className="p-1.5 rounded-lg bg-black/60 hover:bg-black/90 text-white cursor-zoom-in"
                        title="Click to zoom image"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { setPhotoPreview(null); setPhotoFile(null); setImageUrl(''); }}
                        className="p-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white"
                        title="Remove photo"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex flex-col items-center justify-center shrink-0 border-2 border-dashed border-slate-300 dark:border-slate-700">
                    <ImageIcon className="w-6 h-6 mb-0.5 opacity-60" />
                    <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">No Image</span>
                  </div>
                )}

                <div className="flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsCameraOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white font-bold rounded-xl text-xs cursor-pointer shadow-xs transition-all"
                    >
                      <Camera className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Take Photo</span>
                    </button>

                    <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs cursor-pointer shadow-xs transition-all">
                      <Upload className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Upload from Gallery</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoSelect}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500">
                    Optional: Upload or take a picture of the product. Displayed when reporters scan this barcode.
                  </p>
                </div>
              </div>
            </div>

            {/* Product Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Product Name *
              </label>
              <ProductAutoSuggest
                mode="name"
                required
                value={name}
                onChange={handleNameChange}
                onSelectProduct={handleAutoPopulate}
                placeholder="e.g. Oishi Popcorn Chocolate 60g"
                error={nameError}
                className={`w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border ${
                  nameError ? 'border-rose-500 focus:border-rose-600' : 'border-slate-300 dark:border-slate-700 focus:border-blue-600'
                } rounded-xl text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:bg-white dark:focus:bg-slate-800`}
              />
            </div>

            {/* Barcode & SKU Code */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Barcode / QR Code *
                  </label>
                  {isLockedScannedBarcode && (
                    <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 flex items-center gap-1">
                      <Lock className="w-3 h-3 text-slate-400" />
                      Locked Scanned Barcode
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  required
                  readOnly={isLockedScannedBarcode}
                  disabled={isLockedScannedBarcode}
                  value={barcode}
                  onChange={(e) => !isLockedScannedBarcode && setBarcode(e.target.value)}
                  placeholder="e.g. 4800016551857"
                  className={`w-full px-3 py-2 rounded-xl text-xs font-mono font-bold border ${
                    isLockedScannedBarcode
                      ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 cursor-not-allowed select-all'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800'
                  }`}
                  title={isLockedScannedBarcode ? "Scanned barcode is locked during SKU assignment to prevent data corruption." : "Enter product barcode (multiple SKUs can share a barcode)"}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  SKU / Item Code
                </label>
                <ProductAutoSuggest
                  mode="code"
                  value={code}
                  onChange={handleCodeChange}
                  onSelectProduct={handleAutoPopulate}
                  placeholder="e.g. SS1742P"
                  error={skuError}
                  className={`w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border ${
                    skuError ? 'border-rose-500 focus:border-rose-600' : 'border-slate-300 dark:border-slate-700 focus:border-blue-600'
                  } rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:bg-white dark:focus:bg-slate-800`}
                />
              </div>
            </div>

            {/* BARCODE & SKU DEFAULT MATCHING (MANY-TO-MANY MAPPING CONTROL) */}
            <div className="p-3.5 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/70 rounded-2xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-black text-indigo-950 dark:text-indigo-200">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400 shrink-0" />
                  <span>Scanner Default Match</span>
                </div>
                {(siblingMappings.sameBarcode.length > 0 || siblingMappings.sameSku.length > 0) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 dark:bg-indigo-900/70 text-indigo-800 dark:text-indigo-200">
                    <Layers className="w-3 h-3" />
                    Shared Mapping
                  </span>
                )}
              </div>

              {(siblingMappings.sameBarcode.length > 0 || siblingMappings.sameSku.length > 0) && (
                <div className="text-[11px] text-indigo-900 dark:text-indigo-200 bg-white/80 dark:bg-slate-900/60 border border-indigo-200/80 dark:border-indigo-800 rounded-xl px-2.5 py-2 space-y-0.5">
                  {siblingMappings.sameBarcode.length > 0 && (
                    <div>
                      <strong>{siblingMappings.sameBarcode.length}</strong> other catalog {siblingMappings.sameBarcode.length === 1 ? 'record shares' : 'records share'} this barcode ({siblingMappings.sameBarcode.slice(0, 3).map(s => s.code || s.name).join(', ')}{siblingMappings.sameBarcode.length > 3 ? '…' : ''}). Saving a new SKU preserves existing records.
                    </div>
                  )}
                  {siblingMappings.sameSku.length > 0 && (
                    <div>
                      <strong>{siblingMappings.sameSku.length}</strong> other {siblingMappings.sameSku.length === 1 ? 'barcode shares' : 'barcodes share'} this SKU ({siblingMappings.sameSku.slice(0, 3).map(s => s.barcode).join(', ')}{siblingMappings.sameSku.length > 3 ? '…' : ''}).
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="flex items-start gap-2 cursor-pointer text-[11px] font-bold text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={isDefaultForBarcode}
                    onChange={(e) => setIsDefaultForBarcode(e.target.checked)}
                    data-testid="product-edit-default-barcode-checkbox"
                    className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span>
                    Set as Default Match when this Barcode is scanned
                    <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Automatically selects this SKU on every barcode scan.
                    </span>
                  </span>
                </label>

                {code.trim() && (
                  <label className="flex items-start gap-2 cursor-pointer text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={isDefaultForSku}
                      onChange={(e) => setIsDefaultForSku(e.target.checked)}
                      data-testid="product-edit-default-sku-checkbox"
                      className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span>
                      Set as Default Match when this SKU is looked up
                      <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Automatically resolves to this barcode when searching by SKU.
                      </span>
                    </span>
                  </label>
                )}
              </div>
            </div>

            {/* CUSTOMER ACCOUNT EXECUTIVE (AE) SELECTOR - OPTIONAL */}
            <div className="p-3.5 bg-blue-50/60 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 rounded-2xl space-y-2 relative">
              <div className="flex items-center justify-between">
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
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAe(null);
                        setIsAeDropdownOpen(true);
                      }}
                      className="px-2.5 py-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg text-[11px] font-bold transition-colors"
                    >
                      Change AE
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAe(null);
                        setIsAeDropdownOpen(false);
                      }}
                      className="px-2 py-1 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50 rounded-lg text-[11px] font-bold transition-colors"
                    >
                      Clear
                    </button>
                  </div>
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
                      placeholder={loadingEmployees ? 'Loading company staff directory...' : 'Search AE employee by name, company email, or department...'}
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

                  {/* Dropdown list of matching employees */}
                  {isAeDropdownOpen && (
                    <div className="absolute z-20 left-0 right-0 mt-1 max-h-52 overflow-y-auto bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl divide-y divide-slate-100 dark:divide-slate-700">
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


            {/* Price & Price with VAT */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
              <div className="sm:col-span-2">
                <VatPriceInput
                  price={price}
                  priceWithVat={priceWithVat}
                  onChange={({ price: nextNonVat, priceWithVat: nextWithVat }) => {
                    setPrice(nextNonVat);
                    setPriceWithVat(nextWithVat);
                  }}
                  defaultMode="non_vat"
                  label="Unit Price (PHP)"
                  compact
                  testIdPrefix="product-edit-vat-price"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Unit
                </label>
                <select
                  value={unitName || 'pc'}
                  onChange={(e) => setUnitName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800 cursor-pointer"
                >
                  <option value="pc">pc (piece)</option>
                  <option value="case">case</option>
                </select>
              </div>
            </div>

            {/* Pieces Per Case (Pack Size) - Master Data */}
            <div className="p-3 bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-2xl space-y-1 animate-in fade-in">
              <label className="block text-xs font-bold text-amber-900 dark:text-amber-200">
                Pieces per Case (Pack Size)
              </label>
              <input
                type="number"
                min="1"
                value={piecesPerCase}
                onChange={(e) => setPiecesPerCase(e.target.value)}
                placeholder="e.g. 24"
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:border-amber-600 shadow-2xs"
              />
              <p className="text-[10px] text-amber-700 dark:text-amber-400">
                Specifies how many individual pieces are inside 1 case (e.g. 6 cases × 24 pcs/cs = 144 pcs total).
              </p>
            </div>

            {/* Supplier */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Supplier Name
              </label>
              <SupplierInput
                value={supplierName}
                onChange={(val) => setSupplierName(val)}
                placeholder="e.g. Savemore / Mondelez / Bonita"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800"
              />
            </div>

            {/* Catalog Update Email Recipients & Optional Notification Toggle */}
            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer text-[11px] font-bold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={notifyOnSave}
                  onChange={(e) => setNotifyOnSave(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>📧 Dispatch Product Catalog Update Email Notification on Save</span>
              </label>

              <EmailRecipientsEditor
                emailType="product_update"
                value={productRecipients}
                onChange={setProductRecipients}
                compact={true}
                defaultExpanded={false}
                isTestMode={typeof window !== 'undefined' && localStorage.getItem('rma_portal_test_mode') === 'true' && currentUser?.role === 'super_admin'}
                extraHint="Assigned Customer AE email is also CC’d when notified."
              />
            </div>

          </form>
        </div>

        {/* Pinned Footer with Actions */}
        <div className="p-4 sm:px-6 pb-safe bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="touch-target px-4 py-2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white text-xs font-bold"
            >
              Cancel
            </button>
            
            <button
              type="submit"
              form="product-edit-form"
              disabled={isLoading}
              className="touch-target px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-blue-600/20 transition-all cursor-pointer active:scale-95"
            >
              {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{isEditing ? 'Save Changes' : 'Save Product'}</span>
            </button>
          </div>
        </div>

      </div>

      {/* Fullscreen Image Lightbox Modal */}
      <ImageLightboxModal
        isOpen={Boolean(lightboxPhoto)}
        imageUrl={lightboxPhoto?.url}
        images={lightboxPhoto?.images || (lightboxPhoto?.url ? [lightboxPhoto.url] : [])}
        initialIndex={0}
        title={lightboxPhoto?.title}
        subtitle={lightboxPhoto?.subtitle}
        onClose={() => setLightboxPhoto(null)}
      />

      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title="Product Photo — Live Camera"
        tagName={currentUser?.name || 'Admin Catalog'}
        onCapture={async (files) => {
          if (files?.[0]) {
            await applyWatermarkedProductFile(files[0]);
            setIsCameraOpen(false);
          }
        }}
      />
    </div>
  );
}
