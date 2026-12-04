import { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { initHeroCanvas } from './webgl/heroCanvas';
import { initSpecsCanvas } from './webgl/specsCanvas';
import {
  db,
  googleSignIn,
  handleFirestoreError,
  initAuth,
  logout,
  OperationType,
} from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StudioLocatorMap } from './components/StudioLocatorMap';
import { WorkspaceHub } from './components/WorkspaceHub';
import { CheckoutModal, CheckoutBagItem } from './components/CheckoutModal';
import { AdminDashboard } from './components/AdminDashboard';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_PAYMENT_SETTINGS,
  DEFAULT_PRODUCTS,
  DEFAULT_SITE_CONTENT,
  FINISH_META,
  FinishId,
  PaymentSettings,
  PermissionKey,
  ProductImageKey,
  resolveProductImage,
  ROLE_PRESETS,
  RoleInviteDoc,
  SiteMainContent,
  StaffRoleDoc,
  StaffRoleName,
  StoreProduct,
} from './types/store';

import heroLaptopImg from './assets/images/samgrove_hero_laptop_1796307318854.jpg';
import showcaseChassisImg from './assets/images/samgrove_showcase_chassis_1796307320155.jpg';
import showcaseDisplayImg from './assets/images/samgrove_showcase_display_1796307323765.jpg';
import showcasePortsImg from './assets/images/samgrove_showcase_ports_1796307321104.jpg';
import thermalCoreImg from './assets/images/samgrove_thermal_core_1796307323112.jpg';

gsap.registerPlugin(ScrollTrigger);

const PERFORMANCE_SPECS = [
  {
    kicker: 'Processor',
    value: 'SAMGROVE S4 Max',
    detail: '16-core 3nm architecture · 4.8 GHz boost · 45 TOPS neural engine',
  },
  {
    kicker: 'Memory (RAM)',
    value: 'Up to 64 GB',
    detail: 'LPDDR5X unified memory at 8533 MT/s for zero-swap workloads',
  },
  {
    kicker: 'Storage',
    value: 'Up to 4 TB SSD',
    detail: 'PCIe Gen 5 NVMe solid-state array reaching 14,200 MB/s read',
  },
  {
    kicker: 'Display Refresh',
    value: '120 Hz OLED',
    detail: '1–120 Hz adaptive ProMotion · 0.2 ms pixel response · 100% DCI-P3',
  },
];

const PORTS_SPECS = [
  { name: '2× Thunderbolt 4 (USB-C)', val: '40 Gbps · Dual 6K output' },
  { name: 'MagCharge Magnetic Power', val: '140W Fast-Charge (50% in 24m)' },
  { name: 'SD Express Card Slot', val: 'UHS-II · 312 MB/s transfer' },
  { name: 'Wireless & Audio', val: 'Wi-Fi 7 · BT 5.4 · 3.5mm Studio' },
];

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [finish, setFinish] = useState<FinishId>('obsidian');
  const [siteContent, setSiteContent] = useState<SiteMainContent>(
    DEFAULT_SITE_CONTENT
  );
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings>(
    DEFAULT_PAYMENT_SETTINGS
  );
  const [catalogProducts, setCatalogProducts] =
    useState<StoreProduct[]>(DEFAULT_PRODUCTS);
  const [selectedModelId, setSelectedModelId] = useState<string>('pro-14');
  const [storage, setStorage] = useState<string>('1 TB NVMe');
  const [activeStage, setActiveStage] = useState<number>(0);
  const [captionBlur, setCaptionBlur] = useState<boolean>(false);
  const [splitPct, setSplitPct] = useState<number>(50);
  const [splitAnimate, setSplitAnimate] = useState<boolean>(false);
  const [bag, setBag] = useState<CheckoutBagItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [checkoutOpen, setCheckoutOpen] = useState<boolean>(false);
  const [adminOpen, setAdminOpen] = useState<boolean>(false);
  const [checkedOut, setCheckedOut] = useState<boolean>(false);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(false);

  const [staffRoleDoc, setStaffRoleDoc] = useState<StaffRoleDoc | null>(null);
  const [pendingInvites, setPendingInvites] = useState<RoleInviteDoc[]>([]);

  const heroCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const heroStageRef = useRef<HTMLDivElement | null>(null);
  const tiltWrapRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const showcaseRef = useRef<HTMLElement | null>(null);
  const frameRefs = useRef<(HTMLElement | null)[]>([]);
  const bentoGridRef = useRef<HTMLDivElement | null>(null);
  const compWrapRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const stageIdxRef = useRef<number>(0);
  const stageTimerRef = useRef<number | null>(null);
  const checkoutTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const onQuotaExceeded = () => {
      setMapsQuotaExceeded(true);
    };
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
    };
  }, []);

  useEffect(() => {
    const unsub = initAuth(
      (authedUser, token) => {
        setUser(authedUser);
        setAccessToken(token);
        setAuthReady(true);
      },
      (existingUser) => {
        setUser(existingUser);
        setAccessToken(null);
        setAuthReady(true);
      }
    );
    return () => unsub();
  }, []);

  // Subscribe to public storefront CMS, Payment Settings, and Active Product Catalog
  useEffect(() => {
    const unsubMain = onSnapshot(
      doc(db, 'site_content', 'main'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setSiteContent({
            ...DEFAULT_SITE_CONTENT,
            ...d,
            showcaseStages: Array.isArray(d.showcaseStages) && d.showcaseStages.length > 0
              ? d.showcaseStages
              : DEFAULT_SITE_CONTENT.showcaseStages,
          });
        }
      },
      () => {
        // Keep defaults if offline or unseeded
      }
    );

    const unsubPayments = onSnapshot(
      doc(db, 'site_content', 'payments'),
      (snap) => {
        if (snap.exists()) {
          setPaymentSettings({
            ...DEFAULT_PAYMENT_SETTINGS,
            ...snap.data(),
          });
        }
      },
      () => {
        // Keep defaults
      }
    );

    const activeProductsQuery = query(
      collection(db, 'products'),
      where('status', '==', 'active')
    );
    const unsubProducts = onSnapshot(
      activeProductsQuery,
      (snap) => {
        if (!snap.empty) {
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
              status: 'active',
              specs: Array.isArray(data.specs) ? data.specs : [],
              storageOptions: Array.isArray(data.storageOptions)
                ? data.storageOptions
                : [{ label: 'Standard', delta: 0, scale: 1 }],
            };
          });
          list.sort((a, b) => a.basePrice - b.basePrice);
          setCatalogProducts(list);
        } else {
          setCatalogProducts(DEFAULT_PRODUCTS);
        }
      },
      () => {
        setCatalogProducts(DEFAULT_PRODUCTS);
      }
    );

    return () => {
      unsubMain();
      unsubPayments();
      unsubProducts();
    };
  }, []);

  // Subscribe to signed-in user's RBAC role and any pending email invites
  useEffect(() => {
    if (!authReady || !user) {
      setStaffRoleDoc(null);
      setPendingInvites([]);
      return;
    }

    const unsubRole = onSnapshot(
      doc(db, 'staff_roles', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setStaffRoleDoc({
            id: snap.id,
            uid: String(data.uid ?? snap.id),
            email: String(data.email ?? ''),
            displayName: String(data.displayName ?? ''),
            role: (data.role as StaffRoleName) || 'viewer',
            permissions: Array.isArray(data.permissions)
              ? (data.permissions as PermissionKey[])
              : [],
            grantedBy: String(data.grantedBy ?? ''),
            inviteId: String(data.inviteId ?? ''),
            updatedAt: data.updatedAt ?? null,
          });
        } else {
          setStaffRoleDoc(null);
        }
      },
      () => {
        setStaffRoleDoc(null);
      }
    );

    const userEmail = (user.email || '').toLowerCase();
    let unsubInvites = () => {};
    if (userEmail && user.emailVerified) {
      const inviteQuery = query(
        collection(db, 'role_invites'),
        where('email', '==', userEmail),
        where('status', '==', 'pending')
      );
      unsubInvites = onSnapshot(
        inviteQuery,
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
              status: 'pending',
              createdBy: String(data.createdBy ?? ''),
              createdAt: data.createdAt ?? null,
            };
          });
          setPendingInvites(list);
        },
        () => {
          setPendingInvites([]);
        }
      );
    }

    return () => {
      unsubRole();
      unsubInvites();
    };
  }, [authReady, user]);

  useEffect(() => {
    const prefersReduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    const cleanupHeroGl = initHeroCanvas(heroCanvasRef.current);
    const cleanupSpecsGl = initSpecsCanvas(specsCanvasRef.current);

    let lenis: InstanceType<typeof Lenis> | null = null;
    let lenisTicker: ((time: number) => void) | null = null;
    if (!prefersReduced) {
      lenis = new Lenis({
        duration: 1.05,
        easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
      });
      lenis.on('scroll', ScrollTrigger.update);
      lenisTicker = (time: number) => {
        lenis?.raf(time * 1000);
      };
      gsap.ticker.add(lenisTicker);
      gsap.ticker.lagSmoothing(0);
    }

    let targetRotX = 0;
    let targetRotY = 0;
    let curRotX = 0;
    let curRotY = 0;
    let velX = 0;
    let velY = 0;
    let tiltTicker: (() => void) | null = null;

    const heroStage = heroStageRef.current;
    const onHeroMove = (e: PointerEvent) => {
      if (!heroStage) return;
      const rect = heroStage.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      targetRotY = nx * 10;
      targetRotX = -ny * 7;
    };
    const onHeroLeave = () => {
      targetRotX = 0;
      targetRotY = 0;
    };

    if (heroStage && tiltWrapRef.current && !prefersReduced) {
      heroStage.addEventListener('pointermove', onHeroMove);
      heroStage.addEventListener('pointerleave', onHeroLeave);
      tiltTicker = () => {
        const ax = (targetRotX - curRotX) * 0.08;
        const ay = (targetRotY - curRotY) * 0.08;
        velX = (velX + ax) * 0.82;
        velY = (velY + ay) * 0.82;
        curRotX += velX;
        curRotY += velY;
        if (tiltWrapRef.current) {
          tiltWrapRef.current.style.transform = `rotateX(${curRotX.toFixed(2)}deg) rotateY(${curRotY.toFixed(2)}deg)`;
        }
        if (shadowRef.current) {
          shadowRef.current.style.transform = `translateX(${(-curRotY * 1.4).toFixed(1)}px) scale(${1 - Math.abs(curRotX) * 0.01})`;
        }
      };
      gsap.ticker.add(tiltTicker);
    }

    const gsapCtx = gsap.context(() => {
      if (prefersReduced) return;

      const frames = frameRefs.current.filter(
        (el): el is HTMLElement => el !== null
      );
      if (showcaseRef.current && frames.length === 4) {
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: showcaseRef.current,
            start: 'top top',
            end: '+=280%',
            pin: true,
            scrub: 0.65,
            onUpdate: (self: { progress: number }) => {
              const t = self.progress * 3.5;
              let nextIdx = 0;
              if (t >= 3.07) nextIdx = 3;
              else if (t >= 2.02) nextIdx = 2;
              else if (t >= 0.97) nextIdx = 1;

              if (nextIdx !== stageIdxRef.current) {
                stageIdxRef.current = nextIdx;
                setCaptionBlur(true);
                if (stageTimerRef.current !== null) {
                  window.clearTimeout(stageTimerRef.current);
                }
                stageTimerRef.current = window.setTimeout(() => {
                  stageTimerRef.current = null;
                  setActiveStage(nextIdx);
                  setCaptionBlur(false);
                }, 100);
              }
            },
          },
        });

        const wipeStarts = [0.25, 1.3, 2.35];
        frames.forEach((frame, i) => {
          if (i === 0) return;
          tl.fromTo(
            frame,
            { clipPath: 'inset(0 0 0 100%)' },
            { clipPath: 'inset(0 0 0 0%)', ease: 'none', duration: 0.8 },
            wipeStarts[i - 1]
          );
        });
        tl.set({}, {}, 3.5);
      }

      if (bentoGridRef.current) {
        gsap.from('.reveal-tile', {
          y: 28,
          scale: 0.97,
          opacity: 0,
          duration: 0.65,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: bentoGridRef.current,
            start: 'top 84%',
            once: true,
          },
        });
      }
    });

    return () => {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
        stageTimerRef.current = null;
      }
      if (checkoutTimerRef.current !== null) {
        window.clearTimeout(checkoutTimerRef.current);
        checkoutTimerRef.current = null;
      }
      cleanupHeroGl();
      cleanupSpecsGl();
      gsapCtx.revert();
      if (tiltTicker) gsap.ticker.remove(tiltTicker);
      if (lenisTicker) gsap.ticker.remove(lenisTicker);
      lenis?.destroy();
      heroStage?.removeEventListener('pointermove', onHeroMove);
      heroStage?.removeEventListener('pointerleave', onHeroLeave);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drawerOpen) {
        setDrawerOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const selectStage = (idx: number) => {
    stageIdxRef.current = idx;
    setCaptionBlur(true);
    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
    }
    stageTimerRef.current = window.setTimeout(() => {
      stageTimerRef.current = null;
      setActiveStage(idx);
      setCaptionBlur(false);
    }, 110);
    frameRefs.current.forEach((frame, i) => {
      if (!frame) return;
      frame.style.clipPath =
        i <= idx ? 'inset(0 0 0 0%)' : 'inset(0 0 0 100%)';
    });
  };

  const updateSplit = (pct: number, animate: boolean) => {
    const clamped = Math.max(0, Math.min(100, pct));
    setSplitAnimate(animate);
    setSplitPct(clamped);
  };

  const handleCompPointerDown = (e: {
    currentTarget: HTMLDivElement;
    pointerId: number;
    clientX: number;
  }) => {
    isDraggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    updateSplit(((e.clientX - rect.left) / rect.width) * 100, false);
  };

  const handleCompPointerMove = (e: {
    currentTarget: HTMLDivElement;
    clientX: number;
  }) => {
    if (!isDraggingRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    updateSplit(((e.clientX - rect.left) / rect.width) * 100, false);
  };

  const handleCompPointerUp = () => {
    isDraggingRef.current = false;
  };

  const cancelPendingCheckout = () => {
    if (checkoutTimerRef.current !== null) {
      window.clearTimeout(checkoutTimerRef.current);
      checkoutTimerRef.current = null;
      setCheckedOut(false);
    }
  };

  const activeModel = useMemo(
    () =>
      catalogProducts.find((m) => m.id === selectedModelId) ??
      catalogProducts.find((m) => m.featured) ??
      catalogProducts[0] ??
      DEFAULT_PRODUCTS[1],
    [catalogProducts, selectedModelId]
  );

  const activeStorageOptions =
    activeModel.storageOptions.length > 0
      ? activeModel.storageOptions
      : [{ label: '1 TB NVMe', delta: 0, scale: 1.0 }];

  const activeStorage =
    activeStorageOptions.find((s) => s.label === storage) ??
    activeStorageOptions[0];
  const configuredPrice = activeModel.basePrice + activeStorage.delta;

  useEffect(() => {
    if (!activeStorageOptions.some((o) => o.label === storage)) {
      setStorage(activeStorageOptions[0].label);
    }
  }, [activeModel.id]);

  const isSuperAdmin = useMemo(() => {
    if (!user || !user.emailVerified) return false;
    return (
      user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL ||
      staffRoleDoc?.role === 'super_admin'
    );
  }, [user, staffRoleDoc]);

  const permissions = useMemo<PermissionKey[]>(() => {
    if (isSuperAdmin) return ROLE_PRESETS.super_admin.permissions;
    return staffRoleDoc?.permissions ?? [];
  }, [isSuperAdmin, staffRoleDoc]);

  const activeRoleLabel = useMemo(() => {
    if (!user) return 'Guest';
    if (user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified) {
      return 'Super Admin';
    }
    if (staffRoleDoc) {
      return ROLE_PRESETS[staffRoleDoc.role]?.label || staffRoleDoc.role;
    }
    return 'Customer';
  }, [user, staffRoleDoc]);

  const hasAdminAccess = isSuperAdmin || permissions.length > 0;

  const handleClaimInvite = async (invite: RoleInviteDoc) => {
    if (!user || !user.email) return;
    await setDoc(doc(db, 'staff_roles', user.uid), {
      uid: user.uid,
      email: user.email.toLowerCase(),
      displayName: (user.displayName || user.email).slice(0, 120),
      role: invite.role,
      permissions: invite.permissions,
      grantedBy: invite.createdBy,
      inviteId: invite.id,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'role_invites', invite.id), {
      status: 'claimed',
      updatedAt: serverTimestamp(),
    });
  };

  const addItemToBag = (
    productId: string,
    modelName: string,
    itemFinish: FinishId,
    specLabel: string,
    itemPrice: number
  ) => {
    cancelPendingCheckout();
    const key = `${productId}-${itemFinish}-${specLabel}`;
    setBag((prev) => {
      const idx = prev.findIndex((item) => item.id === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          id: key,
          productId,
          modelName,
          finish: itemFinish,
          specLabel,
          price: itemPrice,
          qty: 1,
        },
      ];
    });
    setDrawerOpen(true);
  };

  const updateBagQty = (idx: number, delta: number) => {
    cancelPendingCheckout();
    setBag((prev) => {
      const next = [...prev];
      const updatedQty = next[idx].qty + delta;
      if (updatedQty <= 0) {
        next.splice(idx, 1);
      } else {
        next[idx] = { ...next[idx], qty: updatedQty };
      }
      return next;
    });
  };

  const handleSignIn = async () => {
    setIsLoggingIn(true);
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setAccessToken(res.accessToken);
        setAuthReady(true);

        const userPath = `users/${res.user.uid}`;
        const userRef = doc(db, 'users', res.user.uid);
        try {
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: res.user.uid,
              displayName: (res.user.displayName || 'SAMGROVE Member').slice(0, 120),
              email: (res.user.email || 'member@samgrove.io').slice(0, 200),
              preferredFinish: finish,
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(userRef, {
              displayName: (res.user.displayName || 'SAMGROVE Member').slice(0, 120),
              preferredFinish: finish,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, userPath);
        }
      }
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        code !== 'auth/popup-closed-by-user' &&
        code !== 'auth/cancelled-popup-request' &&
        !msg.startsWith('{"error":')
      ) {
        console.error('Sign in failed:', err);
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setAccessToken(null);
  };

  const handleCheckout = async () => {
    if (checkedOut) return;
    if (checkoutTimerRef.current !== null) {
      window.clearTimeout(checkoutTimerRef.current);
    }
    setCheckedOut(true);

    if (user && bag.length > 0) {
      const preordersPath = 'preorders';
      try {
        await Promise.all(
          bag.map((item) =>
            addDoc(collection(db, preordersPath), {
              uid: user.uid,
              customerEmail: (user.email || 'member@samgrove.io').slice(0, 200),
              modelName: item.modelName.slice(0, 64),
              finish: item.finish,
              specLabel: item.specLabel.slice(0, 48),
              qty: Math.max(1, Math.min(20, Math.round(item.qty))),
              totalAmount: item.price * item.qty,
              status: 'reserved',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          )
        );
      } catch (err) {
        setCheckedOut(false);
        handleFirestoreError(err, OperationType.CREATE, preordersPath);
      }
    }

    checkoutTimerRef.current = window.setTimeout(() => {
      checkoutTimerRef.current = null;
      setBag([]);
      setCheckedOut(false);
      setDrawerOpen(false);
    }, 1200);
  };

  const totalQty = bag.reduce((sum, item) => sum + item.qty, 0);
  const totalPrice = bag.reduce((sum, item) => sum + item.price * item.qty, 0);
  const currency = paymentSettings.currencySymbol || '$';
  const resolvedStages =
    siteContent.showcaseStages.length > 0
      ? siteContent.showcaseStages
      : DEFAULT_SITE_CONTENT.showcaseStages;
  const activeShowcaseStage =
    resolvedStages[activeStage] ?? resolvedStages[0];

  return (
    <>
      <div className="grain-overlay" aria-hidden="true" />

      {mapsQuotaExceeded && (
        <div className="gmp-quota-banner" role="status">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="gmp-quota-link"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <header className="site-header" id="site-header">
        <div className="container header-inner">
          <a href="#hero" className="brand-lockup" aria-label="SAMGROVE Home">
            <img
              src="/assets/aistudio/samgrove_favicon_97aebb91.png"
              alt="SAMGROVE S-leaf icon"
              className="brand-mark-img"
              width={26}
              height={26}
              referrerPolicy="no-referrer"
            />
            <span className="brand-wordmark">SAMGROVE</span>
          </a>

          <nav className="header-nav" aria-label="Primary">
            <a href="#showcase" className="nav-link">
              Showcase
            </a>
            <a href="#performance" className="nav-link">
              Performance
            </a>
            <a href="#connectivity" className="nav-link">
              Connectivity
            </a>
            <a href="#compare" className="nav-link">
              Models
            </a>
            <a href="#studios" className="nav-link">
              Studios
            </a>
            <a href="#workspace" className="nav-link">
              Workspace
            </a>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm header-admin-btn"
              onClick={() => setAdminOpen(true)}
            >
              {pendingInvites.length > 0 && !hasAdminAccess
                ? `Admin (${pendingInvites.length})`
                : 'Admin'}
            </button>

            <button
              type="button"
              className="icon-btn theme-toggle"
              id="theme-toggle"
              aria-label="Toggle color theme"
              title="Switch Obsidian or Brushed Silver theme"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            >
              <svg
                id="theme-icon-sun"
                width="18"
                height="18"
                viewBox="0 0 256 256"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="128" cy="128" r="56" stroke="currentColor" strokeWidth="18" />
                <line x1="128" y1="24" x2="128" y2="44" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="128" y1="212" x2="128" y2="232" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="24" y1="128" x2="44" y2="128" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="212" y1="128" x2="232" y2="128" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="54" y1="54" x2="68" y2="68" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="188" y1="188" x2="202" y2="202" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="54" y1="202" x2="68" y2="188" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="188" y1="68" x2="202" y2="54" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
              </svg>
              <svg
                id="theme-icon-moon"
                width="18"
                height="18"
                viewBox="0 0 256 256"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M210.69 158.18A96.78 96.78 0 0 1 192 160 96.11 96.11 0 0 1 96 64a96.78 96.78 0 0 1 1.82-18.69A96.04 96.04 0 1 0 210.69 158.18Z"
                  stroke="currentColor"
                  strokeWidth="18"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <button
              type="button"
              className="icon-btn bag-trigger"
              id="bag-trigger"
              aria-label="Open pre-order bag"
              onClick={() => setDrawerOpen(true)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 256 256"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="32"
                  y="72"
                  width="192"
                  height="144"
                  rx="16"
                  stroke="currentColor"
                  strokeWidth="18"
                />
                <path
                  d="M88 72V64a40 40 0 0 1 80 0v8"
                  stroke="currentColor"
                  strokeWidth="18"
                  strokeLinecap="round"
                />
              </svg>
              <span className="bag-count" id="bag-count">
                {totalQty}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* SECTION 1: Asymmetric Split Hero */}
        <section id="hero" className="hero">
          <canvas
            ref={heroCanvasRef}
            id="hero-gl-canvas"
            className="hero-canvas"
            aria-hidden="true"
          />

          <div className="container hero-grid">
            <div className="hero-copy">
              <div className="hero-meta-line">
                <span>{siteContent.heroMeta1}</span>
                <span aria-hidden="true">·</span>
                <span>{siteContent.heroMeta2}</span>
                <span aria-hidden="true">·</span>
                <span>{siteContent.heroMeta3}</span>
              </div>

              <h1 className="hero-title">{siteContent.heroTitle}</h1>
              <p className="hero-sub">{siteContent.heroSubtitle}</p>

              <div className="hero-actions">
                <a href="#compare" className="btn btn-primary magnetic-btn">
                  {siteContent.heroPrimaryCta}
                </a>
                <a href="#performance" className="btn btn-ghost">
                  {siteContent.heroSecondaryCta}
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 256 256"
                    fill="none"
                    aria-hidden="true"
                  >
                    <line
                      x1="64"
                      y1="64"
                      x2="192"
                      y2="192"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                    />
                    <polyline
                      points="88 192 192 192 192 88"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </a>
              </div>
            </div>

            <div className="hero-stage" ref={heroStageRef} id="hero-stage">
              <div
                className="flask-tilt-wrap"
                ref={tiltWrapRef}
                id="flask-tilt-wrap"
              >
                <img
                  src={heroLaptopImg}
                  alt="SAMGROVE flagship ultra-thin laptop in matte obsidian black and brushed aluminum silver with electric cobalt OLED screen"
                  className="flask-hero-img"
                  id="hero-flask-img"
                  data-finish={finish}
                  referrerPolicy="no-referrer"
                  width={1200}
                  height={900}
                />
              </div>
              <div className="flask-shadow" ref={shadowRef} aria-hidden="true" />

              <div
                className="hero-swatches"
                role="radiogroup"
                aria-label="Select chassis finish"
              >
                {(Object.keys(FINISH_META) as FinishId[]).map((key) => {
                  const meta = FINISH_META[key];
                  const isActive = finish === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      className={`swatch-btn${isActive ? ' is-active' : ''}`}
                      data-finish={key}
                      aria-checked={isActive}
                      aria-label={`${meta.name} finish`}
                      onClick={() => setFinish(key)}
                    >
                      <span
                        className="swatch-dot"
                        style={{ background: meta.dot }}
                      />
                      <span className="swatch-label">{meta.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: Pinned 4-Angle Hardware Showcase */}
        <section id="showcase" ref={showcaseRef} className="showcase-pin">
          <div className="showcase-viewport" id="showcase-viewport">
            <div className="showcase-frames" id="showcase-frames">
              {resolvedStages.map((stage, i) => (
                <figure
                  key={`${stage.imageKey}-${i}`}
                  ref={(el: HTMLElement | null) => {
                    frameRefs.current[i] = el;
                  }}
                  className={`showcase-frame${i === 0 ? ' is-active' : ''}`}
                  data-index={i}
                >
                  <img
                    src={resolveProductImage(stage.imageKey)}
                    alt={stage.alt}
                    className="showcase-img"
                    referrerPolicy="no-referrer"
                  />
                </figure>
              ))}
            </div>

            <div className="showcase-hud">
              <div
                className={`showcase-caption${captionBlur ? ' is-blurring' : ''}`}
                id="showcase-caption"
              >
                <h2 className="caption-title" id="caption-title">
                  {activeShowcaseStage.title}
                </h2>
                <p className="caption-sub" id="caption-sub">
                  {activeShowcaseStage.sub}
                </p>
              </div>

              <div
                className="showcase-dots"
                role="tablist"
                aria-label="Showcase angles"
              >
                {resolvedStages.map((stage, i) => (
                  <button
                    key={`${stage.title}-${i}`}
                    type="button"
                    role="tab"
                    aria-selected={activeStage === i}
                    className={`stage-dot${activeStage === i ? ' is-active' : ''}`}
                    aria-label={`Angle ${i + 1}`}
                    onClick={() => selectStage(i)}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: Performance Specs Grid & Architecture Bento */}
        <section id="performance" className="bento-section">
          <div className="container">
            <div className="section-header-stack">
              <span className="section-kicker">{siteContent.perfKicker}</span>
              <h2 className="section-title">{siteContent.perfTitle}</h2>
              <p className="section-sub">{siteContent.perfSub}</p>
            </div>

            <div className="perf-specs-grid" ref={bentoGridRef}>
              {PERFORMANCE_SPECS.map((spec) => (
                <article key={spec.kicker} className="perf-card reveal-tile">
                  <div>
                    <div className="perf-label">{spec.kicker}</div>
                    <h3 className="perf-value">{spec.value}</h3>
                  </div>
                  <p className="perf-detail">{spec.detail}</p>
                </article>
              ))}
            </div>

            <div className="bento-grid">
              <article className="bento-tile bento-tall reveal-tile">
                <img
                  src={showcaseDisplayImg}
                  alt="SAMGROVE 120 Hz Tandem OLED display showing sharp cobalt and silver visuals"
                  className="bento-img"
                  referrerPolicy="no-referrer"
                />
                <div className="bento-footer">
                  <h3 className="bento-title">120 Hz Tandem OLED</h3>
                  <p className="bento-sub">
                    1,000,000:1 infinite contrast with 0.2 ms adaptive refresh
                  </p>
                </div>
              </article>

              <article className="bento-tile bento-top reveal-tile">
                <img
                  src={showcaseChassisImg}
                  alt="Precision CNC aluminum unibody profile of SAMGROVE laptop"
                  className="bento-img"
                  referrerPolicy="no-referrer"
                />
                <div className="bento-footer">
                  <h3 className="bento-title">All-Day 22h Battery</h3>
                  <p className="bento-sub">
                    99.6 Wh high-density cell inside an 11.4 mm frame
                  </p>
                </div>
              </article>

              <article className="bento-tile bento-bottom reveal-tile">
                <canvas
                  ref={specsCanvasRef}
                  id="specs-gl-canvas"
                  className="specs-canvas"
                  aria-hidden="true"
                />
                <div className="bento-footer bento-footer-specs">
                  <div>
                    <h3 className="bento-title">1.18 kg</h3>
                    <p className="bento-sub">CNC anodized aluminum chassis</p>
                  </div>
                  <span className="spec-badge">3nm S4 Max</span>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* SECTION 4: Ports & Connectivity Showcase */}
        <section id="connectivity" className="thermal-section">
          <div className="container thermal-grid">
            <div
              className="comparison-wrap"
              ref={compWrapRef}
              id="comparison-wrap"
              onPointerDown={handleCompPointerDown}
              onPointerMove={handleCompPointerMove}
              onPointerUp={handleCompPointerUp}
              onPointerCancel={handleCompPointerUp}
            >
              <div className="comparison-layer comparison-hot">
                <img
                  src={thermalCoreImg}
                  alt="SAMGROVE internal vapor chamber cooling assembly and CNC aluminum chassis ribs"
                  className="comparison-img"
                  referrerPolicy="no-referrer"
                />
              </div>

              <div
                className="comparison-layer comparison-cold"
                id="comparison-cold"
                style={{
                  clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
                  transition: splitAnimate
                    ? 'clip-path 380ms var(--ease-out)'
                    : 'none',
                }}
              >
                <img
                  src={showcasePortsImg}
                  alt="SAMGROVE side I/O rail with Thunderbolt 4 ports, MagCharge connector, and SD Express slot"
                  className="comparison-img"
                  referrerPolicy="no-referrer"
                />
              </div>

              <div
                className={`comparison-handle${
                  splitPct <= 2 || splitPct >= 98 ? ' is-edge' : ''
                }`}
                id="comparison-handle"
                role="slider"
                tabIndex={0}
                aria-label="Compare external I/O ports and internal vapor-chamber core"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(splitPct)}
                style={{
                  left: `clamp(22px, ${splitPct}%, calc(100% - 22px))`,
                  transition: splitAnimate
                    ? 'left 380ms var(--ease-out)'
                    : 'none',
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') updateSplit(splitPct - 8, true);
                  if (e.key === 'ArrowRight') updateSplit(splitPct + 8, true);
                }}
              >
                <div className="handle-line" />
                <div className="handle-knob">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 256 256"
                    fill="none"
                    aria-hidden="true"
                  >
                    <polyline
                      points="176 144 208 176 176 208"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <line
                      x1="48"
                      y1="176"
                      x2="208"
                      y2="176"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                    />
                    <polyline
                      points="80 112 48 80 80 48"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <line
                      x1="208"
                      y1="80"
                      x2="48"
                      y2="80"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              </div>
            </div>

            <div className="thermal-copy">
              <span className="section-kicker">{siteContent.connectKicker}</span>
              <h2 className="section-title">{siteContent.connectTitle}</h2>
              <p className="section-sub">{siteContent.connectSub}</p>

              <div
                className="segmented-control"
                role="tablist"
                aria-label="Hardware layer inspection"
              >
                <button
                  type="button"
                  role="tab"
                  className={`seg-btn${splitPct >= 98 ? ' is-active' : ''}`}
                  aria-selected={splitPct >= 98}
                  onClick={() => updateSplit(100, true)}
                >
                  Ports &amp; I/O
                </button>
                <button
                  type="button"
                  role="tab"
                  className={`seg-btn${splitPct <= 2 ? ' is-active' : ''}`}
                  aria-selected={splitPct <= 2}
                  onClick={() => updateSplit(0, true)}
                >
                  Thermal Core
                </button>
              </div>

              <div className="ports-spec-list">
                {PORTS_SPECS.map((port) => (
                  <div key={port.name} className="ports-spec-row">
                    <span className="ports-spec-name">{port.name}</span>
                    <span className="ports-spec-val">{port.val}</span>
                  </div>
                ))}
              </div>

              <div className="thermal-metrics">
                <div className="metric-item">
                  <span className="metric-value">40 Gbps</span>
                  <span className="metric-label">Thunderbolt 4</span>
                </div>
                <div className="metric-item">
                  <span className="metric-value">Wi-Fi 7</span>
                  <span className="metric-label">Tri-band 320 MHz</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5: Dynamic Product Catalog & Comparison */}
        <section id="compare" className="compare-section">
          <div className="container">
            <div className="section-header-stack">
              <span className="section-kicker">{siteContent.compareKicker}</span>
              <h2 className="section-title">{siteContent.compareTitle}</h2>
              <p className="section-sub">{siteContent.compareSub}</p>
            </div>

            <div className="compare-grid">
              {catalogProducts.map((tier) => (
                <article
                  key={tier.id}
                  className={`model-card${tier.featured ? ' is-featured' : ''}`}
                >
                  <div>
                    <div className="model-head">
                      <h3 className="model-name">{tier.name}</h3>
                      <span className="model-price">
                        {currency}
                        {tier.basePrice.toLocaleString()}
                      </span>
                    </div>
                    <p className="model-tagline">{tier.tagline}</p>
                  </div>

                  <div className="model-specs">
                    {tier.specs.map((row, idx) => (
                      <div key={`${row.label}-${idx}`} className="model-spec-row">
                        <span className="model-spec-key">{row.label}</span>
                        <span className="model-spec-val">{row.value}</span>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    className={`btn ${
                      tier.featured ? 'btn-primary' : 'btn-ghost'
                    } btn-full`}
                    disabled={tier.stock <= 0}
                    onClick={() => {
                      setSelectedModelId(tier.id);
                      addItemToBag(
                        tier.id,
                        tier.name,
                        finish,
                        tier.storageOptions[0]?.label ||
                          tier.specs[2]?.value ||
                          'Standard',
                        tier.basePrice
                      );
                    }}
                  >
                    {tier.stock <= 0 ? 'Out of Stock' : 'Add to Bag'}
                  </button>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 6: Interactive Finish & Storage Configurator */}
        <section id="order" className="order-section">
          <div className="container order-grid">
            <div className="order-preview" id="order-preview">
              <div className="order-plinth" aria-hidden="true" />
              <img
                src={resolveProductImage(
                  activeModel.imageKey,
                  activeModel.imageUrl
                )}
                alt={activeModel.name}
                className="order-flask-img"
                id="order-flask-img"
                data-finish={finish}
                referrerPolicy="no-referrer"
                width={1200}
                height={900}
                style={{ transform: `scale(${activeStorage.scale ?? 1})` }}
              />
            </div>

            <div className="order-panel">
              <span className="section-kicker">Custom Configuration</span>
              <h2 className="section-title">{activeModel.name}</h2>
              <p className="order-price" id="order-price">
                {currency}
                {configuredPrice.toLocaleString()}
              </p>

              <div className="config-group">
                <span className="config-label">Model</span>
                <div className="option-row">
                  {catalogProducts.map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      className={`pill-option${
                        activeModel.id === tier.id ? ' is-active' : ''
                      }`}
                      onClick={() => setSelectedModelId(tier.id)}
                    >
                      {tier.name.replace('SAMGROVE ', '')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="config-group">
                <span className="config-label">Anodized Finish</span>
                <div className="option-row" id="order-finish-row">
                  {(Object.keys(FINISH_META) as FinishId[]).map((key) => {
                    const meta = FINISH_META[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`pill-option${
                          finish === key ? ' is-active' : ''
                        }`}
                        onClick={() => setFinish(key)}
                      >
                        <span
                          className="dot"
                          style={{ background: meta.dot }}
                        />
                        {meta.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="config-group">
                <span className="config-label">Configuration / Storage</span>
                <div className="option-row" id="order-size-row">
                  {activeStorageOptions.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      className={`pill-option${
                        activeStorage.label === opt.label ? ' is-active' : ''
                      }`}
                      onClick={() => setStorage(opt.label)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="spec-list">
                {activeModel.specs.slice(0, 3).map((row, idx) => (
                  <div key={`${row.label}-${idx}`} className="spec-row">
                    <span className="spec-key">{row.label}</span>
                    <span className="spec-val">{row.value}</span>
                  </div>
                ))}
              </div>

              <button
                type="button"
                className="btn btn-primary btn-full magnetic-btn"
                id="add-to-bag-btn"
                disabled={activeModel.stock <= 0}
                onClick={() =>
                  addItemToBag(
                    activeModel.id,
                    activeModel.name,
                    finish,
                    activeStorage.label,
                    configuredPrice
                  )
                }
              >
                <span className="btn-label" id="add-to-bag-label">
                  {activeModel.stock <= 0
                    ? 'Currently Out of Stock'
                    : `Add to Bag — ${currency}${configuredPrice.toLocaleString()}`}
                </span>
              </button>
            </div>
          </div>
        </section>

        <ErrorBoundary>
          <StudioLocatorMap theme={theme} />
        </ErrorBoundary>

        <ErrorBoundary>
          <WorkspaceHub
            user={user}
            accessToken={accessToken}
            authReady={authReady}
            isLoggingIn={isLoggingIn}
            activeModelName={activeModel.name}
            activeFinishLabel={FINISH_META[finish].name}
            activeStorageLabel={activeStorage.label}
            activePrice={configuredPrice}
            currencySymbol={currency}
            hasAdminAccess={hasAdminAccess}
            activeRoleLabel={activeRoleLabel}
            pendingInviteCount={pendingInvites.length}
            onOpenAdmin={() => setAdminOpen(true)}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
          />
        </ErrorBoundary>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <a href="#hero" className="footer-logo-link" aria-label="SAMGROVE Home">
            <img
              src={
                theme === 'dark'
                  ? '/assets/aistudio/SAMGROVE_Footer_Credit_Logo_2400px_edb97abf.png'
                  : '/assets/aistudio/samgrove_logo_whiteBG_5fe220cb.png'
              }
              alt="SAMGROVE — Building Technology That Grows"
              className="footer-logo-img"
              referrerPolicy="no-referrer"
            />
          </a>
          <span className="footer-tag">{siteContent.footerTagline}</span>
          <span className="footer-copy">{siteContent.footerCopyright}</span>
        </div>
      </footer>

      {/* Slide-Over Shopping & Pre-Order Bag Drawer */}
      <div
        className="drawer-backdrop"
        id="drawer-backdrop"
        hidden={!drawerOpen}
        onClick={() => setDrawerOpen(false)}
      />
      <aside
        className="bag-drawer"
        id="bag-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        hidden={!drawerOpen}
      >
        <div className="drawer-header">
          <h2 id="drawer-title" className="drawer-title">
            Shopping Bag
          </h2>
          <button
            type="button"
            className="icon-btn"
            id="drawer-close"
            aria-label="Close bag"
            onClick={() => setDrawerOpen(false)}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 256 256"
              fill="none"
              aria-hidden="true"
            >
              <line
                x1="200"
                y1="56"
                x2="56"
                y2="200"
                stroke="currentColor"
                strokeWidth="20"
                strokeLinecap="round"
              />
              <line
                x1="200"
                y1="200"
                x2="56"
                y2="56"
                stroke="currentColor"
                strokeWidth="20"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="drawer-body" id="drawer-body">
          <div className="drawer-empty" id="drawer-empty" hidden={bag.length > 0}>
            <div className="drawer-brand-banner">
              <img
                src={
                  theme === 'dark'
                    ? '/assets/aistudio/Gemini_Generated_Image_2t5mjw2t5mjw2t5m_409357a1.jpg'
                    : '/assets/aistudio/samgrove_logo_whiteBG_5fe220cb.png'
                }
                alt="SAMGROVE — Building Technology That Grows"
                referrerPolicy="no-referrer"
              />
            </div>
            <p>Your bag is empty.</p>
            <a
              href="#compare"
              className="btn btn-primary btn-sm"
              id="drawer-empty-cta"
              onClick={() => setDrawerOpen(false)}
            >
              Browse Models
            </a>
          </div>

          <div className="drawer-items" id="drawer-items" hidden={bag.length === 0}>
            {bag.map((item, idx) => (
              <div key={item.id} className="bag-item">
                <img
                  src={heroLaptopImg}
                  alt={item.modelName}
                  className="bag-item-thumb"
                  data-finish={item.finish}
                  referrerPolicy="no-referrer"
                />
                <div className="bag-item-info">
                  <div className="bag-item-name">{item.modelName}</div>
                  <div className="bag-item-meta">
                    {FINISH_META[item.finish].name} · {item.specLabel} ·{' '}
                    {currency}
                    {item.price.toLocaleString()}
                  </div>
                  <div className="bag-qty-row">
                    <button
                      type="button"
                      className="qty-btn"
                      aria-label="Decrease quantity"
                      onClick={() => updateBagQty(idx, -1)}
                    >
                      -
                    </button>
                    <span className="bag-qty">{item.qty}</span>
                    <button
                      type="button"
                      className="qty-btn"
                      aria-label="Increase quantity"
                      onClick={() => updateBagQty(idx, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="drawer-footer" id="drawer-footer" hidden={bag.length === 0}>
          <div className="drawer-total-row">
            <span>Subtotal</span>
            <span className="drawer-total" id="drawer-total">
              {currency}
              {totalPrice.toLocaleString()}
            </span>
          </div>
          <div className="drawer-footer-actions">
            <button
              type="button"
              className="btn btn-primary btn-full"
              id="checkout-btn"
              onClick={() => {
                setDrawerOpen(false);
                setCheckoutOpen(true);
              }}
            >
              Proceed to Checkout
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-full"
              disabled={checkedOut}
              onClick={handleCheckout}
            >
              {checkedOut ? 'Pre-Order Reserved' : 'Save Quick Pre-Order Only'}
            </button>
          </div>
        </div>
      </aside>

      <ErrorBoundary>
        <CheckoutModal
          open={checkoutOpen}
          user={user}
          isLoggingIn={isLoggingIn}
          bag={bag}
          paymentSettings={paymentSettings}
          onSignIn={handleSignIn}
          onClose={() => setCheckoutOpen(false)}
          onOrderCompleted={() => setBag([])}
        />
      </ErrorBoundary>

      <ErrorBoundary>
        <AdminDashboard
          open={adminOpen}
          user={user}
          isLoggingIn={isLoggingIn}
          isSuperAdmin={isSuperAdmin}
          permissions={permissions}
          activeRoleLabel={activeRoleLabel}
          pendingInvites={pendingInvites}
          siteContent={siteContent}
          paymentSettings={paymentSettings}
          publicProducts={catalogProducts}
          onClaimInvite={handleClaimInvite}
          onSignIn={handleSignIn}
          onClose={() => setAdminOpen(false)}
        />
      </ErrorBoundary>
    </>
  );
}
