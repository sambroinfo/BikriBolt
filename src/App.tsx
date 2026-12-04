import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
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

import heroLaptopImg from './assets/images/samgrove_hero_laptop_1796307318854.jpg';
import showcaseChassisImg from './assets/images/samgrove_showcase_chassis_1796307320155.jpg';
import showcaseDisplayImg from './assets/images/samgrove_showcase_display_1796307323765.jpg';
import showcasePortsImg from './assets/images/samgrove_showcase_ports_1796307321104.jpg';
import showcasePortableImg from './assets/images/samgrove_showcase_portable_1796307321729.jpg';
import thermalCoreImg from './assets/images/samgrove_thermal_core_1796307323112.jpg';

gsap.registerPlugin(ScrollTrigger);

type FinishId = 'obsidian' | 'silver' | 'cobalt';
type ModelId = 'air-14' | 'pro-14' | 'studio-16';
type StorageLabel = '1 TB NVMe' | '2 TB NVMe' | '4 TB NVMe';

interface BagItem {
  id: string;
  modelName: string;
  finish: FinishId;
  specLabel: string;
  price: number;
  qty: number;
}

const FINISH_META: Record<FinishId, { name: string; dot: string }> = {
  obsidian: { name: 'Obsidian Black', dot: '#11141B' },
  silver: { name: 'Brushed Silver', dot: '#C5CDD9' },
  cobalt: { name: 'Cobalt Slate', dot: '#2563EB' },
};

const STORAGE_OPTIONS: {
  label: StorageLabel;
  delta: number;
  scale: number;
}[] = [
  { label: '1 TB NVMe', delta: 0, scale: 0.96 },
  { label: '2 TB NVMe', delta: 250, scale: 1.0 },
  { label: '4 TB NVMe', delta: 650, scale: 1.04 },
];

const SHOWCASE_STAGES = [
  {
    src: showcaseChassisImg,
    alt: 'SAMGROVE laptop milled from matte obsidian black and brushed silver aluminum resting on honed slate',
    title: 'CNC Obsidian Unibody',
    sub: '11.4 mm aerospace-grade aluminum milled from a single billet',
  },
  {
    src: showcaseDisplayImg,
    alt: 'SAMGROVE ultra-thin laptop open on a dark anodized desk displaying crisp cobalt and silver visuals',
    title: '120 Hz Tandem OLED',
    sub: '3.4K edge-to-edge luminance with 1600 nits peak clarity',
  },
  {
    src: showcasePortsImg,
    alt: 'Macro close-up of SAMGROVE side chassis with Thunderbolt 4 ports, MagCharge, and SD Express slot',
    title: 'Precision-Milled I/O',
    sub: 'Dual Thunderbolt 4, MagCharge 140W, and full-speed UHS-II SD Express',
  },
  {
    src: showcasePortableImg,
    alt: 'Closed brushed aluminum and matte obsidian SAMGROVE laptop resting beside a dark travel sleeve',
    title: '22-Hour Endurance',
    sub: '1.18 kg featherweight chassis built to cross time zones without a charger',
  },
];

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

const MODEL_TIERS: {
  id: ModelId;
  name: string;
  basePrice: number;
  tagline: string;
  featured?: boolean;
  specs: { label: string; value: string }[];
}[] = [
  {
    id: 'air-14',
    name: 'SAMGROVE Air 14',
    basePrice: 1399,
    tagline: 'Ultra-thin everyday mobility with fanless acoustic silence.',
    specs: [
      { label: 'Processor', value: 'S4 10-Core · 3nm' },
      { label: 'Memory', value: '16 GB LPDDR5X' },
      { label: 'Storage', value: '512 GB PCIe Gen 5' },
      { label: 'Display', value: '14.2" 120 Hz OLED' },
      { label: 'Battery', value: 'Up to 22 hours' },
      { label: 'Thickness', value: '10.9 mm · 1.12 kg' },
    ],
  },
  {
    id: 'pro-14',
    name: 'SAMGROVE Pro 14',
    basePrice: 1999,
    tagline: 'Balanced flagship power with vapor-chamber sustained speed.',
    featured: true,
    specs: [
      { label: 'Processor', value: 'S4 Pro 14-Core' },
      { label: 'Memory', value: '32 GB LPDDR5X' },
      { label: 'Storage', value: '1 TB PCIe Gen 5' },
      { label: 'Display', value: '14.2" 120 Hz Tandem OLED' },
      { label: 'Battery', value: 'Up to 20 hours' },
      { label: 'Thickness', value: '11.4 mm · 1.18 kg' },
    ],
  },
  {
    id: 'studio-16',
    name: 'SAMGROVE Studio 16',
    basePrice: 2699,
    tagline: 'Workstation-grade neural compute and expansive 16-inch canvas.',
    specs: [
      { label: 'Processor', value: 'S4 Max 16-Core' },
      { label: 'Memory', value: '64 GB LPDDR5X' },
      { label: 'Storage', value: '2 TB PCIe Gen 5' },
      { label: 'Display', value: '16.0" 120 Hz Tandem OLED' },
      { label: 'Battery', value: 'Up to 18 hours' },
      { label: 'Thickness', value: '12.6 mm · 1.48 kg' },
    ],
  },
];

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [finish, setFinish] = useState<FinishId>('obsidian');
  const [selectedModelId, setSelectedModelId] = useState<ModelId>('pro-14');
  const [storage, setStorage] = useState<StorageLabel>('1 TB NVMe');
  const [activeStage, setActiveStage] = useState<number>(0);
  const [captionBlur, setCaptionBlur] = useState<boolean>(false);
  const [splitPct, setSplitPct] = useState<number>(50);
  const [splitAnimate, setSplitAnimate] = useState<boolean>(false);
  const [bag, setBag] = useState<BagItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [checkedOut, setCheckedOut] = useState<boolean>(false);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(false);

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

  const activeModel =
    MODEL_TIERS.find((m) => m.id === selectedModelId) ?? MODEL_TIERS[1];
  const activeStorage =
    STORAGE_OPTIONS.find((s) => s.label === storage) ?? STORAGE_OPTIONS[0];
  const configuredPrice = activeModel.basePrice + activeStorage.delta;

  const addItemToBag = (
    modelName: string,
    itemFinish: FinishId,
    specLabel: string,
    itemPrice: number
  ) => {
    cancelPendingCheckout();
    const key = `${modelName}-${itemFinish}-${specLabel}`;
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
                <span>11.4 mm Unibody</span>
                <span aria-hidden="true">·</span>
                <span>22-Hour Battery</span>
                <span aria-hidden="true">·</span>
                <span>S4 Max Silicon</span>
              </div>

              <h1 className="hero-title">Precision beyond thin.</h1>
              <p className="hero-sub">
                Milled from matte obsidian aluminum and brushed silver alloy,
                SAMGROVE delivers next-generation neural processing power and
                all-day battery endurance in an ultra-thin 1.18 kg silhouette.
              </p>

              <div className="hero-actions">
                <a href="#compare" className="btn btn-primary magnetic-btn">
                  Pre-Order Now
                </a>
                <a href="#performance" className="btn btn-ghost">
                  Explore Specs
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
              {SHOWCASE_STAGES.map((stage, i) => (
                <figure
                  key={stage.title}
                  ref={(el: HTMLElement | null) => {
                    frameRefs.current[i] = el;
                  }}
                  className={`showcase-frame${i === 0 ? ' is-active' : ''}`}
                  data-index={i}
                >
                  <img
                    src={stage.src}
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
                  {SHOWCASE_STAGES[activeStage].title}
                </h2>
                <p className="caption-sub" id="caption-sub">
                  {SHOWCASE_STAGES[activeStage].sub}
                </p>
              </div>

              <div
                className="showcase-dots"
                role="tablist"
                aria-label="Showcase angles"
              >
                {SHOWCASE_STAGES.map((stage, i) => (
                  <button
                    key={stage.title}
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
              <span className="section-kicker">Performance Architecture</span>
              <h2 className="section-title">Next-gen processing power.</h2>
              <p className="section-sub">
                Built around 3nm neural silicon, unified high-bandwidth memory,
                and an ultra-fast 120 Hz Tandem OLED panel engineered for
                sustained pro workloads.
              </p>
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
              <span className="section-kicker">Ports & Connectivity</span>
              <h2 className="section-title">No dongles required.</h2>
              <p className="section-sub">
                Precision-milled side I/O pairs dual 40 Gbps Thunderbolt 4 ports
                with magnetic 140W charging, full-speed SD Express, and Wi-Fi 7
                wireless bandwidth.
              </p>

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

        {/* SECTION 5: Model Comparison & Pre-Order Tiers */}
        <section id="compare" className="compare-section">
          <div className="container">
            <div className="section-header-stack">
              <span className="section-kicker">Lineup Comparison</span>
              <h2 className="section-title">Choose your SAMGROVE.</h2>
              <p className="section-sub">
                Three precision configurations engineered for mobile creators,
                software architects, and studio workloads.
              </p>
            </div>

            <div className="compare-grid">
              {MODEL_TIERS.map((tier) => (
                <article
                  key={tier.id}
                  className={`model-card${tier.featured ? ' is-featured' : ''}`}
                >
                  <div>
                    <div className="model-head">
                      <h3 className="model-name">{tier.name}</h3>
                      <span className="model-price">
                        ${tier.basePrice.toLocaleString()}
                      </span>
                    </div>
                    <p className="model-tagline">{tier.tagline}</p>
                  </div>

                  <div className="model-specs">
                    {tier.specs.map((row) => (
                      <div key={row.label} className="model-spec-row">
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
                    onClick={() => {
                      setSelectedModelId(tier.id);
                      addItemToBag(
                        tier.name,
                        finish,
                        tier.specs[2].value,
                        tier.basePrice
                      );
                    }}
                  >
                    Pre-Order Now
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
                src={heroLaptopImg}
                alt="Configured SAMGROVE ultra-thin laptop preview"
                className="order-flask-img"
                id="order-flask-img"
                data-finish={finish}
                referrerPolicy="no-referrer"
                width={1200}
                height={900}
                style={{ transform: `scale(${activeStorage.scale})` }}
              />
            </div>

            <div className="order-panel">
              <span className="section-kicker">Custom Configuration</span>
              <h2 className="section-title">{activeModel.name}</h2>
              <p className="order-price" id="order-price">
                ${configuredPrice.toLocaleString()}
              </p>

              <div className="config-group">
                <span className="config-label">Model</span>
                <div className="option-row">
                  {MODEL_TIERS.map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      className={`pill-option${
                        selectedModelId === tier.id ? ' is-active' : ''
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
                <span className="config-label">PCIe Gen 5 Storage</span>
                <div className="option-row" id="order-size-row">
                  {STORAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      className={`pill-option${
                        storage === opt.label ? ' is-active' : ''
                      }`}
                      onClick={() => setStorage(opt.label)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="spec-list">
                <div className="spec-row">
                  <span className="spec-key">Architecture</span>
                  <span className="spec-val">{activeModel.specs[0].value}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">Unified Memory</span>
                  <span className="spec-val">{activeModel.specs[1].value}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">Display &amp; Endurance</span>
                  <span className="spec-val">
                    120 Hz OLED · {activeModel.specs[4].value}
                  </span>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary btn-full magnetic-btn"
                id="add-to-bag-btn"
                onClick={() =>
                  addItemToBag(
                    activeModel.name,
                    finish,
                    storage,
                    configuredPrice
                  )
                }
              >
                <span className="btn-label" id="add-to-bag-label">
                  Pre-Order Now — ${configuredPrice.toLocaleString()}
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
            activeStorageLabel={storage}
            activePrice={configuredPrice}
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
          <span className="footer-tag">
            Matte Obsidian · Brushed Aluminum · Electric Cobalt
          </span>
          <span className="footer-copy">© 2026 SAMGROVE Hardware</span>
        </div>
      </footer>

      {/* Slide-Over Pre-Order Bag Drawer */}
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
            Pre-Order Bag
          </h2>
          <button
            type="button"
            className="icon-btn"
            id="drawer-close"
            aria-label="Close pre-order bag"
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
            <p>Your pre-order bag is empty.</p>
            <a
              href="#compare"
              className="btn btn-primary btn-sm"
              id="drawer-empty-cta"
              onClick={() => setDrawerOpen(false)}
            >
              Compare Models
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
                    {FINISH_META[item.finish].name} · {item.specLabel} · $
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
            <span>Total</span>
            <span className="drawer-total" id="drawer-total">
              ${totalPrice.toLocaleString()}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-full"
            id="checkout-btn"
            disabled={checkedOut}
            onClick={handleCheckout}
          >
            {checkedOut ? 'Pre-Order Reserved' : 'Confirm Pre-Order'}
          </button>
        </div>
      </aside>
    </>
  );
}
