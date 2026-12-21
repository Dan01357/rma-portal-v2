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
  Layers,
  History,
  Star,
  ArrowRightLeft
} from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { authService } from '../services/authService';
import { notificationService } from '../services/notificationService';
import { getItemKnownSuppliers } from '../utils/rmaHelpers';
import { normalizeProductVersions, hasTrackedMetadataChanged } from '../utils/productVersioning';
import ImageLightboxModal from './ImageLightboxModal';
import SupplierInput from './SupplierInput';
import ProductAutoSuggest from './ProductAutoSuggest';
import EmailRecipientsEditor from './EmailRecipientsEditor';
import CameraCaptureModal from './CameraCaptureModal';
import ConfirmActionModal from './ConfirmActionModal';
import { stampWatermarkOnImage } from '../utils/cameraWatermark';

export default function ProductEditModal({ isOpen, onClose, product, savedProducts = [], reports = [], onSaved, onDeleted, currentUser }) {
  const isEditing = Boolean(product && product.id && (typeof product.id === 'number' || (/^\d+$/.test(String(product.id).trim()) && !String(product.id).startsWith('prod_'))));
  // Lock barcode ONLY when assigning SKU to a newly scanned uncatalogued RMA (not when editing catalog or adding a new product)
  const isLockedScannedBarcode = Boolean(!isEditing && product && product.barcode);

  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [code, setCode] = useState('');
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

  // Case A: Same-row SKU & Info Versioning state
  const [versionMode, setVersionMode] = useState('new_version'); // 'new_version' | 'update_in_place'
  const [versionLabel, setVersionLabel] = useState('');
  const [localVersions, setLocalVersions] = useState([]);
  const [switchingVersionId, setSwitchingVersionId] = useState(null);
  const [deletingVersionId, setDeletingVersionId] = useState(null);

  // Case B: Cross-barcode Old <-> New transition linking state
  const [barcodeRole, setBarcodeRole] = useState('active'); // 'active' | 'new' | 'old'
  const [replacesBarcode, setReplacesBarcode] = useState('');
  const [replacedByBarcode, setReplacedByBarcode] = useState('');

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

        // Case A & Case B initial states from existing product
        setLocalVersions(normalizeProductVersions(product));
        setVersionMode('new_version');
        setVersionLabel('');
        setBarcodeRole(product.barcode_role || 'active');
        setReplacesBarcode(product.replaces_barcode || '');
        setReplacedByBarcode(product.replaced_by_barcode || '');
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
        setLocalVersions([]);
        setVersionMode('new_version');
        setVersionLabel('');
        setBarcodeRole('active');
        setReplacesBarcode('');
        setReplacedByBarcode('');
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

  const handleAutoPopulate = (item, { fromBarcode = false } = {}) => {
    if (!item) return;
    if (item.name) setName(item.name);
    const candidateCode = String(item.code || item.sku || '').trim();
    const nextBarcode = (fromBarcode && !isLockedScannedBarcode && item.barcode)
      ? String(item.barcode).trim()
      : String(barcode || item.barcode || '').trim();
    if (candidateCode && candidateCode !== nextBarcode && !candidateCode.toLowerCase().includes('awaiting') && !candidateCode.toLowerCase().includes('unidentified')) {
      setCode(candidateCode);
    } else {
      setCode('');
    }
    if (item.barcode && (!barcode || (fromBarcode && !isLockedScannedBarcode))) {
      setBarcode(String(item.barcode).trim());
    }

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

  const applyWatermarkedProductFile = (rawFile) => {
    if (!rawFile) return;
    // Instant optimistic local preview while watermarking finishes asynchronously
    setPhotoFile(rawFile);
    setPhotoPreview(URL.createObjectURL(rawFile));
    stampWatermarkOnImage(rawFile, {
      tagText: currentUser?.name || 'Admin Catalog'
    })
      .then((stamped) => {
        if (stamped && stamped !== rawFile) {
          setPhotoFile(stamped);
          setPhotoPreview(URL.createObjectURL(stamped));
        }
      })
      .catch(() => {});
  };

  const handlePhotoSelect = (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (file) {
      applyWatermarkedProductFile(file);
    }
  };

  // Live sibling awareness:
  // - 1 Barcode = 1 Row (saving an existing barcode updates that row rather than creating a duplicate)
  // - 1 SKU = Many Barcodes (saving a new barcode with an existing SKU creates a separate row)
  const siblingMappings = useMemo(() => {
    const cleanB = String(barcode || '').trim();
    const cleanC = String(code || '').trim().toLowerCase();
    const currentId = isEditing ? Number(product?.id) : null;
    const existingBarcodeMatch = cleanB
      ? savedProducts.find(p => String(p.barcode || '').trim() === cleanB && (!currentId || Number(p.id) !== currentId)) || null
      : null;
    const sameSku = cleanC
      ? savedProducts.filter(p =>
          String(p.code || p.sku || '').trim().toLowerCase() === cleanC &&
          (!currentId || Number(p.id) !== currentId) &&
          (!existingBarcodeMatch || Number(p.id) !== Number(existingBarcodeMatch.id))
        )
      : [];
    return { existingBarcodeMatch, sameSku };
  }, [savedProducts, barcode, code, isEditing, product]);

  // Display-only list of all known suppliers from existing catalog & RMA records for this item
  const knownSuppliersFromRecords = useMemo(() => {
    return getItemKnownSuppliers(
      { barcode, code, supplier_name: supplierName },
      savedProducts,
      reports
    );
  }, [barcode, code, supplierName, savedProducts, reports]);

  // Case A: Active existing row (when editing OR entering an existing barcode) & whether metadata changed
  const versionTargetRow = isEditing ? product : siblingMappings.existingBarcodeMatch;
  const displayedVersions = useMemo(() => {
    if (isEditing && localVersions.length > 0) return localVersions;
    if (versionTargetRow) return normalizeProductVersions(versionTargetRow);
    return [];
  }, [isEditing, localVersions, versionTargetRow]);

  const hasVersionedMetadataChange = useMemo(() => {
    if (!versionTargetRow) return false;
    const normalizedSupplier = supplierName.trim() || 'Pending Assignment';
    return hasTrackedMetadataChanged(versionTargetRow, {
      code: code.trim() || null,
      name: name.trim(),
      price: Number((parseFloat(price) || 0).toFixed(2)),
      price_with_vat: Number((parseFloat(priceWithVat) || parseFloat(price) || 0).toFixed(2)),
      supplier_name: normalizedSupplier,
      brand_name: versionTargetRow.brand_name ?? versionTargetRow.brandName ?? null,
      unit_name: unitName.trim() || 'pc',
      pieces_per_case: parseInt(piecesPerCase, 10) || null,
      image_url: imageUrl || null,
      ae_name: selectedAe?.name || null,
      ae_email: selectedAe?.email || null
    });
  }, [versionTargetRow, code, name, price, priceWithVat, supplierName, unitName, piecesPerCase, imageUrl, selectedAe]);

  // Case B: Auto-suggest "New Barcode replacing <Old Barcode>" when adding a new barcode with an existing SKU
  useEffect(() => {
    if (!isOpen || isEditing) return;
    if (siblingMappings.sameSku.length > 0 && barcodeRole === 'active' && !replacesBarcode) {
      setBarcodeRole('new');
      setReplacesBarcode(String(siblingMappings.sameSku[0]?.barcode || '').trim());
    }
  }, [isOpen, isEditing, siblingMappings.sameSku, barcodeRole, replacesBarcode]);

  const handleSwitchDefaultVersionInModal = async (ver) => {
    if (!isEditing || !product?.id || !ver?.version_id) return;
    setSwitchingVersionId(ver.version_id);
    setErrorNotice(null);
    try {
      const res = await catalogService.setDefaultProductVersion(product.id, ver.version_id);
      const updated = res?.product;
      if (updated) {
        setLocalVersions(normalizeProductVersions(updated));
        setName(updated.name || '');
        setCode(updated.code || '');
        setPrice(updated.price !== undefined ? String(updated.price) : '0');
        setPriceWithVat(updated.price_with_vat !== undefined ? String(updated.price_with_vat) : '0');
        const rawSwitchedSup = String(updated.supplier_name || '').trim();
        setSupplierName(/^(pending assignment|unassigned|warehouse|n\/a)$/i.test(rawSwitchedSup) ? '' : rawSwitchedSup);
        setUnitName(updated.unit_name || 'pc');
        setPiecesPerCase(updated.pieces_per_case ? String(updated.pieces_per_case) : '');
        if (onSaved) onSaved(updated);
      }
    } catch (err) {
      setErrorNotice(err?.message || 'Failed to switch default version.');
    } finally {
      setSwitchingVersionId(null);
    }
  };

  const [pendingDeleteVersion, setPendingDeleteVersion] = useState(null);

  const handleDeleteVersionInModal = (ver) => {
    if (!isEditing || !product?.id || !ver?.version_id || ver.is_default) return;
    setPendingDeleteVersion(ver);
  };

  const executeDeleteVersionInModal = async () => {
    const ver = pendingDeleteVersion;
    if (!isEditing || !product?.id || !ver?.version_id || ver.is_default) return;
    setDeletingVersionId(ver.version_id);
    setErrorNotice(null);
    try {
      const res = await catalogService.deleteProductVersion(product.id, ver.version_id);
      if (res?.product) {
        setLocalVersions(normalizeProductVersions(res.product));
        if (onSaved) onSaved(res.product);
      }
      setPendingDeleteVersion(null);
    } catch (err) {
      setErrorNotice(err?.message || 'Failed to remove historical version.');
      setPendingDeleteVersion(null);
    } finally {
      setDeletingVersionId(null);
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
        supplierName: supplierName.trim() || 'Pending Assignment',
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
        versionMode: (versionTargetRow && hasVersionedMetadataChange) ? versionMode : 'update_in_place',
        versionLabel: versionLabel.trim() || '',
        barcodeRole: barcodeRole || 'active',
        replacesBarcode: barcodeRole === 'new' ? (replacesBarcode.trim() || null) : null,
        replacedByBarcode: barcodeRole === 'old' ? (replacedByBarcode.trim() || null) : null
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
                {isLockedScannedBarcode ? (
                  <input
                    type="text"
                    required
                    readOnly
                    disabled
                    value={barcode}
                    placeholder="e.g. 4800016551857"
                    className="w-full px-3 py-2 rounded-xl text-xs font-mono font-bold border bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 cursor-not-allowed select-all"
                    title="Scanned barcode is locked during SKU assignment to prevent data corruption."
                  />
                ) : (
                  <ProductAutoSuggest
                    mode="barcode"
                    required
                    dataTestId="product-edit-barcode-input"
                    value={barcode}
                    onChange={(val) => setBarcode(val)}
                    onSelectProduct={(item) => handleAutoPopulate(item, { fromBarcode: true })}
                    placeholder="e.g. 4800016551857"
                    title="Enter or search product barcode to match catalog SKU"
                    className="w-full px-3 py-2 rounded-xl text-xs font-mono font-bold bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800"
                  />
                )}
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

            {/* BARCODE UNIQUENESS / SHARED SKU NOTICE */}
            {(siblingMappings.existingBarcodeMatch || siblingMappings.sameSku.length > 0) && (
              <div className="space-y-2">
                {siblingMappings.existingBarcodeMatch && (
                  <div className={`p-3 rounded-2xl border text-[11px] flex items-start gap-2 ${
                    isEditing
                      ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  }`}>
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      {isEditing ? (
                        <>
                          Barcode <strong className="font-mono">{barcode.trim()}</strong> is already assigned to <strong>{siblingMappings.existingBarcodeMatch.name || 'another product'}</strong>
                          {siblingMappings.existingBarcodeMatch.code ? ` (SKU: ${siblingMappings.existingBarcodeMatch.code})` : ''}. Each barcode must have only one catalog row.
                        </>
                      ) : (
                        <>
                          Barcode <strong className="font-mono">{barcode.trim()}</strong> already exists in catalog (<strong>{siblingMappings.existingBarcodeMatch.name || 'existing item'}</strong>
                          {siblingMappings.existingBarcodeMatch.code ? ` • SKU: ${siblingMappings.existingBarcodeMatch.code}` : ''}). Saving will <strong>update that existing row</strong> instead of creating a duplicate.
                        </>
                      )}
                    </div>
                  </div>
                )}

                {siblingMappings.sameSku.length > 0 && (
                  <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/70 rounded-2xl text-[11px] text-indigo-900 dark:text-indigo-200 space-y-2.5">
                    <div className="flex items-start gap-2">
                      <Layers className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600 dark:text-indigo-400" />
                      <div>
                        <strong>Shared SKU (Barcode Transition):</strong> {siblingMappings.sameSku.length} other {siblingMappings.sameSku.length === 1 ? 'barcode uses' : 'barcodes use'} this SKU (
                        <span className="font-mono">{siblingMappings.sameSku.slice(0, 3).map(s => s.barcode).join(', ')}{siblingMappings.sameSku.length > 3 ? '…' : ''}</span>
                        ). Saving with a new barcode creates a separate catalog row.
                      </div>
                    </div>

                    {/* Case B: Explicit Old Barcode <-> New Barcode Transition Linking */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-indigo-200/70 dark:border-indigo-800/70">
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-wider text-indigo-800 dark:text-indigo-300 mb-1">
                          Barcode Transition Status
                        </label>
                        <select
                          data-testid="product-barcode-role-select"
                          value={barcodeRole}
                          onChange={(e) => {
                            const nextRole = e.target.value;
                            setBarcodeRole(nextRole);
                            if (nextRole === 'new' && !replacesBarcode && siblingMappings.sameSku[0]?.barcode) {
                              setReplacesBarcode(String(siblingMappings.sameSku[0].barcode));
                            } else if (nextRole === 'old' && !replacedByBarcode && siblingMappings.sameSku[0]?.barcode) {
                              setReplacedByBarcode(String(siblingMappings.sameSku[0].barcode));
                            }
                          }}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded-xl text-[11px] font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-600 cursor-pointer"
                        >
                          <option value="new">New / Current Barcode</option>
                          <option value="old">Old / Superseded Barcode</option>
                          <option value="active">Standard Shared Barcode</option>
                        </select>
                      </div>

                      {barcodeRole === 'new' && (
                        <div>
                          <label className="block text-[10px] font-black uppercase tracking-wider text-indigo-800 dark:text-indigo-300 mb-1">
                            Replaces Old Barcode
                          </label>
                          <select
                            data-testid="product-replaces-barcode-select"
                            value={replacesBarcode}
                            onChange={(e) => setReplacesBarcode(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded-xl text-[11px] font-mono font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-600 cursor-pointer"
                          >
                            <option value="">— Auto-link by SKU —</option>
                            {siblingMappings.sameSku.map((sib) => (
                              <option key={sib.id || sib.barcode} value={sib.barcode}>
                                {sib.barcode} ({sib.name || 'Existing'})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {barcodeRole === 'old' && (
                        <div>
                          <label className="block text-[10px] font-black uppercase tracking-wider text-indigo-800 dark:text-indigo-300 mb-1">
                            Replaced By New Barcode
                          </label>
                          <select
                            data-testid="product-replaced-by-barcode-select"
                            value={replacedByBarcode}
                            onChange={(e) => setReplacedByBarcode(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded-xl text-[11px] font-mono font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-600 cursor-pointer"
                          >
                            <option value="">— Auto-link by SKU —</option>
                            {siblingMappings.sameSku.map((sib) => (
                              <option key={sib.id || sib.barcode} value={sib.barcode}>
                                {sib.barcode} ({sib.name || 'Newer'})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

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
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Supplier Name
              </label>
              <SupplierInput
                value={supplierName}
                onChange={(val) => setSupplierName(val)}
                placeholder="e.g. Savemore / Mondelez / Bonita"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800"
              />
              {knownSuppliersFromRecords.length > 1 && (
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <Building2 className="w-3 h-3 shrink-0" />
                    <span>All Suppliers Seen in Existing Records ({knownSuppliersFromRecords.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {knownSuppliersFromRecords.map((sup) => (
                      <span
                        key={sup}
                        className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                      >
                        {sup}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Case A: Same-Row SKU & Info Versioning (only when editing or updating an existing barcode) */}
            {versionTargetRow && (
              <div
                data-testid="product-versioning-section"
                className="p-3.5 bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/70 rounded-2xl space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-black text-indigo-950 dark:text-indigo-200">
                    <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>SKU &amp; Info Versions ({displayedVersions.length})</span>
                  </div>
                  <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                    Same Barcode • Scanner uses Default
                  </span>
                </div>

                {hasVersionedMetadataChange && (
                  <div className="p-2.5 bg-white dark:bg-slate-900/90 border border-indigo-200 dark:border-indigo-800 rounded-xl space-y-2">
                    <div className="text-[10.5px] font-black text-slate-700 dark:text-slate-200">
                      How should these changes be saved?
                    </div>
                    <div className="space-y-1.5">
                      <label className="flex items-start gap-2 cursor-pointer text-[11px] text-slate-700 dark:text-slate-200">
                        <input
                          type="radio"
                          name="product-version-mode"
                          value="new_version"
                          checked={versionMode === 'new_version'}
                          onChange={() => setVersionMode('new_version')}
                          className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>
                          <strong className="text-slate-900 dark:text-white">Save as new version &amp; set as Default</strong>
                          <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                            Keeps previous SKU/price/name in history on this barcode row; future scans use this new Default.
                          </span>
                        </span>
                      </label>
                      <label className="flex items-start gap-2 cursor-pointer text-[11px] text-slate-700 dark:text-slate-200">
                        <input
                          type="radio"
                          name="product-version-mode"
                          value="update_in_place"
                          checked={versionMode === 'update_in_place'}
                          onChange={() => setVersionMode('update_in_place')}
                          className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>
                          <strong className="text-slate-900 dark:text-white">Update current Default in place</strong>
                          <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                            Overwrites the active Default version without adding a new history entry (best for typo fixes).
                          </span>
                        </span>
                      </label>
                    </div>
                    {versionMode === 'new_version' && (
                      <input
                        type="text"
                        data-testid="product-version-label-input"
                        value={versionLabel}
                        onChange={(e) => setVersionLabel(e.target.value)}
                        placeholder="Optional change note (e.g. 2026 Price Increase, New SKU)"
                        className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                      />
                    )}
                  </div>
                )}

                {displayedVersions.length > 0 && (
                  <div data-testid="product-versions-list" className="space-y-1.5">
                    {displayedVersions.map((ver, vIdx) => (
                      <div
                        key={ver.version_id}
                        className={`p-2.5 rounded-xl border flex items-start justify-between gap-2 ${
                          ver.is_default
                            ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800'
                            : 'bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-black text-[11px] text-slate-900 dark:text-white">
                              {ver.code || 'No SKU'}
                            </span>
                            {ver.is_default ? (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-900/70 text-emerald-800 dark:text-emerald-200">
                                <Star className="w-2.5 h-2.5 fill-current" />
                                Default (Scanner)
                              </span>
                            ) : (
                              <span className="text-[9.5px] font-bold text-slate-500 dark:text-slate-400">
                                v{vIdx + 1}
                              </span>
                            )}
                            {ver.label && (
                              <span className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 truncate">
                                • {ver.label}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">
                            {ver.name}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                            ₱{Number(ver.price_with_vat || ver.price || 0).toFixed(2)} w/ VAT • {ver.supplier_name || '—'} • {ver.unit_name || 'pc'}
                          </div>
                        </div>

                        {isEditing && !ver.is_default && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              data-testid="modal-set-default-version-btn"
                              disabled={switchingVersionId === ver.version_id}
                              onClick={() => handleSwitchDefaultVersionInModal(ver)}
                              className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-extrabold transition-colors cursor-pointer"
                            >
                              {switchingVersionId === ver.version_id ? '...' : 'Set Default'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingVersionId === ver.version_id}
                              onClick={() => handleDeleteVersionInModal(ver)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors cursor-pointer"
                              title="Remove historical version"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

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
        onCapture={(files) => {
          if (files?.[0]) {
            applyWatermarkedProductFile(files[0]);
          }
        }}
      />

      <ConfirmActionModal
        isOpen={Boolean(pendingDeleteVersion)}
        onClose={() => { if (!deletingVersionId) setPendingDeleteVersion(null); }}
        onConfirm={executeDeleteVersionInModal}
        title="Remove Historical Version?"
        subtitle="Deletes this archived SKU version from the barcode's version history."
        itemName={pendingDeleteVersion?.code || pendingDeleteVersion?.name || 'Historical Version'}
        itemDetails={pendingDeleteVersion?.name && pendingDeleteVersion?.code ? pendingDeleteVersion.name : ''}
        consequenceText="The active default product version will remain unchanged."
        tone="danger"
        icon="trash"
        confirmLabel="Remove Version"
        loadingLabel="Removing..."
        isLoading={Boolean(deletingVersionId)}
      />
    </div>
  );
}
