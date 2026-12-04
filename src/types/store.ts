import heroLaptopImg from '../assets/images/samgrove_hero_laptop_1796307318854.jpg';
import showcaseChassisImg from '../assets/images/samgrove_showcase_chassis_1796307320155.jpg';
import showcaseDisplayImg from '../assets/images/samgrove_showcase_display_1796307323765.jpg';
import showcasePortsImg from '../assets/images/samgrove_showcase_ports_1796307321104.jpg';
import showcasePortableImg from '../assets/images/samgrove_showcase_portable_1796307321729.jpg';
import thermalCoreImg from '../assets/images/samgrove_thermal_core_1796307323112.jpg';

export const BOOTSTRAP_ADMIN_EMAIL = 'srtechcommunication@gmail.com';

export type FinishId = 'obsidian' | 'silver' | 'cobalt';

export type ProductImageKey =
  | 'hero-laptop'
  | 'chassis'
  | 'display'
  | 'ports'
  | 'portable'
  | 'thermal'
  | 'custom';

export const PRODUCT_IMAGE_PRESETS: Record<
  Exclude<ProductImageKey, 'custom'>,
  { label: string; src: string }
> = {
  'hero-laptop': { label: 'Flagship Studio Angle', src: heroLaptopImg },
  chassis: { label: 'CNC Obsidian Unibody', src: showcaseChassisImg },
  display: { label: 'Tandem OLED Display', src: showcaseDisplayImg },
  ports: { label: 'Precision I/O Rail', src: showcasePortsImg },
  portable: { label: 'Travel Sleeve Profile', src: showcasePortableImg },
  thermal: { label: 'Vapor Chamber Core', src: thermalCoreImg },
};

export function sanitizeSafeImageUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/assets/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function resolveProductImage(
  imageKey: ProductImageKey,
  imageUrl?: string
): string {
  if (imageKey === 'custom' && imageUrl) {
    const safe = sanitizeSafeImageUrl(imageUrl);
    if (safe) return safe;
  }
  if (imageKey !== 'custom' && PRODUCT_IMAGE_PRESETS[imageKey]) {
    return PRODUCT_IMAGE_PRESETS[imageKey].src;
  }
  return heroLaptopImg;
}

export const FINISH_META: Record<FinishId, { name: string; dot: string }> = {
  obsidian: { name: 'Obsidian Black', dot: '#11141B' },
  silver: { name: 'Brushed Silver', dot: '#C5CDD9' },
  cobalt: { name: 'Cobalt Slate', dot: '#2563EB' },
};

export interface ShowcaseStageCMS {
  title: string;
  sub: string;
  imageKey: Exclude<ProductImageKey, 'custom'>;
  alt: string;
}

export interface SiteMainContent {
  heroMeta1: string;
  heroMeta2: string;
  heroMeta3: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  perfKicker: string;
  perfTitle: string;
  perfSub: string;
  connectKicker: string;
  connectTitle: string;
  connectSub: string;
  compareKicker: string;
  compareTitle: string;
  compareSub: string;
  showcaseStages: ShowcaseStageCMS[];
  footerTagline: string;
  footerCopyright: string;
}

export const DEFAULT_SITE_CONTENT: SiteMainContent = {
  heroMeta1: '11.4 mm Unibody',
  heroMeta2: '22-Hour Battery',
  heroMeta3: 'S4 Max Silicon',
  heroTitle: 'Precision beyond thin.',
  heroSubtitle:
    'Milled from matte obsidian aluminum and brushed silver alloy, SAMGROVE delivers next-generation neural processing power and all-day battery endurance in an ultra-thin 1.18 kg silhouette.',
  heroPrimaryCta: 'Pre-Order Now',
  heroSecondaryCta: 'Explore Specs',
  perfKicker: 'Performance Architecture',
  perfTitle: 'Next-gen processing power.',
  perfSub:
    'Built around 3nm neural silicon, unified high-bandwidth memory, and an ultra-fast 120 Hz Tandem OLED panel engineered for sustained pro workloads.',
  connectKicker: 'Ports & Connectivity',
  connectTitle: 'No dongles required.',
  connectSub:
    'Precision-milled side I/O pairs dual 40 Gbps Thunderbolt 4 ports with magnetic 140W charging, full-speed SD Express, and Wi-Fi 7 wireless bandwidth.',
  compareKicker: 'Lineup Comparison',
  compareTitle: 'Choose your SAMGROVE.',
  compareSub:
    'Precision hardware configurations engineered for mobile creators, software architects, and studio workloads.',
  showcaseStages: [
    {
      imageKey: 'chassis',
      alt: 'SAMGROVE laptop milled from matte obsidian black and brushed silver aluminum resting on honed slate',
      title: 'CNC Obsidian Unibody',
      sub: '11.4 mm aerospace-grade aluminum milled from a single billet',
    },
    {
      imageKey: 'display',
      alt: 'SAMGROVE ultra-thin laptop open on a dark anodized desk displaying crisp cobalt and silver visuals',
      title: '120 Hz Tandem OLED',
      sub: '3.4K edge-to-edge luminance with 1600 nits peak clarity',
    },
    {
      imageKey: 'ports',
      alt: 'Macro close-up of SAMGROVE side chassis with Thunderbolt 4 ports, MagCharge, and SD Express slot',
      title: 'Precision-Milled I/O',
      sub: 'Dual Thunderbolt 4, MagCharge 140W, and full-speed UHS-II SD Express',
    },
    {
      imageKey: 'portable',
      alt: 'Closed brushed aluminum and matte obsidian SAMGROVE laptop resting beside a dark travel sleeve',
      title: '22-Hour Endurance',
      sub: '1.18 kg featherweight chassis built to cross time zones without a charger',
    },
  ],
  footerTagline: 'Matte Obsidian · Brushed Aluminum · Electric Cobalt',
  footerCopyright: '© 2026 SAMGROVE Hardware',
};

export interface PaymentSettings {
  currencySymbol: string;
  shippingFee: number;
  cardGatewayEnabled: boolean;
  cardGatewayLabel: string;
  cardGatewayNote: string;
  bankEnabled: boolean;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankRoutingCode: string;
  bankNote: string;
  paypalEnabled: boolean;
  paypalEmail: string;
  paypalNote: string;
  bkashEnabled: boolean;
  bkashNumber: string;
  bkashAccountType: string;
  bkashNote: string;
  nagadEnabled: boolean;
  nagadNumber: string;
  nagadAccountType: string;
  nagadNote: string;
  codEnabled: boolean;
  codNote: string;
}

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  currencySymbol: '$',
  shippingFee: 0,
  cardGatewayEnabled: true,
  cardGatewayLabel: 'Card / Payment Gateway',
  cardGatewayNote:
    'Instant tokenized authorization via Visa, Mastercard, or American Express. Only last 4 digits & reference are stored.',
  bankEnabled: true,
  bankName: 'SAMGROVE Commercial Bank',
  bankAccountName: 'SAMGROVE Hardware Ltd.',
  bankAccountNumber: '1049-8820-4410-92',
  bankRoutingCode: 'SWIFT: SGRVUS33 · Routing: 021000021',
  bankNote:
    'Include your Order # in the wire or bank deposit memo and submit the deposit slip reference below.',
  paypalEnabled: true,
  paypalEmail: 'payments@samgrove-hardware.example',
  paypalNote:
    'Send the exact order total via PayPal Goods & Services and paste your PayPal Transaction ID.',
  bkashEnabled: true,
  bkashNumber: '01700-000140',
  bkashAccountType: 'Merchant (Payment)',
  bkashNote:
    'Open bKash App → Make Payment (or dial *247#) to the merchant number above and enter the TrxID.',
  nagadEnabled: true,
  nagadNumber: '01800-000140',
  nagadAccountType: 'Merchant (Payment)',
  nagadNote:
    'Open Nagad App → Merchant Pay (or dial *167#) to the number above and enter your Nagad TrxID.',
  codEnabled: true,
  codNote:
    'Pay via cash or mobile terminal upon insured courier hand-delivery.',
};

export interface ProductSpecRow {
  label: string;
  value: string;
}

export interface ProductStorageOption {
  label: string;
  delta: number;
  scale?: number;
}

export interface StoreProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  tagline: string;
  basePrice: number;
  stock: number;
  imageKey: ProductImageKey;
  imageUrl: string;
  featured: boolean;
  status: 'active' | 'draft' | 'archived';
  specs: ProductSpecRow[];
  storageOptions: ProductStorageOption[];
}

export const DEFAULT_PRODUCTS: StoreProduct[] = [
  {
    id: 'air-14',
    sku: 'SG-AIR-14',
    name: 'SAMGROVE Air 14',
    category: 'Ultrabook',
    tagline: 'Ultra-thin everyday mobility with fanless acoustic silence.',
    basePrice: 1399,
    stock: 24,
    imageKey: 'portable',
    imageUrl: '',
    featured: false,
    status: 'active',
    specs: [
      { label: 'Processor', value: 'S4 10-Core · 3nm' },
      { label: 'Memory', value: '16 GB LPDDR5X' },
      { label: 'Storage', value: '512 GB PCIe Gen 5' },
      { label: 'Display', value: '14.2" 120 Hz OLED' },
      { label: 'Battery', value: 'Up to 22 hours' },
      { label: 'Thickness', value: '10.9 mm · 1.12 kg' },
    ],
    storageOptions: [
      { label: '512 GB NVMe', delta: 0, scale: 0.96 },
      { label: '1 TB NVMe', delta: 200, scale: 1.0 },
      { label: '2 TB NVMe', delta: 450, scale: 1.04 },
    ],
  },
  {
    id: 'pro-14',
    sku: 'SG-PRO-14',
    name: 'SAMGROVE Pro 14',
    category: 'Flagship',
    tagline: 'Balanced flagship power with vapor-chamber sustained speed.',
    basePrice: 1999,
    stock: 18,
    imageKey: 'hero-laptop',
    imageUrl: '',
    featured: true,
    status: 'active',
    specs: [
      { label: 'Processor', value: 'S4 Pro 14-Core' },
      { label: 'Memory', value: '32 GB LPDDR5X' },
      { label: 'Storage', value: '1 TB PCIe Gen 5' },
      { label: 'Display', value: '14.2" 120 Hz Tandem OLED' },
      { label: 'Battery', value: 'Up to 20 hours' },
      { label: 'Thickness', value: '11.4 mm · 1.18 kg' },
    ],
    storageOptions: [
      { label: '1 TB NVMe', delta: 0, scale: 0.96 },
      { label: '2 TB NVMe', delta: 250, scale: 1.0 },
      { label: '4 TB NVMe', delta: 650, scale: 1.04 },
    ],
  },
  {
    id: 'studio-16',
    sku: 'SG-STU-16',
    name: 'SAMGROVE Studio 16',
    category: 'Workstation',
    tagline:
      'Workstation-grade neural compute and expansive 16-inch canvas.',
    basePrice: 2699,
    stock: 11,
    imageKey: 'display',
    imageUrl: '',
    featured: false,
    status: 'active',
    specs: [
      { label: 'Processor', value: 'S4 Max 16-Core' },
      { label: 'Memory', value: '64 GB LPDDR5X' },
      { label: 'Storage', value: '2 TB PCIe Gen 5' },
      { label: 'Display', value: '16.0" 120 Hz Tandem OLED' },
      { label: 'Battery', value: 'Up to 18 hours' },
      { label: 'Thickness', value: '12.6 mm · 1.48 kg' },
    ],
    storageOptions: [
      { label: '2 TB NVMe', delta: 0, scale: 0.96 },
      { label: '4 TB NVMe', delta: 450, scale: 1.0 },
      { label: '8 TB NVMe', delta: 950, scale: 1.04 },
    ],
  },
];

export type PaymentMethodId =
  | 'card_gateway'
  | 'bank_transfer'
  | 'paypal'
  | 'bkash'
  | 'nagad'
  | 'cod';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodId, string> = {
  card_gateway: 'Card Gateway',
  bank_transfer: 'Bank Transfer',
  paypal: 'PayPal',
  bkash: 'bKash',
  nagad: 'Nagad',
  cod: 'Cash on Delivery',
};

export type PaymentStatus =
  | 'pending'
  | 'submitted'
  | 'verified'
  | 'failed'
  | 'refunded';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface OrderLineItem {
  productId: string;
  name: string;
  finish: FinishId;
  specLabel: string;
  unitPrice: number;
  qty: number;
}

export interface OrderPaymentDetails {
  referenceId?: string;
  senderAccount?: string;
  bankName?: string;
  cardBrand?: string;
  cardLast4?: string;
  notes?: string;
}

export interface StoreOrder {
  id: string;
  uid: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: string;
  city: string;
  postalCode: string;
  items: OrderLineItem[];
  subtotal: number;
  shippingFee: number;
  totalAmount: number;
  paymentMethod: PaymentMethodId;
  paymentDetails: OrderPaymentDetails;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  createdAt?: { seconds: number } | null;
  updatedAt?: { seconds: number } | null;
}

export type PermissionKey =
  | 'content.write'
  | 'products.write'
  | 'orders.read'
  | 'orders.write'
  | 'payments.verify'
  | 'roles.manage';

export const ALL_PERMISSIONS: {
  key: PermissionKey;
  label: string;
  desc: string;
}[] = [
  {
    key: 'content.write',
    label: 'Frontend CMS & Gateways',
    desc: 'Edit storefront copy, showcase slides, and payment gateway accounts',
  },
  {
    key: 'products.write',
    label: 'Product Catalog & Stock',
    desc: 'Create, edit, archive, and delete hardware products and pricing',
  },
  {
    key: 'orders.read',
    label: 'View All Orders',
    desc: 'Inspect customer shipping details, order totals, and payment proofs',
  },
  {
    key: 'orders.write',
    label: 'Manage Fulfillment',
    desc: 'Advance order stages (confirmed, processing, shipped, delivered, cancelled)',
  },
  {
    key: 'payments.verify',
    label: 'Verify Payments',
    desc: 'Approve or reject Bank, PayPal, bKash, Nagad, and Card transactions',
  },
  {
    key: 'roles.manage',
    label: 'Roles & Access Control',
    desc: 'Invite staff, assign role presets, and toggle granular permissions',
  },
];

export type StaffRoleName =
  | 'super_admin'
  | 'content_manager'
  | 'catalog_manager'
  | 'order_manager'
  | 'viewer';

export const ROLE_PRESETS: Record<
  StaffRoleName,
  { label: string; permissions: PermissionKey[] }
> = {
  super_admin: {
    label: 'Super Admin',
    permissions: [
      'content.write',
      'products.write',
      'orders.read',
      'orders.write',
      'payments.verify',
      'roles.manage',
    ],
  },
  content_manager: {
    label: 'Content & Gateway Manager',
    permissions: ['content.write', 'orders.read'],
  },
  catalog_manager: {
    label: 'Catalog & Inventory Manager',
    permissions: ['products.write', 'orders.read'],
  },
  order_manager: {
    label: 'Orders & Finance Manager',
    permissions: ['orders.read', 'orders.write', 'payments.verify'],
  },
  viewer: {
    label: 'Auditor / Viewer',
    permissions: ['orders.read'],
  },
};

export interface StaffRoleDoc {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: StaffRoleName;
  permissions: PermissionKey[];
  grantedBy: string;
  inviteId: string;
  updatedAt?: { seconds: number } | null;
}

export interface RoleInviteDoc {
  id: string;
  email: string;
  role: Exclude<StaffRoleName, 'super_admin'>;
  permissions: PermissionKey[];
  status: 'pending' | 'claimed' | 'revoked';
  createdBy: string;
  createdAt?: { seconds: number } | null;
}
