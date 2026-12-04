import { FormEvent, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ALL_PERMISSIONS,
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_PAYMENT_SETTINGS,
  DEFAULT_PRODUCTS,
  DEFAULT_SITE_CONTENT,
  OrderStatus,
  PAYMENT_METHOD_LABELS,
  PaymentMethodId,
  PaymentSettings,
  PaymentStatus,
  PermissionKey,
  PRODUCT_IMAGE_PRESETS,
  ProductImageKey,
  ProductSpecRow,
  ProductStorageOption,
  ROLE_PRESETS,
  RoleInviteDoc,
  sanitizeSafeImageUrl,
  SiteMainContent,
  StaffRoleDoc,
  StaffRoleName,
  StoreOrder,
  StoreProduct,
} from '../types/store';

type AdminTab =
  | 'overview'
  | 'cms'
  | 'payments'
  | 'products'
  | 'orders'
  | 'roles';

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

interface AdminDashboardProps {
  open: boolean;
  user: User | null;
  isLoggingIn: boolean;
  isSuperAdmin: boolean;
  permissions: PermissionKey[];
  activeRoleLabel: string;
  pendingInvites: RoleInviteDoc[];
  siteContent: SiteMainContent;
  paymentSettings: PaymentSettings;
  publicProducts: StoreProduct[];
  onClaimInvite: (invite: RoleInviteDoc) => Promise<void>;
  onSignIn: () => Promise<void>;
  onClose: () => void;
}

function slugifyProductId(input: string): string {
  const clean = input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || `prod-${Date.now().toString(36)}`;
}

export function AdminDashboard({
  open,
  user,
  isLoggingIn,
  isSuperAdmin,
  permissions,
  activeRoleLabel,
  pendingInvites,
  siteContent,
  paymentSettings,
  publicProducts,
  onClaimInvite,
  onSignIn,
  onClose,
}: AdminDashboardProps) {
  const hasPerm = (perm: PermissionKey) =>
    isSuperAdmin || permissions.includes(perm);

  const hasAnyAccess = isSuperAdmin || permissions.length > 0;

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null
  );
  const [copiedUid, setCopiedUid] = useState(false);

  // CMS & Payment Gateway drafts
  const [cmsDraft, setCmsDraft] = useState<SiteMainContent>(siteContent);
  const [payDraft, setPayDraft] = useState<PaymentSettings>(paymentSettings);

  // Catalog state
  const [adminProducts, setAdminProducts] = useState<StoreProduct[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [showProductForm, setShowProductForm] = useState(false);

  const [pSku, setPSku] = useState('');
  const [pName, setPName] = useState('');
  const [pCategory, setPCategory] = useState('Laptop');
  const [pTagline, setPTagline] = useState('');
  const [pBasePrice, setPBasePrice] = useState('1799');
  const [pStock, setPStock] = useState('15');
  const [pImageKey, setPImageKey] = useState<ProductImageKey>('hero-laptop');
  const [pImageUrl, setPImageUrl] = useState('');
  const [pFeatured, setPFeatured] = useState(false);
  const [pStatus, setPStatus] = useState<'active' | 'draft' | 'archived'>(
    'active'
  );
  const [pSpecs, setPSpecs] = useState<ProductSpecRow[]>([
    { label: 'Processor', value: 'S4 Pro 14-Core' },
    { label: 'Memory', value: '32 GB LPDDR5X' },
    { label: 'Display', value: '14.2" 120 Hz OLED' },
  ]);
  const [pStorageOptions, setPStorageOptions] = useState<
    ProductStorageOption[]
  >([
    { label: '1 TB NVMe', delta: 0, scale: 0.96 },
    { label: '2 TB NVMe', delta: 250, scale: 1.0 },
  ]);

  // Orders state
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderMethodFilter, setOrderMethodFilter] = useState<string>('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');

  // Roles & Invites state
  const [staffRoles, setStaffRoles] = useState<StaffRoleDoc[]>([]);
  const [invites, setInvites] = useState<RoleInviteDoc[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] =
    useState<Exclude<StaffRoleName, 'super_admin'>>('order_manager');
  const [invitePerms, setInvitePerms] = useState<PermissionKey[]>(
    ROLE_PRESETS.order_manager.permissions
  );

  const [directUid, setDirectUid] = useState('');
  const [directEmail, setDirectEmail] = useState('');
  const [directName, setDirectName] = useState('');
  const [directRole, setDirectRole] =
    useState<StaffRoleName>('content_manager');
  const [directPerms, setDirectPerms] = useState<PermissionKey[]>(
    ROLE_PRESETS.content_manager.permissions
  );

  useEffect(() => {
    setCmsDraft(siteContent);
  }, [siteContent]);

  useEffect(() => {
    setPayDraft(paymentSettings);
  }, [paymentSettings]);

  // Subscribe to full admin collections when authorized
  useEffect(() => {
    if (!open || !user || !hasAnyAccess) return;

    const unsubs: (() => void)[] = [];

    if (hasPerm('products.write') || hasPerm('orders.read')) {
      const unsubProds = onSnapshot(
        collection(db, 'products'),
        (snap) => {
          const list: StoreProduct[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              sku: String(data.sku ?? d.id),
              name: String(data.name ?? ''),
              category: String(data.category ?? 'Hardware'),
              tagline: String(data.tagline ?? ''),
              basePrice: Number(data.basePrice ?? 0),
              stock: Number(data.stock ?? 0),
              imageKey: (data.imageKey as ProductImageKey) || 'hero-laptop',
              imageUrl: String(data.imageUrl ?? ''),
              featured: Boolean(data.featured),
              status:
                data.status === 'draft' || data.status === 'archived'
                  ? data.status
                  : 'active',
              specs: Array.isArray(data.specs) ? data.specs : [],
              storageOptions: Array.isArray(data.storageOptions)
                ? data.storageOptions
                : [],
            };
          });
          setAdminProducts(list);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'products');
          } catch {
            // logged
          }
        }
      );
      unsubs.push(unsubProds);
    }

    if (hasPerm('orders.read')) {
      const unsubOrders = onSnapshot(
        collection(db, 'orders'),
        (snap) => {
          const list: StoreOrder[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              uid: String(data.uid ?? ''),
              orderNumber: String(data.orderNumber ?? d.id),
              customerName: String(data.customerName ?? ''),
              customerEmail: String(data.customerEmail ?? ''),
              customerPhone: String(data.customerPhone ?? ''),
              shippingAddress: String(data.shippingAddress ?? ''),
              city: String(data.city ?? ''),
              postalCode: String(data.postalCode ?? ''),
              items: Array.isArray(data.items) ? data.items : [],
              subtotal: Number(data.subtotal ?? 0),
              shippingFee: Number(data.shippingFee ?? 0),
              totalAmount: Number(data.totalAmount ?? 0),
              paymentMethod:
                (data.paymentMethod as PaymentMethodId) || 'card_gateway',
              paymentDetails: data.paymentDetails || {},
              paymentStatus: (data.paymentStatus as PaymentStatus) || 'pending',
              orderStatus: (data.orderStatus as OrderStatus) || 'pending',
              createdAt: data.createdAt ?? null,
              updatedAt: data.updatedAt ?? null,
            };
          });
          list.sort(
            (a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0)
          );
          setOrders(list);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'orders');
          } catch {
            // logged
          }
        }
      );
      unsubs.push(unsubOrders);
    }

    if (hasPerm('roles.manage')) {
      const unsubRoles = onSnapshot(
        collection(db, 'staff_roles'),
        (snap) => {
          const list: StaffRoleDoc[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              uid: String(data.uid ?? d.id),
              email: String(data.email ?? ''),
              displayName: String(data.displayName ?? ''),
              role: (data.role as StaffRoleName) || 'viewer',
              permissions: Array.isArray(data.permissions)
                ? (data.permissions as PermissionKey[])
                : [],
              grantedBy: String(data.grantedBy ?? ''),
              inviteId: String(data.inviteId ?? ''),
              updatedAt: data.updatedAt ?? null,
            };
          });
          setStaffRoles(list);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'staff_roles');
          } catch {
            // logged
          }
        }
      );
      const unsubInvites = onSnapshot(
        collection(db, 'role_invites'),
        (snap) => {
          const list: RoleInviteDoc[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              email: String(data.email ?? ''),
              role:
                (data.role as Exclude<StaffRoleName, 'super_admin'>) ||
                'viewer',
              permissions: Array.isArray(data.permissions)
                ? (data.permissions as PermissionKey[])
                : [],
              status:
                data.status === 'claimed' || data.status === 'revoked'
                  ? data.status
                  : 'pending',
              createdBy: String(data.createdBy ?? ''),
              createdAt: data.createdAt ?? null,
            };
          });
          setInvites(list);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'role_invites');
          } catch {
            // logged
          }
        }
      );
      unsubs.push(unsubRoles, unsubInvites);
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [open, user, isSuperAdmin, permissions]);

  const effectiveProducts =
    adminProducts.length > 0 ? adminProducts : publicProducts;

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return effectiveProducts;
    return effectiveProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [effectiveProducts, productSearch]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderMethodFilter !== 'all' && o.paymentMethod !== orderMethodFilter) {
        return false;
      }
      if (orderStatusFilter !== 'all' && o.orderStatus !== orderStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerEmail.toLowerCase().includes(q) ||
        (o.paymentDetails.referenceId || '').toLowerCase().includes(q) ||
        (o.paymentDetails.senderAccount || '').toLowerCase().includes(q)
      );
    });
  }, [orders, orderSearch, orderMethodFilter, orderStatusFilter]);

  const metrics = useMemo(() => {
    const activeOrders = orders.filter((o) => o.orderStatus !== 'cancelled');
    const grossRevenue = activeOrders.reduce((s, o) => s + o.totalAmount, 0);
    const pendingPayments = orders.filter(
      (o) =>
        o.orderStatus !== 'cancelled' &&
        (o.paymentStatus === 'submitted' || o.paymentStatus === 'pending')
    ).length;
    const verifiedCount = orders.filter(
      (o) => o.paymentStatus === 'verified'
    ).length;
    return {
      grossRevenue,
      pendingPayments,
      verifiedCount,
      totalOrders: orders.length,
      activeSkus: effectiveProducts.filter((p) => p.status === 'active').length,
    };
  }, [orders, effectiveProducts]);

  if (!open) return null;

  const runAction = async (fn: () => Promise<void>, successMessage?: string) => {
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await fn();
      if (successMessage) setNotice(successMessage);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Operation failed. Check permissions.'
      );
    } finally {
      setBusy(false);
    }
  };

  // CMS & Payment Handlers
  const saveCmsContent = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    await runAction(async () => {
      await setDoc(doc(db, 'site_content', 'main'), {
        heroMeta1: cmsDraft.heroMeta1.trim().slice(0, 60) || 'SAMGROVE',
        heroMeta2: cmsDraft.heroMeta2.trim().slice(0, 60) || 'All-Day',
        heroMeta3: cmsDraft.heroMeta3.trim().slice(0, 60) || 'S4 Max',
        heroTitle: cmsDraft.heroTitle.trim().slice(0, 120) || 'Precision beyond thin.',
        heroSubtitle: cmsDraft.heroSubtitle.trim().slice(0, 500),
        heroPrimaryCta: cmsDraft.heroPrimaryCta.trim().slice(0, 48) || 'Pre-Order Now',
        heroSecondaryCta: cmsDraft.heroSecondaryCta.trim().slice(0, 48) || 'Explore Specs',
        perfKicker: cmsDraft.perfKicker.trim().slice(0, 80),
        perfTitle: cmsDraft.perfTitle.trim().slice(0, 120),
        perfSub: cmsDraft.perfSub.trim().slice(0, 500),
        connectKicker: cmsDraft.connectKicker.trim().slice(0, 80),
        connectTitle: cmsDraft.connectTitle.trim().slice(0, 120),
        connectSub: cmsDraft.connectSub.trim().slice(0, 500),
        compareKicker: cmsDraft.compareKicker.trim().slice(0, 80),
        compareTitle: cmsDraft.compareTitle.trim().slice(0, 120),
        compareSub: cmsDraft.compareSub.trim().slice(0, 500),
        showcaseStages: cmsDraft.showcaseStages.slice(0, 4),
        footerTagline: cmsDraft.footerTagline.trim().slice(0, 160),
        footerCopyright: cmsDraft.footerCopyright.trim().slice(0, 120),
        updatedAt: serverTimestamp(),
        updatedBy: (user.email || user.uid).slice(0, 200),
      });
    }, 'Frontend storefront content published to Firestore.');
  };

  const resetCmsDefaults = () => {
    if (!user) return;
    setPendingConfirm({
      title: 'Reset Frontend CMS Copy?',
      description:
        'Restore Hero, Showcase, Section headings, and Footer copy back to SAMGROVE defaults?',
      confirmLabel: 'Reset Defaults',
      danger: true,
      onConfirm: async () => {
        await setDoc(doc(db, 'site_content', 'main'), {
          ...DEFAULT_SITE_CONTENT,
          updatedAt: serverTimestamp(),
          updatedBy: (user.email || user.uid).slice(0, 200),
        });
        setNotice('Storefront CMS restored to defaults.');
      },
    });
  };

  const savePaymentSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    await runAction(async () => {
      await setDoc(doc(db, 'site_content', 'payments'), {
        currencySymbol: payDraft.currencySymbol.trim().slice(0, 8) || '$',
        shippingFee: Math.max(0, Math.min(5000, Number(payDraft.shippingFee) || 0)),
        cardGatewayEnabled: Boolean(payDraft.cardGatewayEnabled),
        cardGatewayLabel:
          payDraft.cardGatewayLabel.trim().slice(0, 80) || 'Card / Payment Gateway',
        cardGatewayNote: payDraft.cardGatewayNote.trim().slice(0, 300),
        bankEnabled: Boolean(payDraft.bankEnabled),
        bankName: payDraft.bankName.trim().slice(0, 120),
        bankAccountName: payDraft.bankAccountName.trim().slice(0, 120),
        bankAccountNumber: payDraft.bankAccountNumber.trim().slice(0, 80),
        bankRoutingCode: payDraft.bankRoutingCode.trim().slice(0, 80),
        bankNote: payDraft.bankNote.trim().slice(0, 300),
        paypalEnabled: Boolean(payDraft.paypalEnabled),
        paypalEmail: payDraft.paypalEmail.trim().slice(0, 200),
        paypalNote: payDraft.paypalNote.trim().slice(0, 300),
        bkashEnabled: Boolean(payDraft.bkashEnabled),
        bkashNumber: payDraft.bkashNumber.trim().slice(0, 40),
        bkashAccountType: payDraft.bkashAccountType.trim().slice(0, 40),
        bkashNote: payDraft.bkashNote.trim().slice(0, 300),
        nagadEnabled: Boolean(payDraft.nagadEnabled),
        nagadNumber: payDraft.nagadNumber.trim().slice(0, 40),
        nagadAccountType: payDraft.nagadAccountType.trim().slice(0, 40),
        nagadNote: payDraft.nagadNote.trim().slice(0, 300),
        codEnabled: Boolean(payDraft.codEnabled),
        codNote: payDraft.codNote.trim().slice(0, 300),
        updatedAt: serverTimestamp(),
        updatedBy: (user.email || user.uid).slice(0, 200),
      });
    }, 'Payment gateway settings saved to Firestore.');
  };

  // Catalog Handlers
  const openNewProductForm = () => {
    setEditingProductId(null);
    setPSku(`SG-${Math.floor(100 + Math.random() * 900)}`);
    setPName('');
    setPCategory('Laptop');
    setPTagline('');
    setPBasePrice('1899');
    setPStock('20');
    setPImageKey('hero-laptop');
    setPImageUrl('');
    setPFeatured(false);
    setPStatus('active');
    setPSpecs([
      { label: 'Processor', value: 'S4 Pro 14-Core' },
      { label: 'Memory', value: '32 GB LPDDR5X' },
      { label: 'Storage', value: '1 TB PCIe Gen 5' },
      { label: 'Display', value: '14.2" 120 Hz OLED' },
      { label: 'Battery', value: 'Up to 20 hours' },
    ]);
    setPStorageOptions([
      { label: '1 TB NVMe', delta: 0, scale: 0.96 },
      { label: '2 TB NVMe', delta: 250, scale: 1.0 },
    ]);
    setShowProductForm(true);
  };

  const openEditProductForm = (prod: StoreProduct) => {
    setEditingProductId(prod.id);
    setPSku(prod.sku);
    setPName(prod.name);
    setPCategory(prod.category);
    setPTagline(prod.tagline);
    setPBasePrice(String(prod.basePrice));
    setPStock(String(prod.stock));
    setPImageKey(prod.imageKey);
    setPImageUrl(prod.imageUrl);
    setPFeatured(prod.featured);
    setPStatus(prod.status);
    setPSpecs(prod.specs.length > 0 ? prod.specs : [{ label: 'Processor', value: 'S4' }]);
    setPStorageOptions(
      prod.storageOptions.length > 0
        ? prod.storageOptions
        : [{ label: 'Standard', delta: 0, scale: 1 }]
    );
    setShowProductForm(true);
  };

  const saveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const cleanName = pName.trim();
    const cleanSku = pSku.trim();
    const cleanTagline = pTagline.trim();
    const cleanPrice = Number(pBasePrice);
    const cleanStock = Math.max(0, Math.round(Number(pStock) || 0));

    if (cleanName.length < 2 || cleanSku.length < 1 || cleanTagline.length < 2) {
      setErrorMsg('Enter valid Product Name, SKU, and Tagline.');
      return;
    }
    if (!Number.isFinite(cleanPrice) || cleanPrice < 1 || cleanPrice > 500000) {
      setErrorMsg('Base price must be between 1 and 500,000.');
      return;
    }

    const safeUrl =
      pImageKey === 'custom' ? sanitizeSafeImageUrl(pImageUrl) : '';
    if (pImageKey === 'custom' && pImageUrl.trim() && !safeUrl) {
      setErrorMsg('Custom Image URL must use https:// or start with /assets/.');
      return;
    }

    const docId = editingProductId || slugifyProductId(cleanSku || cleanName);
    await runAction(async () => {
      await setDoc(doc(db, 'products', docId), {
        sku: cleanSku.slice(0, 48),
        name: cleanName.slice(0, 100),
        category: (pCategory.trim() || 'Hardware').slice(0, 48),
        tagline: cleanTagline.slice(0, 320),
        basePrice: cleanPrice,
        stock: Math.min(100000, cleanStock),
        imageKey: pImageKey,
        imageUrl: safeUrl.slice(0, 500),
        featured: Boolean(pFeatured),
        status: pStatus,
        specs: pSpecs
          .filter((r) => r.label.trim() && r.value.trim())
          .slice(0, 12),
        storageOptions:
          pStorageOptions.filter((o) => o.label.trim()).length > 0
            ? pStorageOptions
                .filter((o) => o.label.trim())
                .slice(0, 6)
                .map((o) => ({
                  label: o.label.trim().slice(0, 48),
                  delta: Math.max(0, Number(o.delta) || 0),
                  scale: Number(o.scale) || 1,
                }))
            : [{ label: 'Standard', delta: 0, scale: 1 }],
        updatedAt: serverTimestamp(),
        updatedBy: (user.email || user.uid).slice(0, 200),
      });
      setShowProductForm(false);
    }, `Product "${cleanName}" saved to live catalog.`);
  };

  const seedDefaultProducts = async () => {
    if (!user) return;
    await runAction(async () => {
      await Promise.all(
        DEFAULT_PRODUCTS.map((prod) =>
          setDoc(doc(db, 'products', prod.id), {
            sku: prod.sku,
            name: prod.name,
            category: prod.category,
            tagline: prod.tagline,
            basePrice: prod.basePrice,
            stock: prod.stock,
            imageKey: prod.imageKey,
            imageUrl: prod.imageUrl,
            featured: prod.featured,
            status: prod.status,
            specs: prod.specs,
            storageOptions: prod.storageOptions,
            updatedAt: serverTimestamp(),
            updatedBy: (user.email || user.uid).slice(0, 200),
          })
        )
      );
    }, 'Default flagship lineup synced to Firestore catalog.');
  };

  const deleteProduct = (prod: StoreProduct) => {
    setPendingConfirm({
      title: `Delete "${prod.name}"?`,
      description: `Permanently delete SKU ${prod.sku} from Firestore? Storefront shoppers will no longer see it.`,
      confirmLabel: 'Delete Product',
      danger: true,
      onConfirm: async () => {
        await deleteDoc(doc(db, 'products', prod.id));
        setNotice(`Deleted product "${prod.name}".`);
      },
    });
  };

  // Order & Payment Verification Handlers
  const updatePaymentStatus = (
    order: StoreOrder,
    nextPaymentStatus: PaymentStatus
  ) => {
    const performUpdate = async () => {
      await runAction(async () => {
        const nextOrderStatus: OrderStatus =
          nextPaymentStatus === 'verified' && order.orderStatus === 'pending'
            ? 'confirmed'
            : order.orderStatus;
        await updateDoc(doc(db, 'orders', order.id), {
          paymentStatus: nextPaymentStatus,
          orderStatus:
            hasPerm('orders.write') ? nextOrderStatus : order.orderStatus,
          updatedAt: serverTimestamp(),
        });
      }, `Order ${order.orderNumber} payment marked ${nextPaymentStatus}.`);
    };

    if (nextPaymentStatus === 'refunded' || nextPaymentStatus === 'failed') {
      setPendingConfirm({
        title: `Mark Payment ${nextPaymentStatus}?`,
        description: `Update payment state for Order ${order.orderNumber} (${order.customerEmail}) to "${nextPaymentStatus}"?`,
        confirmLabel: `Confirm ${nextPaymentStatus}`,
        danger: true,
        onConfirm: performUpdate,
      });
    } else {
      void performUpdate();
    }
  };

  const updateOrderStatus = (order: StoreOrder, nextStatus: OrderStatus) => {
    const performUpdate = async () => {
      await runAction(async () => {
        await updateDoc(doc(db, 'orders', order.id), {
          orderStatus: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }, `Order ${order.orderNumber} moved to ${nextStatus}.`);
    };

    if (nextStatus === 'cancelled') {
      setPendingConfirm({
        title: `Cancel Order ${order.orderNumber}?`,
        description: `Cancel order for ${order.customerName} (${paymentSettings.currencySymbol}${order.totalAmount.toLocaleString()})?`,
        confirmLabel: 'Cancel Order',
        danger: true,
        onConfirm: performUpdate,
      });
    } else {
      void performUpdate();
    }
  };

  const deleteOrder = (order: StoreOrder) => {
    setPendingConfirm({
      title: `Delete Order ${order.orderNumber}?`,
      description:
        'Super Admin action: permanently erase this order record from Firestore.',
      confirmLabel: 'Delete Order',
      danger: true,
      onConfirm: async () => {
        await deleteDoc(doc(db, 'orders', order.id));
        setNotice(`Deleted order ${order.orderNumber}.`);
      },
    });
  };

  // RBAC Handlers
  const togglePermission = (
    list: PermissionKey[],
    setter: (next: PermissionKey[]) => void,
    perm: PermissionKey
  ) => {
    if (list.includes(perm)) {
      setter(list.filter((p) => p !== perm));
    } else {
      setter([...list, perm]);
    }
  };

  const createRoleInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail.includes('@') || cleanEmail.length < 5) {
      setErrorMsg('Enter a valid team member email address.');
      return;
    }
    await runAction(async () => {
      await addDoc(collection(db, 'role_invites'), {
        email: cleanEmail.slice(0, 200),
        role: inviteRole,
        permissions: invitePerms,
        status: 'pending',
        createdBy: (user.email || user.uid).slice(0, 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setInviteEmail('');
    }, `Invitation created for ${cleanEmail}.`);
  };

  const assignDirectRole = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const uid = directUid.trim();
    const email = directEmail.trim();
    const name = directName.trim() || email;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
      setErrorMsg('Enter a valid Firebase User UID.');
      return;
    }
    if (!email.includes('@')) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    await runAction(async () => {
      await setDoc(doc(db, 'staff_roles', uid), {
        uid,
        email: email.slice(0, 200),
        displayName: name.slice(0, 120),
        role: directRole,
        permissions: directPerms,
        grantedBy: (user.email || user.uid).slice(0, 200),
        inviteId: '',
        updatedAt: serverTimestamp(),
      });
      setDirectUid('');
      setDirectEmail('');
      setDirectName('');
    }, `Assigned ${ROLE_PRESETS[directRole].label} to UID ${uid}.`);
  };

  const revokeStaffRole = (staff: StaffRoleDoc) => {
    setPendingConfirm({
      title: `Revoke Access for ${staff.displayName}?`,
      description: `Remove ${staff.email}'s "${ROLE_PRESETS[staff.role]?.label || staff.role}" permissions immediately?`,
      confirmLabel: 'Revoke Role',
      danger: true,
      onConfirm: async () => {
        await deleteDoc(doc(db, 'staff_roles', staff.id));
        setNotice(`Revoked staff access for ${staff.email}.`);
      },
    });
  };

  const revokeInvite = (inv: RoleInviteDoc) => {
    setPendingConfirm({
      title: `Revoke Invitation for ${inv.email}?`,
      description: 'They will no longer be able to claim this staff role.',
      confirmLabel: 'Revoke Invite',
      danger: true,
      onConfirm: async () => {
        await deleteDoc(doc(db, 'role_invites', inv.id));
        setNotice(`Removed invitation for ${inv.email}.`);
      },
    });
  };

  const copyCurrentUid = async () => {
    if (!user) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // ignore
    }
  };

  const currency = paymentSettings.currencySymbol || '$';

  const navItems: {
    id: AdminTab;
    label: string;
    allowed: boolean;
  }[] = [
    { id: 'overview', label: 'Overview', allowed: hasAnyAccess },
    { id: 'cms', label: 'Frontend Content (CMS)', allowed: hasPerm('content.write') },
    { id: 'payments', label: 'Payment Gateways', allowed: hasPerm('content.write') },
    { id: 'products', label: 'Product Catalog', allowed: hasPerm('products.write') },
    { id: 'orders', label: 'Orders & Payments', allowed: hasPerm('orders.read') },
    { id: 'roles', label: 'Roles & Permissions', allowed: hasPerm('roles.manage') },
  ];

  const allowedNavItems = navItems.filter((item) => item.allowed);
  const currentTabValid = allowedNavItems.some((item) => item.id === activeTab);
  const effectiveTab = currentTabValid
    ? activeTab
    : allowedNavItems[0]?.id ?? 'overview';

  return (
    <div
      className="admin-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="SAMGROVE Background Admin Dashboard"
    >
      <div className="admin-shell">
        <aside className="admin-sidebar">
          <div className="admin-brand">
            <img
              src="/assets/aistudio/samgrove_favicon_97aebb91.png"
              alt="SAMGROVE"
              width={24}
              height={24}
              referrerPolicy="no-referrer"
            />
            <div>
              <div className="admin-brand-name">SAMGROVE</div>
              <div className="admin-brand-sub">Admin Console</div>
            </div>
          </div>

          <nav className="admin-nav" aria-label="Admin sections">
            {allowedNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`admin-nav-btn${effectiveTab === item.id ? ' is-active' : ''}`}
                onClick={() => {
                  setActiveTab(item.id);
                  setErrorMsg(null);
                  setNotice(null);
                }}
              >
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="admin-sidebar-footer">
            {user && (
              <div className="admin-identity-box">
                <div className="admin-identity-role">{activeRoleLabel}</div>
                <div className="admin-identity-email">{user.email}</div>
              </div>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-full"
              onClick={onClose}
            >
              Back to Storefront
            </button>
          </div>
        </aside>

        <div className="admin-main">
          <header className="admin-topbar">
            <div className="admin-breadcrumb">
              <span>Admin</span>
              <span aria-hidden="true">/</span>
              <strong>
                {allowedNavItems.find((i) => i.id === effectiveTab)?.label ||
                  'Access Control'}
              </strong>
            </div>
            <div className="admin-topbar-actions">
              <button
                type="button"
                className="icon-btn"
                aria-label="Close Admin Dashboard"
                onClick={onClose}
              >
                <svg width="18" height="18" viewBox="0 0 256 256" fill="none" aria-hidden="true">
                  <line x1="200" y1="56" x2="56" y2="200" stroke="currentColor" strokeWidth="20" strokeLinecap="round" />
                  <line x1="200" y1="200" x2="56" y2="56" stroke="currentColor" strokeWidth="20" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </header>

          <div className="admin-content">
            {errorMsg && (
              <div className="workspace-alert workspace-alert-error">{errorMsg}</div>
            )}
            {notice && (
              <div className="workspace-alert workspace-alert-ok">{notice}</div>
            )}

            {!user ? (
              <div className="admin-panel admin-gate-panel">
                <h2>Sign In Required</h2>
                <p className="workspace-muted">
                  Authenticate with your verified Google account to access role-based
                  SAMGROVE CMS, Product Catalog, Payment Gateway, and Order controls.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isLoggingIn}
                  onClick={() => void onSignIn()}
                >
                  {isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
                </button>
              </div>
            ) : !hasAnyAccess ? (
              <div className="admin-panel admin-gate-panel">
                <h2>Role Authorization Required</h2>
                <p className="workspace-muted">
                  Your account (<strong>{user.email}</strong>) currently has Customer
                  privileges. Ask the Super Admin ({BOOTSTRAP_ADMIN_EMAIL}) to invite
                  your email or assign a role to your UID below.
                </p>

                <div className="admin-uid-box">
                  <span className="mono">{user.uid}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void copyCurrentUid()}
                  >
                    {copiedUid ? 'Copied UID' : 'Copy UID'}
                  </button>
                </div>

                {pendingInvites.length > 0 && (
                  <div className="admin-invite-claim-list">
                    <h3>Pending Staff Invitations</h3>
                    {pendingInvites.map((inv) => (
                      <div key={inv.id} className="admin-invite-claim-card">
                        <div>
                          <strong>
                            {ROLE_PRESETS[inv.role]?.label || inv.role}
                          </strong>
                          <div className="workspace-item-meta">
                            Permissions: {inv.permissions.join(', ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void runAction(
                              () => onClaimInvite(inv),
                              'Staff role activated for your account.'
                            )
                          }
                        >
                          Accept Staff Role
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                {effectiveTab === 'overview' && (
                  <div className="admin-stack">
                    <div className="admin-kpi-grid">
                      <div className="admin-kpi-card">
                        <span className="admin-kpi-label">Gross Revenue</span>
                        <span className="admin-kpi-value mono">
                          {hasPerm('orders.read')
                            ? `${currency}${metrics.grossRevenue.toLocaleString()}`
                            : 'Restricted'}
                        </span>
                      </div>
                      <div className="admin-kpi-card">
                        <span className="admin-kpi-label">Pending Payments</span>
                        <span className="admin-kpi-value mono">
                          {hasPerm('orders.read')
                            ? metrics.pendingPayments
                            : 'Restricted'}
                        </span>
                      </div>
                      <div className="admin-kpi-card">
                        <span className="admin-kpi-label">Active Catalog SKUs</span>
                        <span className="admin-kpi-value mono">
                          {metrics.activeSkus}
                        </span>
                      </div>
                      <div className="admin-kpi-card">
                        <span className="admin-kpi-label">Your Active Role</span>
                        <span className="admin-kpi-value">{activeRoleLabel}</span>
                      </div>
                    </div>

                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <h3>Your Granted Permissions</h3>
                      </div>
                      <div className="admin-perm-grid">
                        {ALL_PERMISSIONS.map((perm) => {
                          const enabled = hasPerm(perm.key);
                          return (
                            <div
                              key={perm.key}
                              className={`admin-perm-item${enabled ? ' is-granted' : ''}`}
                            >
                              <div className="admin-perm-title">{perm.label}</div>
                              <div className="admin-perm-desc">{perm.desc}</div>
                              <div className="admin-perm-state mono">
                                {enabled ? 'GRANTED' : 'NO ACCESS'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {hasPerm('orders.read') && (
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <h3>Recent E-Commerce Orders</h3>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setActiveTab('orders')}
                          >
                            Manage Orders
                          </button>
                        </div>
                        {orders.length === 0 ? (
                          <p className="workspace-muted">No orders recorded yet.</p>
                        ) : (
                          <div className="admin-table-wrap">
                            <table className="admin-table">
                              <thead>
                                <tr>
                                  <th>Order #</th>
                                  <th>Customer</th>
                                  <th>Method</th>
                                  <th>Reference</th>
                                  <th>Total</th>
                                  <th>Payment</th>
                                  <th>Fulfillment</th>
                                </tr>
                              </thead>
                              <tbody>
                                {orders.slice(0, 6).map((o) => (
                                  <tr key={o.id}>
                                    <td className="mono">{o.orderNumber}</td>
                                    <td>{o.customerName}</td>
                                    <td>{PAYMENT_METHOD_LABELS[o.paymentMethod]}</td>
                                    <td className="mono">
                                      {o.paymentDetails.referenceId || '—'}
                                    </td>
                                    <td className="mono">
                                      {currency}
                                      {o.totalAmount.toLocaleString()}
                                    </td>
                                    <td>
                                      <span className={`status-tag status-${o.paymentStatus}`}>
                                        {o.paymentStatus}
                                      </span>
                                    </td>
                                    <td>
                                      <span className={`status-tag status-${o.orderStatus}`}>
                                        {o.orderStatus}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {effectiveTab === 'cms' && hasPerm('content.write') && (
                  <form className="admin-stack" onSubmit={(e) => void saveCmsContent(e)}>
                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <h3>Hero Section Copy</h3>
                        <div className="admin-row-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={resetCmsDefaults}
                          >
                            Reset Defaults
                          </button>
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                          >
                            {busy ? 'Saving...' : 'Save Frontend Content'}
                          </button>
                        </div>
                      </div>
                      <div className="admin-form-grid">
                        <label className="field-stack">
                          <span className="field-label">Hero Meta Pill 1</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.heroMeta1}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, heroMeta1: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack">
                          <span className="field-label">Hero Meta Pill 2</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.heroMeta2}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, heroMeta2: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack">
                          <span className="field-label">Hero Meta Pill 3</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.heroMeta3}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, heroMeta3: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack field-span-2">
                          <span className="field-label">Hero Headline</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.heroTitle}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, heroTitle: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack">
                          <span className="field-label">Primary CTA Label</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.heroPrimaryCta}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, heroPrimaryCta: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack field-span-3">
                          <span className="field-label">Hero Subheadline</span>
                          <textarea
                            rows={2}
                            className="admin-input"
                            value={cmsDraft.heroSubtitle}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, heroSubtitle: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack">
                          <span className="field-label">Secondary CTA Label</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.heroSecondaryCta}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, heroSecondaryCta: e.target.value })
                            }
                          />
                        </label>
                      </div>
                    </div>

                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <h3>Pinned 4-Stage Showcase Slides</h3>
                      </div>
                      <div className="admin-stages-grid">
                        {cmsDraft.showcaseStages.map((stage, idx) => (
                          <div key={idx} className="admin-stage-box">
                            <div className="field-label">Slide {idx + 1}</div>
                            <input
                              type="text"
                              className="admin-input"
                              value={stage.title}
                              onChange={(e) => {
                                const next = [...cmsDraft.showcaseStages];
                                next[idx] = { ...next[idx], title: e.target.value };
                                setCmsDraft({ ...cmsDraft, showcaseStages: next });
                              }}
                              placeholder="Slide title"
                            />
                            <input
                              type="text"
                              className="admin-input"
                              value={stage.sub}
                              onChange={(e) => {
                                const next = [...cmsDraft.showcaseStages];
                                next[idx] = { ...next[idx], sub: e.target.value };
                                setCmsDraft({ ...cmsDraft, showcaseStages: next });
                              }}
                              placeholder="Slide subtitle"
                            />
                            <select
                              className="admin-input"
                              value={stage.imageKey}
                              onChange={(e) => {
                                const next = [...cmsDraft.showcaseStages];
                                next[idx] = {
                                  ...next[idx],
                                  imageKey: e.target.value as Exclude<
                                    ProductImageKey,
                                    'custom'
                                  >,
                                };
                                setCmsDraft({ ...cmsDraft, showcaseStages: next });
                              }}
                            >
                              {Object.entries(PRODUCT_IMAGE_PRESETS).map(
                                ([k, meta]) => (
                                  <option key={k} value={k}>
                                    {meta.label}
                                  </option>
                                )
                              )}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <h3>Section Headings &amp; Footer</h3>
                      </div>
                      <div className="admin-form-grid">
                        <label className="field-stack">
                          <span className="field-label">Performance Kicker</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.perfKicker}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, perfKicker: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack field-span-2">
                          <span className="field-label">Performance Title</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.perfTitle}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, perfTitle: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack field-span-3">
                          <span className="field-label">Performance Description</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.perfSub}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, perfSub: e.target.value })
                            }
                          />
                        </label>

                        <label className="field-stack">
                          <span className="field-label">Connectivity Kicker</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.connectKicker}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, connectKicker: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack field-span-2">
                          <span className="field-label">Connectivity Title</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.connectTitle}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, connectTitle: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack field-span-3">
                          <span className="field-label">Connectivity Description</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.connectSub}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, connectSub: e.target.value })
                            }
                          />
                        </label>

                        <label className="field-stack">
                          <span className="field-label">Catalog Kicker</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.compareKicker}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, compareKicker: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack field-span-2">
                          <span className="field-label">Catalog Title</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.compareTitle}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, compareTitle: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack field-span-3">
                          <span className="field-label">Catalog Description</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.compareSub}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, compareSub: e.target.value })
                            }
                          />
                        </label>

                        <label className="field-stack field-span-2">
                          <span className="field-label">Footer Tagline</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.footerTagline}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, footerTagline: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack">
                          <span className="field-label">Footer Copyright</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={cmsDraft.footerCopyright}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, footerCopyright: e.target.value })
                            }
                          />
                        </label>
                      </div>
                    </div>
                  </form>
                )}

                {effectiveTab === 'payments' && hasPerm('content.write') && (
                  <form className="admin-stack" onSubmit={(e) => void savePaymentSettings(e)}>
                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <h3>Store Checkout &amp; Multi-Gateway Configuration</h3>
                        <div className="admin-row-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setPayDraft(DEFAULT_PAYMENT_SETTINGS)}
                          >
                            Load Default Template
                          </button>
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                          >
                            {busy ? 'Saving...' : 'Save Gateways'}
                          </button>
                        </div>
                      </div>
                      <div className="admin-form-grid">
                        <label className="field-stack">
                          <span className="field-label">Currency Symbol</span>
                          <input
                            type="text"
                            className="admin-input mono"
                            value={payDraft.currencySymbol}
                            onChange={(e) =>
                              setPayDraft({ ...payDraft, currencySymbol: e.target.value })
                            }
                          />
                        </label>
                        <label className="field-stack">
                          <span className="field-label">Flat Shipping Fee</span>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            className="admin-input mono"
                            value={payDraft.shippingFee}
                            onChange={(e) =>
                              setPayDraft({
                                ...payDraft,
                                shippingFee: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </label>
                      </div>
                    </div>

                    <div className="admin-gateways-grid">
                      {/* Card Gateway */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <h4>Card / Payment Gateway</h4>
                          <label className="admin-toggle">
                            <input
                              type="checkbox"
                              checked={payDraft.cardGatewayEnabled}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  cardGatewayEnabled: e.target.checked,
                                })
                              }
                            />
                            <span>Enabled</span>
                          </label>
                        </div>
                        <div className="admin-stack-sm">
                          <label className="field-stack">
                            <span className="field-label">Gateway Display Label</span>
                            <input
                              type="text"
                              className="admin-input"
                              value={payDraft.cardGatewayLabel}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  cardGatewayLabel: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Checkout Note</span>
                            <textarea
                              rows={2}
                              className="admin-input"
                              value={payDraft.cardGatewayNote}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  cardGatewayNote: e.target.value,
                                })
                              }
                            />
                          </label>
                        </div>
                      </div>

                      {/* Bank Transfer */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <h4>Bank Transfer / Wire</h4>
                          <label className="admin-toggle">
                            <input
                              type="checkbox"
                              checked={payDraft.bankEnabled}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  bankEnabled: e.target.checked,
                                })
                              }
                            />
                            <span>Enabled</span>
                          </label>
                        </div>
                        <div className="admin-stack-sm">
                          <label className="field-stack">
                            <span className="field-label">Bank Name</span>
                            <input
                              type="text"
                              className="admin-input"
                              value={payDraft.bankName}
                              onChange={(e) =>
                                setPayDraft({ ...payDraft, bankName: e.target.value })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Account Title</span>
                            <input
                              type="text"
                              className="admin-input"
                              value={payDraft.bankAccountName}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  bankAccountName: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Account / IBAN Number</span>
                            <input
                              type="text"
                              className="admin-input mono"
                              value={payDraft.bankAccountNumber}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  bankAccountNumber: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Routing / SWIFT Code</span>
                            <input
                              type="text"
                              className="admin-input mono"
                              value={payDraft.bankRoutingCode}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  bankRoutingCode: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Instructions</span>
                            <input
                              type="text"
                              className="admin-input"
                              value={payDraft.bankNote}
                              onChange={(e) =>
                                setPayDraft({ ...payDraft, bankNote: e.target.value })
                              }
                            />
                          </label>
                        </div>
                      </div>

                      {/* PayPal */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <h4>PayPal Merchant</h4>
                          <label className="admin-toggle">
                            <input
                              type="checkbox"
                              checked={payDraft.paypalEnabled}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  paypalEnabled: e.target.checked,
                                })
                              }
                            />
                            <span>Enabled</span>
                          </label>
                        </div>
                        <div className="admin-stack-sm">
                          <label className="field-stack">
                            <span className="field-label">Merchant PayPal Email</span>
                            <input
                              type="email"
                              className="admin-input"
                              value={payDraft.paypalEmail}
                              onChange={(e) =>
                                setPayDraft({ ...payDraft, paypalEmail: e.target.value })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Instructions</span>
                            <textarea
                              rows={2}
                              className="admin-input"
                              value={payDraft.paypalNote}
                              onChange={(e) =>
                                setPayDraft({ ...payDraft, paypalNote: e.target.value })
                              }
                            />
                          </label>
                        </div>
                      </div>

                      {/* bKash */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <h4>bKash Mobile Wallet</h4>
                          <label className="admin-toggle">
                            <input
                              type="checkbox"
                              checked={payDraft.bkashEnabled}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  bkashEnabled: e.target.checked,
                                })
                              }
                            />
                            <span>Enabled</span>
                          </label>
                        </div>
                        <div className="admin-stack-sm">
                          <label className="field-stack">
                            <span className="field-label">bKash Account Number</span>
                            <input
                              type="tel"
                              className="admin-input mono"
                              value={payDraft.bkashNumber}
                              onChange={(e) =>
                                setPayDraft({ ...payDraft, bkashNumber: e.target.value })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Account Type</span>
                            <input
                              type="text"
                              className="admin-input"
                              value={payDraft.bkashAccountType}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  bkashAccountType: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Instructions</span>
                            <textarea
                              rows={2}
                              className="admin-input"
                              value={payDraft.bkashNote}
                              onChange={(e) =>
                                setPayDraft({ ...payDraft, bkashNote: e.target.value })
                              }
                            />
                          </label>
                        </div>
                      </div>

                      {/* Nagad */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <h4>Nagad Mobile Wallet</h4>
                          <label className="admin-toggle">
                            <input
                              type="checkbox"
                              checked={payDraft.nagadEnabled}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  nagadEnabled: e.target.checked,
                                })
                              }
                            />
                            <span>Enabled</span>
                          </label>
                        </div>
                        <div className="admin-stack-sm">
                          <label className="field-stack">
                            <span className="field-label">Nagad Account Number</span>
                            <input
                              type="tel"
                              className="admin-input mono"
                              value={payDraft.nagadNumber}
                              onChange={(e) =>
                                setPayDraft({ ...payDraft, nagadNumber: e.target.value })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Account Type</span>
                            <input
                              type="text"
                              className="admin-input"
                              value={payDraft.nagadAccountType}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  nagadAccountType: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Instructions</span>
                            <textarea
                              rows={2}
                              className="admin-input"
                              value={payDraft.nagadNote}
                              onChange={(e) =>
                                setPayDraft({ ...payDraft, nagadNote: e.target.value })
                              }
                            />
                          </label>
                        </div>
                      </div>

                      {/* Cash on Delivery */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <h4>Cash on Delivery (COD)</h4>
                          <label className="admin-toggle">
                            <input
                              type="checkbox"
                              checked={payDraft.codEnabled}
                              onChange={(e) =>
                                setPayDraft({
                                  ...payDraft,
                                  codEnabled: e.target.checked,
                                })
                              }
                            />
                            <span>Enabled</span>
                          </label>
                        </div>
                        <div className="admin-stack-sm">
                          <label className="field-stack">
                            <span className="field-label">COD Instructions</span>
                            <textarea
                              rows={2}
                              className="admin-input"
                              value={payDraft.codNote}
                              onChange={(e) =>
                                setPayDraft({ ...payDraft, codNote: e.target.value })
                              }
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  </form>
                )}

                {effectiveTab === 'products' && hasPerm('products.write') && (
                  <div className="admin-stack">
                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <div className="admin-row-actions">
                          <input
                            type="search"
                            className="admin-input"
                            placeholder="Search SKU, name, category..."
                            value={productSearch}
                            onChange={(e) => setProductSearch(e.target.value)}
                          />
                        </div>
                        <div className="admin-row-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => void seedDefaultProducts()}
                          >
                            Sync Default Lineup
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={openNewProductForm}
                          >
                            + Add Product
                          </button>
                        </div>
                      </div>

                      {showProductForm && (
                        <form className="admin-subform" onSubmit={(e) => void saveProduct(e)}>
                          <div className="admin-panel-head">
                            <h4>
                              {editingProductId ? 'Edit Hardware Product' : 'Add New Product'}
                            </h4>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setShowProductForm(false)}
                            >
                              Cancel
                            </button>
                          </div>

                          <div className="admin-form-grid">
                            <label className="field-stack">
                              <span className="field-label">SKU</span>
                              <input
                                type="text"
                                className="admin-input mono"
                                required
                                value={pSku}
                                onChange={(e) => setPSku(e.target.value)}
                              />
                            </label>
                            <label className="field-stack">
                              <span className="field-label">Product Name</span>
                              <input
                                type="text"
                                className="admin-input"
                                required
                                value={pName}
                                onChange={(e) => setPName(e.target.value)}
                                placeholder="SAMGROVE Pro 16 Max"
                              />
                            </label>
                            <label className="field-stack">
                              <span className="field-label">Category</span>
                              <input
                                type="text"
                                className="admin-input"
                                required
                                value={pCategory}
                                onChange={(e) => setPCategory(e.target.value)}
                              />
                            </label>
                            <label className="field-stack">
                              <span className="field-label">Base Price ({currency})</span>
                              <input
                                type="number"
                                min={1}
                                className="admin-input mono"
                                required
                                value={pBasePrice}
                                onChange={(e) => setPBasePrice(e.target.value)}
                              />
                            </label>
                            <label className="field-stack">
                              <span className="field-label">Inventory Stock</span>
                              <input
                                type="number"
                                min={0}
                                className="admin-input mono"
                                required
                                value={pStock}
                                onChange={(e) => setPStock(e.target.value)}
                              />
                            </label>
                            <label className="field-stack">
                              <span className="field-label">Status</span>
                              <select
                                className="admin-input"
                                value={pStatus}
                                onChange={(e) =>
                                  setPStatus(
                                    e.target.value as 'active' | 'draft' | 'archived'
                                  )
                                }
                              >
                                <option value="active">Active (Live)</option>
                                <option value="draft">Draft (Hidden)</option>
                                <option value="archived">Archived</option>
                              </select>
                            </label>
                            <label className="field-stack">
                              <span className="field-label">Image Preset</span>
                              <select
                                className="admin-input"
                                value={pImageKey}
                                onChange={(e) =>
                                  setPImageKey(e.target.value as ProductImageKey)
                                }
                              >
                                {Object.entries(PRODUCT_IMAGE_PRESETS).map(([k, v]) => (
                                  <option key={k} value={k}>
                                    {v.label}
                                  </option>
                                ))}
                                <option value="custom">Custom HTTPS Image URL</option>
                              </select>
                            </label>
                            {pImageKey === 'custom' && (
                              <label className="field-stack field-span-2">
                                <span className="field-label">Custom Image URL (https://)</span>
                                <input
                                  type="url"
                                  className="admin-input"
                                  value={pImageUrl}
                                  onChange={(e) => setPImageUrl(e.target.value)}
                                  placeholder="https://..."
                                />
                              </label>
                            )}
                            <label className="field-stack field-span-3">
                              <span className="field-label">Tagline</span>
                              <input
                                type="text"
                                className="admin-input"
                                required
                                value={pTagline}
                                onChange={(e) => setPTagline(e.target.value)}
                              />
                            </label>
                          </div>

                          <label className="admin-toggle">
                            <input
                              type="checkbox"
                              checked={pFeatured}
                              onChange={(e) => setPFeatured(e.target.checked)}
                            />
                            <span>Highlight as Featured Hardware Model</span>
                          </label>

                          <div className="admin-sub-cols">
                            <div>
                              <div className="admin-panel-head">
                                <span className="field-label">Hardware Spec Rows</span>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  onClick={() =>
                                    setPSpecs((prev) => [
                                      ...prev.slice(0, 11),
                                      { label: 'Feature', value: 'Value' },
                                    ])
                                  }
                                >
                                  + Spec
                                </button>
                              </div>
                              <div className="admin-stack-sm">
                                {pSpecs.map((row, idx) => (
                                  <div key={idx} className="admin-row-actions">
                                    <input
                                      type="text"
                                      className="admin-input"
                                      value={row.label}
                                      onChange={(e) => {
                                        const next = [...pSpecs];
                                        next[idx] = { ...next[idx], label: e.target.value };
                                        setPSpecs(next);
                                      }}
                                      placeholder="Label"
                                    />
                                    <input
                                      type="text"
                                      className="admin-input"
                                      value={row.value}
                                      onChange={(e) => {
                                        const next = [...pSpecs];
                                        next[idx] = { ...next[idx], value: e.target.value };
                                        setPSpecs(next);
                                      }}
                                      placeholder="Value"
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs"
                                      onClick={() =>
                                        setPSpecs((prev) =>
                                          prev.filter((_, i) => i !== idx)
                                        )
                                      }
                                    >
                                      ×
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div>
                              <div className="admin-panel-head">
                                <span className="field-label">Storage / Variant Tiers</span>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  onClick={() =>
                                    setPStorageOptions((prev) => [
                                      ...prev.slice(0, 5),
                                      { label: '2 TB NVMe', delta: 250, scale: 1 },
                                    ])
                                  }
                                >
                                  + Tier
                                </button>
                              </div>
                              <div className="admin-stack-sm">
                                {pStorageOptions.map((opt, idx) => (
                                  <div key={idx} className="admin-row-actions">
                                    <input
                                      type="text"
                                      className="admin-input"
                                      value={opt.label}
                                      onChange={(e) => {
                                        const next = [...pStorageOptions];
                                        next[idx] = { ...next[idx], label: e.target.value };
                                        setPStorageOptions(next);
                                      }}
                                      placeholder="Tier label"
                                    />
                                    <input
                                      type="number"
                                      className="admin-input mono"
                                      value={opt.delta}
                                      onChange={(e) => {
                                        const next = [...pStorageOptions];
                                        next[idx] = {
                                          ...next[idx],
                                          delta: Number(e.target.value) || 0,
                                        };
                                        setPStorageOptions(next);
                                      }}
                                      placeholder="+Price"
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs"
                                      onClick={() =>
                                        setPStorageOptions((prev) =>
                                          prev.filter((_, i) => i !== idx)
                                        )
                                      }
                                    >
                                      ×
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="admin-row-actions">
                            <button
                              type="submit"
                              className="btn btn-primary btn-sm"
                              disabled={busy}
                            >
                              {busy ? 'Saving...' : 'Publish Product'}
                            </button>
                          </div>
                        </form>
                      )}

                      <div className="admin-table-wrap">
                        <table className="admin-table">
                          <thead>
                            <tr>
                              <th>SKU</th>
                              <th>Product</th>
                              <th>Category</th>
                              <th>Price</th>
                              <th>Stock</th>
                              <th>Status</th>
                              <th>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredProducts.map((prod) => (
                              <tr key={prod.id}>
                                <td className="mono">{prod.sku}</td>
                                <td>
                                  <strong>{prod.name}</strong>
                                  {prod.featured && (
                                    <span className="status-tag status-verified ml-gap">
                                      Featured
                                    </span>
                                  )}
                                </td>
                                <td>{prod.category}</td>
                                <td className="mono">
                                  {currency}
                                  {prod.basePrice.toLocaleString()}
                                </td>
                                <td className="mono">{prod.stock}</td>
                                <td>
                                  <span className={`status-tag status-${prod.status}`}>
                                    {prod.status}
                                  </span>
                                </td>
                                <td>
                                  <div className="admin-row-actions">
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs"
                                      onClick={() => openEditProductForm(prod)}
                                    >
                                      Edit
                                    </button>
                                    {adminProducts.some((p) => p.id === prod.id) && (
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-xs"
                                        onClick={() => deleteProduct(prod)}
                                      >
                                        Delete
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {effectiveTab === 'orders' && hasPerm('orders.read') && (
                  <div className="admin-stack">
                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <div className="admin-row-actions">
                          <input
                            type="search"
                            className="admin-input"
                            placeholder="Search Order #, email, TrxID..."
                            value={orderSearch}
                            onChange={(e) => setOrderSearch(e.target.value)}
                          />
                          <select
                            className="admin-input"
                            value={orderMethodFilter}
                            onChange={(e) => setOrderMethodFilter(e.target.value)}
                          >
                            <option value="all">All Gateways</option>
                            <option value="card_gateway">Card Gateway</option>
                            <option value="bank_transfer">Bank Transfer</option>
                            <option value="paypal">PayPal</option>
                            <option value="bkash">bKash</option>
                            <option value="nagad">Nagad</option>
                            <option value="cod">Cash on Delivery</option>
                          </select>
                          <select
                            className="admin-input"
                            value={orderStatusFilter}
                            onChange={(e) => setOrderStatusFilter(e.target.value)}
                          >
                            <option value="all">All Statuses</option>
                            <option value="pending">Pending</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="processing">Processing</option>
                            <option value="shipped">Shipped</option>
                            <option value="delivered">Delivered</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                        </div>
                      </div>

                      {filteredOrders.length === 0 ? (
                        <p className="workspace-muted">
                          No matching orders found.
                        </p>
                      ) : (
                        <div className="admin-table-wrap">
                          <table className="admin-table">
                            <thead>
                              <tr>
                                <th>Order</th>
                                <th>Customer &amp; Shipping</th>
                                <th>Items</th>
                                <th>Gateway &amp; Proof</th>
                                <th>Total</th>
                                <th>Payment</th>
                                <th>Fulfillment</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filteredOrders.map((o) => (
                                <tr key={o.id}>
                                  <td className="mono">{o.orderNumber}</td>
                                  <td>
                                    <div>
                                      <strong>{o.customerName}</strong>
                                    </div>
                                    <div className="admin-cell-sub">
                                      {o.customerEmail} · {o.customerPhone}
                                    </div>
                                    <div className="admin-cell-sub">
                                      {o.shippingAddress}, {o.city} {o.postalCode}
                                    </div>
                                  </td>
                                  <td>
                                    {o.items.map((it, idx) => (
                                      <div key={idx} className="admin-cell-sub">
                                        {it.name} ({it.finish}, {it.specLabel}) × {it.qty}
                                      </div>
                                    ))}
                                  </td>
                                  <td>
                                    <div>
                                      <strong>
                                        {PAYMENT_METHOD_LABELS[o.paymentMethod]}
                                      </strong>
                                    </div>
                                    {o.paymentDetails.referenceId && (
                                      <div className="admin-cell-sub mono">
                                        Ref: {o.paymentDetails.referenceId}
                                      </div>
                                    )}
                                    {o.paymentDetails.senderAccount && (
                                      <div className="admin-cell-sub mono">
                                        Acct: {o.paymentDetails.senderAccount}
                                      </div>
                                    )}
                                    {o.paymentDetails.cardLast4 && (
                                      <div className="admin-cell-sub mono">
                                        {o.paymentDetails.cardBrand} ••••{' '}
                                        {o.paymentDetails.cardLast4}
                                      </div>
                                    )}
                                    {o.paymentDetails.bankName && (
                                      <div className="admin-cell-sub">
                                        Bank: {o.paymentDetails.bankName}
                                      </div>
                                    )}
                                  </td>
                                  <td className="mono">
                                    {currency}
                                    {o.totalAmount.toLocaleString()}
                                  </td>
                                  <td>
                                    {hasPerm('payments.verify') ? (
                                      <select
                                        className="admin-input admin-select-xs"
                                        value={o.paymentStatus}
                                        disabled={busy}
                                        onChange={(e) =>
                                          updatePaymentStatus(
                                            o,
                                            e.target.value as PaymentStatus
                                          )
                                        }
                                      >
                                        <option value="pending">pending</option>
                                        <option value="submitted">submitted</option>
                                        <option value="verified">verified</option>
                                        <option value="failed">failed</option>
                                        <option value="refunded">refunded</option>
                                      </select>
                                    ) : (
                                      <span
                                        className={`status-tag status-${o.paymentStatus}`}
                                      >
                                        {o.paymentStatus}
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    <div className="admin-row-actions">
                                      {hasPerm('orders.write') ? (
                                        <select
                                          className="admin-input admin-select-xs"
                                          value={o.orderStatus}
                                          disabled={busy}
                                          onChange={(e) =>
                                            updateOrderStatus(
                                              o,
                                              e.target.value as OrderStatus
                                            )
                                          }
                                        >
                                          <option value="pending">pending</option>
                                          <option value="confirmed">confirmed</option>
                                          <option value="processing">processing</option>
                                          <option value="shipped">shipped</option>
                                          <option value="delivered">delivered</option>
                                          <option value="cancelled">cancelled</option>
                                        </select>
                                      ) : (
                                        <span
                                          className={`status-tag status-${o.orderStatus}`}
                                        >
                                          {o.orderStatus}
                                        </span>
                                      )}
                                      {isSuperAdmin && (
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-xs"
                                          onClick={() => deleteOrder(o)}
                                        >
                                          Del
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {effectiveTab === 'roles' && hasPerm('roles.manage') && (
                  <div className="admin-stack">
                    <div className="admin-sub-cols">
                      {/* Invite by Email */}
                      <form
                        className="admin-panel"
                        onSubmit={(e) => void createRoleInvite(e)}
                      >
                        <div className="admin-panel-head">
                          <h3>Invite Staff by Google Email</h3>
                        </div>
                        <div className="admin-stack-sm">
                          <label className="field-stack">
                            <span className="field-label">Google Email</span>
                            <input
                              type="email"
                              className="admin-input"
                              required
                              value={inviteEmail}
                              onChange={(e) => setInviteEmail(e.target.value)}
                              placeholder="manager@company.com"
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Role Preset</span>
                            <select
                              className="admin-input"
                              value={inviteRole}
                              onChange={(e) => {
                                const r = e.target.value as Exclude<
                                  StaffRoleName,
                                  'super_admin'
                                >;
                                setInviteRole(r);
                                setInvitePerms(ROLE_PRESETS[r].permissions);
                              }}
                            >
                              <option value="content_manager">
                                Content &amp; Gateway Manager
                              </option>
                              <option value="catalog_manager">
                                Catalog &amp; Inventory Manager
                              </option>
                              <option value="order_manager">
                                Orders &amp; Finance Manager
                              </option>
                              <option value="viewer">Auditor / Viewer</option>
                            </select>
                          </label>
                          <div className="admin-checkbox-list">
                            {ALL_PERMISSIONS.map((perm) => (
                              <label key={perm.key} className="admin-toggle">
                                <input
                                  type="checkbox"
                                  checked={invitePerms.includes(perm.key)}
                                  onChange={() =>
                                    togglePermission(
                                      invitePerms,
                                      setInvitePerms,
                                      perm.key
                                    )
                                  }
                                />
                                <span>{perm.label}</span>
                              </label>
                            ))}
                          </div>
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                          >
                            Send / Create Role Invite
                          </button>
                        </div>
                      </form>

                      {/* Direct UID Assignment */}
                      <form
                        className="admin-panel"
                        onSubmit={(e) => void assignDirectRole(e)}
                      >
                        <div className="admin-panel-head">
                          <h3>Direct Assign by User UID</h3>
                        </div>
                        <div className="admin-stack-sm">
                          <label className="field-stack">
                            <span className="field-label">Firebase UID</span>
                            <input
                              type="text"
                              className="admin-input mono"
                              required
                              value={directUid}
                              onChange={(e) => setDirectUid(e.target.value)}
                              placeholder="User UID"
                            />
                          </label>
                          <div className="admin-row-actions">
                            <label className="field-stack flex-1">
                              <span className="field-label">Email</span>
                              <input
                                type="email"
                                className="admin-input"
                                required
                                value={directEmail}
                                onChange={(e) => setDirectEmail(e.target.value)}
                                placeholder="staff@company.com"
                              />
                            </label>
                            <label className="field-stack flex-1">
                              <span className="field-label">Display Name</span>
                              <input
                                type="text"
                                className="admin-input"
                                value={directName}
                                onChange={(e) => setDirectName(e.target.value)}
                                placeholder="Full Name"
                              />
                            </label>
                          </div>
                          <label className="field-stack">
                            <span className="field-label">Role Preset</span>
                            <select
                              className="admin-input"
                              value={directRole}
                              onChange={(e) => {
                                const r = e.target.value as StaffRoleName;
                                setDirectRole(r);
                                setDirectPerms(ROLE_PRESETS[r].permissions);
                              }}
                            >
                              {isSuperAdmin && (
                                <option value="super_admin">Super Admin</option>
                              )}
                              <option value="content_manager">
                                Content &amp; Gateway Manager
                              </option>
                              <option value="catalog_manager">
                                Catalog &amp; Inventory Manager
                              </option>
                              <option value="order_manager">
                                Orders &amp; Finance Manager
                              </option>
                              <option value="viewer">Auditor / Viewer</option>
                            </select>
                          </label>
                          <div className="admin-checkbox-list">
                            {ALL_PERMISSIONS.map((perm) => (
                              <label key={perm.key} className="admin-toggle">
                                <input
                                  type="checkbox"
                                  checked={directPerms.includes(perm.key)}
                                  onChange={() =>
                                    togglePermission(
                                      directPerms,
                                      setDirectPerms,
                                      perm.key
                                    )
                                  }
                                />
                                <span>{perm.label}</span>
                              </label>
                            ))}
                          </div>
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                          >
                            Assign Staff Role
                          </button>
                        </div>
                      </form>
                    </div>

                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <h3>Active Staff Roles</h3>
                      </div>
                      <div className="admin-table-wrap">
                        <table className="admin-table">
                          <thead>
                            <tr>
                              <th>Member</th>
                              <th>UID</th>
                              <th>Role</th>
                              <th>Permissions</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <td>
                                <strong>Store Bootstrap Owner</strong>
                                <div className="admin-cell-sub">
                                  {BOOTSTRAP_ADMIN_EMAIL}
                                </div>
                              </td>
                              <td className="mono">Root Bootstrap</td>
                              <td>Super Admin</td>
                              <td className="mono">All Permissions</td>
                              <td className="admin-cell-sub">Protected</td>
                            </tr>
                            {staffRoles.map((s) => (
                              <tr key={s.id}>
                                <td>
                                  <strong>{s.displayName}</strong>
                                  <div className="admin-cell-sub">{s.email}</div>
                                </td>
                                <td className="mono">{s.uid}</td>
                                <td>{ROLE_PRESETS[s.role]?.label || s.role}</td>
                                <td className="mono">
                                  {s.permissions.join(', ') || 'None'}
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-xs"
                                    onClick={() => revokeStaffRole(s)}
                                  >
                                    Revoke
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <h3>Staff Role Invitations</h3>
                      </div>
                      {invites.length === 0 ? (
                        <p className="workspace-muted">No pending or claimed invites.</p>
                      ) : (
                        <div className="admin-table-wrap">
                          <table className="admin-table">
                            <thead>
                              <tr>
                                <th>Invited Email</th>
                                <th>Role</th>
                                <th>Permissions</th>
                                <th>Status</th>
                                <th>Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {invites.map((inv) => (
                                <tr key={inv.id}>
                                  <td>{inv.email}</td>
                                  <td>
                                    {ROLE_PRESETS[inv.role]?.label || inv.role}
                                  </td>
                                  <td className="mono">
                                    {inv.permissions.join(', ')}
                                  </td>
                                  <td>
                                    <span className={`status-tag status-${inv.status}`}>
                                      {inv.status}
                                    </span>
                                  </td>
                                  <td>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs"
                                      onClick={() => revokeInvite(inv)}
                                    >
                                      Remove
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {pendingConfirm && (
        <>
          <div
            className="drawer-backdrop"
            style={{ zIndex: 110 }}
            onClick={() => !busy && setPendingConfirm(null)}
          />
          <div
            className="confirm-modal"
            style={{ zIndex: 120 }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="admin-confirm-title"
          >
            <h3 id="admin-confirm-title" className="confirm-modal-title">
              {pendingConfirm.title}
            </h3>
            <p className="confirm-modal-desc">{pendingConfirm.description}</p>
            <div className="confirm-modal-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => setPendingConfirm(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => {
                  const action = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  void runAction(action);
                }}
              >
                {busy ? 'Processing...' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
