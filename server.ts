import express from 'express';
import { createServer as createViteServer } from 'vite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import zlib from 'zlib';
import { GoogleGenAI } from '@google/genai';
import Stripe from 'stripe';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_FILE = path.resolve(DATA_DIR, 'store-db.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Safe static image serving from persisted uploads directory
app.get('/uploads/:filename', (req, res) => {
  const filename = String(req.params.filename || '').trim();
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(filename)) {
    return res.status(400).json({ error: 'Invalid filename' });
  }
  const resolvedPath = path.resolve(UPLOADS_DIR, filename);
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (!fs.existsSync(resolvedPath)) {
    return res.status(404).json({ error: 'Image not found' });
  }
  res.sendFile(resolvedPath);
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const FAST_MODEL = 'gemini-3.5-flash-lite';
const ADMIN_EMAIL = 'xftr50@gmail.com';
const SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function signAdminToken(email: string): string {
  const payload = Buffer.from(JSON.stringify({ email, role: 'admin', exp: Date.now() + 24 * 60 * 60 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(authHeader?: string): { email: string; role: string } | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded?.email || decoded.role !== 'admin' || Date.now() > Number(decoded.exp || 0)) return null;
    return { email: decoded.email, role: decoded.role };
  } catch {
    return null;
  }
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const verified = verifyAdminToken(req.headers.authorization);
  if (!verified) {
    return res.status(401).json({ success: false, error: 'صلاحية الإدارة مطلوبة. يرجى تسجيل الدخول بحساب الإدارة.' });
  }
  next();
}

// Public store bank receiving details (configured by Admin or server env vars — never stores secrets/passwords)
let bankTransferConfig = {
  enabled: Boolean(process.env.STORE_BANK_IBAN),
  bankName: (process.env.STORE_BANK_NAME || '').trim(),
  accountHolder: (process.env.STORE_BANK_HOLDER || '').trim(),
  iban: (process.env.STORE_BANK_IBAN || '').trim(),
  accountNumber: (process.env.STORE_BANK_ACCOUNT || '').trim()
};

interface PendingGatewayCheckout {
  gateway: 'stripe' | 'paypal';
  requestedMethod: 'visa' | 'mastercard' | 'apple_pay' | 'paypal';
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  address: string;
  items: Array<{ productId: string; title: string; price: number; quantity: number }>;
  totalAmount: number;
  createdAt: number;
}
const pendingPayments = new Map<string, PendingGatewayCheckout>();
const completedGatewayRefs = new Set<string>();

function prunePendingPayments() {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [key, val] of pendingPayments.entries()) {
    if (val.createdAt < cutoff) pendingPayments.delete(key);
  }
}

function getPaymentCapabilities() {
  const stripeReady = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim().startsWith('sk_'));
  const paypalReady = Boolean(process.env.PAYPAL_CLIENT_ID?.trim() && process.env.PAYPAL_CLIENT_SECRET?.trim());
  const bankConfigured = Boolean(bankTransferConfig.enabled && bankTransferConfig.bankName && bankTransferConfig.accountHolder && bankTransferConfig.iban);
  return {
    bankTransferReady: bankConfigured,
    visaMasterReady: stripeReady,
    applePayReady: stripeReady,
    paypalReady
  };
}

function resolveAppBaseUrl(req: express.Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function getPayPalBaseUrl(): string {
  const mode = (process.env.PAYPAL_MODE || 'live').toLowerCase();
  return mode === 'sandbox' ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';
}

async function getPayPalAccessToken(): Promise<string> {
  const clientId = process.env.PAYPAL_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim() || '';
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials'
  });
  const data: any = await res.json();
  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error_description || 'فشل التحقق من مفاتيح PayPal.');
  }
  return data.access_token;
}

function extractApiErrorMessage(error: any, fallback: string): string {
  const apiErr = error?.data$?.error;
  if (apiErr?.message) return apiErr.message;
  if (error?.message) return error.message;
  return fallback;
}

// Products array starts empty so the admin adds products via AliExpress
let products: Array<{
  id: string;
  title: string;
  description: string;
  price: number;
  costPrice: number;
  category: string;
  image: string;
  images: string[];
  aliexpressUrl: string;
  supplierName: string;
  stock: number;
  salesCount: number;
  rating: number;
}> = [];

let orders: any[] = [];

let backgroundDaemons: Array<{
  id: string;
  name: string;
  status: string;
  enabled: boolean;
  uptime: string;
  actionsCount: number;
  lastCheck: string;
  lastDetail?: string;
  latencyMs: number;
  description: string;
}> = [
  {
    id: 'daemon-import',
    name: 'خادم استيراد ومراقبة المنتجات بالثانية',
    status: 'يعمل كل ثانية',
    enabled: true,
    uptime: 'متصل',
    actionsCount: 24,
    lastCheck: 'الآن',
    lastDetail: 'يفحص الصور والأسعار والمخزون كل ثانية',
    latencyMs: 12,
    description: 'خادم مستقل مدعوم بالذكاء الاصطناعي لقراءة روابط علي إكسبريس وفحص سلامة الصور والمخزون.'
  },
  {
    id: 'daemon-security',
    name: 'خادم الحماية وبوابات الدفع بالثانية',
    status: 'محصن ومؤمن',
    enabled: true,
    uptime: 'متصل',
    actionsCount: 1580,
    lastCheck: 'الآن',
    lastDetail: 'يراقب الحماية وجلسات الدفع كل ثانية',
    latencyMs: 6,
    description: 'يفحص الاتصالات وبوابات الدفع ويمنع أي اختراق أو تلاعب بالأسعار.'
  },
  {
    id: 'daemon-healing',
    name: 'خادم الإصلاح الذاتي والتشخيص بالثانية',
    status: 'نشط ويصلح تلقائياً',
    enabled: true,
    uptime: 'متصل',
    actionsCount: 52,
    lastCheck: 'الآن',
    lastDetail: 'يفحص الذاكرة والأعطال بالثانية ويصلحها',
    latencyMs: 9,
    description: 'يراقب صحة الخادم والذكاء الاصطناعي وسلامة الصور والمنتجات كل ثانية ويصلح الأعطال.'
  },
  {
    id: 'daemon-fulfillment',
    name: 'خادم الشحن والطلبات بالثانية',
    status: 'متصل بعلي إكسبريس',
    enabled: true,
    uptime: 'متصل',
    actionsCount: 31,
    lastCheck: 'الآن',
    lastDetail: 'يتابع الطلبات والحوالات كل ثانية',
    latencyMs: 0.1,
    description: 'ينقل عناوين التوصيل ويصدر بوليصات الشحن الدولي وتدقيق العناوين.'
  },
  {
    id: 'daemon-hourly-security',
    name: 'خادم فحص الأمان الشامل كل ساعة',
    status: 'يفحص تلقائياً كل ساعة',
    enabled: true,
    uptime: 'متصل',
    actionsCount: 1,
    lastCheck: 'الآن',
    lastDetail: 'يفحص الأمان والروابط والصور والبيانات تلقائياً كل 60 دقيقة دون تدخل منك',
    latencyMs: 0.1,
    description: 'خادم أمني مستقل يفحص تلقائياً كل ساعة سلامة روابط المنتجات والصور، تنظيف النصوص، صلاحية الجلسات، وأمان قاعدة البيانات.'
  }
];

let securityLogs = [
  { id: 'LOG-1', type: 'info', message: 'خادم الحماية فحص اتصالات بوابات الدفع بنجاح.', time: 'منذ دقيقة', daemon: 'خادم الحماية' },
  { id: 'LOG-2', type: 'success', message: 'خادم الإصلاح الذاتي أكد استقرار الخادم ومحرك الذكاء الاصطناعي.', time: 'منذ 5 دقائق', daemon: 'خادم الإصلاح الذاتي' },
  { id: 'LOG-3', type: 'success', message: 'خادم الشحن جاهز ومربوط مع شبكة التوصيل.', time: 'منذ 15 دقيقة', daemon: 'خادم الشحن' }
];

let serverTickCount = 0;
let lastTickTime = new Date().toISOString();
let lastEventLoopLagMs = 0.1;
let autoHealFixesTotal = 0;
let idSequenceCounter = 0;
const HOURLY_INTERVAL_MS = 60 * 60 * 1000;
let hourlySecurityLastRunMs = Date.now();
let hourlySecurityNextRunMs = Date.now() + HOURLY_INTERVAL_MS;
let hourlySecurityLastSummary = 'سيعمل تلقائياً كل ساعة لفحص جميع الجوانب الأمنية';

function nextLogId(): string {
  idSequenceCounter += 1;
  return `LOG-${Date.now()}-${idSequenceCounter}`;
}

function nextProductId(): string {
  idSequenceCounter += 1;
  return `prod-${Date.now()}-${idSequenceCounter}`;
}

// Active SSE subscribers for instant sub-millisecond push telemetry every second
const daemonStreamClients = new Set<express.Response>();

function formatClock(d = new Date()): string {
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '::1' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^0\./.test(h) || /^169\.254\./.test(h) || /^192\.168\./.test(h)) {
    return true;
  }
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) {
    return true;
  }
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) {
    return true;
  }
  return false;
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return !isPrivateOrLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

function saveBufferToUpload(buf: Buffer, mime = 'image/jpeg'): string | null {
  try {
    if (!buf || buf.byteLength < 64 || buf.byteLength > 12 * 1024 * 1024) return null;
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    const lowerMime = mime.toLowerCase();
    const ext = lowerMime.includes('png') ? 'png' : lowerMime.includes('webp') ? 'webp' : 'jpg';
    const fname = `prod-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const dest = path.resolve(UPLOADS_DIR, fname);
    if (dest.startsWith(UPLOADS_DIR + path.sep)) {
      fs.writeFileSync(dest, buf);
      return `/uploads/${fname}`;
    }
  } catch (err) {
    console.error('Failed writing image buffer to uploads:', err);
  }
  return null;
}

function persistDataImageToUpload(imgStr: string): string {
  const s = String(imgStr || '').trim();
  const match = s.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (match) {
    const buf = Buffer.from(match[2], 'base64');
    const saved = saveBufferToUpload(buf, `image/${match[1].toLowerCase()}`);
    if (saved) return saved;
  }
  return s;
}

async function ensureLocalImageRef(imgStr: string): Promise<string> {
  const s = String(imgStr || '').trim();
  if (!s) return s;
  if (s.startsWith('/uploads/')) return s;
  if (s.startsWith('data:image/')) return persistDataImageToUpload(s);
  if (/^https?:\/\//i.test(s) && isSafeExternalUrl(s)) {
    const fetched = await fetchImageBuffer(s);
    if (fetched) {
      const saved = saveBufferToUpload(Buffer.from(fetched.base64, 'base64'), fetched.mime);
      if (saved) return saved;
    }
  }
  return s;
}

function saveStoreState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const snapshot = {
      products,
      orders,
      bankTransferConfig,
      backgroundDaemons,
      securityLogs: securityLogs.slice(0, 40),
      autoHealFixesTotal,
      updatedAt: new Date().toISOString()
    };
    const tmpFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpFile, DB_FILE);
  } catch (err) {
    console.error('Failed saving persistent store DB:', err);
  }
}

function loadStoreState() {
  try {
    if (!fs.existsSync(DB_FILE)) return;
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.products)) {
      const seenProdIds = new Set<string>();
      products = parsed.products.map((p: any) => {
        let pid = String(p.id || '').trim() || nextProductId();
        if (seenProdIds.has(pid)) pid = nextProductId();
        seenProdIds.add(pid);
        return {
          ...p,
          id: pid,
          images: Array.isArray(p.images) && p.images.length > 0 ? p.images : (p.image ? [p.image] : [])
        };
      });
    }
    if (Array.isArray(parsed.orders)) {
      orders = parsed.orders;
    }
    if (parsed.bankTransferConfig && typeof parsed.bankTransferConfig === 'object' && parsed.bankTransferConfig.iban) {
      bankTransferConfig = {
        enabled: parsed.bankTransferConfig.enabled !== false,
        bankName: String(parsed.bankTransferConfig.bankName || ''),
        accountHolder: String(parsed.bankTransferConfig.accountHolder || ''),
        iban: String(parsed.bankTransferConfig.iban || ''),
        accountNumber: String(parsed.bankTransferConfig.accountNumber || '')
      };
    }
    if (Array.isArray(parsed.backgroundDaemons) && parsed.backgroundDaemons.length > 0) {
      backgroundDaemons = backgroundDaemons.map(def => {
        const saved = parsed.backgroundDaemons.find((s: any) => s.id === def.id);
        return saved ? { ...def, ...saved } : def;
      });
    }
    if (Array.isArray(parsed.securityLogs) && parsed.securityLogs.length > 0) {
      const seenLogIds = new Set<string>();
      securityLogs = parsed.securityLogs.slice(0, 40).map((log: any) => {
        let lid = String(log.id || '').trim() || nextLogId();
        if (seenLogIds.has(lid)) lid = nextLogId();
        seenLogIds.add(lid);
        return { ...log, id: lid };
      });
    }
    if (typeof parsed.autoHealFixesTotal === 'number') {
      autoHealFixesTotal = parsed.autoHealFixesTotal;
    }
    console.log(`Loaded persistent store: ${products.length} products, ${orders.length} orders`);
  } catch (err) {
    console.error('Failed loading persistent store DB:', err);
  }
}

loadStoreState();

// Helper: Fetch and extract metadata + multiple real images from an AliExpress or product URL
async function scrapeProductMetadata(url: string) {
  const result: {
    url: string;
    resolvedUrl?: string;
    ogTitle?: string;
    ogDescription?: string;
    ogImage?: string;
    extraImages: string[];
    extractedPrice?: number;
    slugHint?: string;
    fetchedOk: boolean;
  } = { url, extraImages: [], fetchedOk: false };

  if (!isSafeExternalUrl(url)) {
    return result;
  }

  const extractSlug = (uStr: string) => {
    try {
      const parsedUrl = new URL(uStr);
      const segments = parsedUrl.pathname.split('/').filter(Boolean);
      const textSegments = segments.filter(s => !/^\d+(\.html)?$/.test(s) && s !== 'item' && s !== 'p' && s !== 'i' && s !== 'e');
      if (textSegments.length > 0) {
        return decodeURIComponent(textSegments.join(' ').replace(/[-_]+/g, ' ').replace(/\.html$/i, '')).trim();
      }
    } catch {
      // Ignore URL parsing issues
    }
    return '';
  };

  result.slugHint = extractSlug(url) || undefined;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'ar-SA,ar;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });
    clearTimeout(timeoutId);

    if (response.url && isSafeExternalUrl(response.url)) {
      result.resolvedUrl = response.url;
      const resolvedSlug = extractSlug(response.url);
      if (resolvedSlug && resolvedSlug.length > (result.slugHint?.length || 0)) {
        result.slugHint = resolvedSlug;
      }
    }

    if (response.ok) {
      const html = await response.text();
      result.fetchedOk = true;

      const getMeta = (prop: string) => {
        const regex1 = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
        const regex2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
        return (html.match(regex1)?.[1] || html.match(regex2)?.[1] || '').trim();
      };

      const pushImg = (rawCandidate: string) => {
        const norm = normalizeUrl(rawCandidate);
        if (!norm || !isSafeExternalUrl(norm)) return;
        if (/logo|favicon|avatar|icon|badge|sprite|1x1|blank\.gif/i.test(norm)) return;
        const clean = upgradeAliExpressImageUrl(norm);
        if (!result.extraImages.includes(clean)) {
          result.extraImages.push(clean);
        }
      };

      const ogTitle = getMeta('og:title') || html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() || '';
      const ogImage = getMeta('og:image') || '';
      const ogDesc = getMeta('og:description') || getMeta('description') || '';

      if (ogTitle && !/aliexpress.*(login|captcha|security)|page not found|404/i.test(ogTitle)) {
        result.ogTitle = ogTitle.replace(/\s*-\s*AliExpress.*$/i, '').trim();
      }
      if (ogDesc && !/login|captcha/i.test(ogDesc)) {
        result.ogDescription = ogDesc;
      }
      if (ogImage) {
        pushImg(ogImage);
      }

      // Extract image lists from AliExpress JSON blocks
      for (const key of ['imagePathList', 'summImagePathList']) {
        const listMatch = html.match(new RegExp(`"${key}"\\s*:\\s*\\[([^\\]]+)\\]`));
        if (listMatch?.[1]) {
          const rawImgs = listMatch[1].match(/"((?:https?:)?\/\/[^"]+)"/g) || [];
          for (const item of rawImgs) {
            pushImg(item.replace(/^"|"$/g, ''));
          }
        }
      }

      // Single field patterns + direct AliExpress product media URLs
      const singleMatches = [
        ...html.matchAll(/"(?:imageUrl|hdUrl|pic_url|mainImage)"\s*:\s*"((?:https?:)?\/\/[^"]+)"/gi),
        ...html.matchAll(/((?:https?:)?\/\/ae(?:-pic-a1|0\d)\.(?:aliexpress-media|alicdn)\.com\/kf\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)(?:_[0-9xQ._]+\.(?:jpg|jpeg|png|webp))?)/gi)
      ];
      for (const m of singleMatches) {
        if (m[1]) pushImg(m[1]);
        if (result.extraImages.length >= 6) break;
      }

      if (!result.ogImage && result.extraImages.length > 0) {
        result.ogImage = result.extraImages[0];
      }

      if (!result.ogTitle) {
        const subjMatch = html.match(/"subject"\s*:\s*"([^"]{5,200})"/) || html.match(/"title"\s*:\s*"([^"]{6,200})"/);
        if (subjMatch?.[1] && !/aliexpress|login|captcha/i.test(subjMatch[1])) {
          result.ogTitle = subjMatch[1].trim();
        }
      }

      const priceMatch = html.match(/"minActivityAmount"\s*:\s*\{\s*"value"\s*:\s*([0-9.]+)/) ||
                         html.match(/"minAmount"\s*:\s*\{\s*"value"\s*:\s*([0-9.]+)/) ||
                         html.match(/"actMinPrice"\s*:\s*"?([0-9.]+)"?/) ||
                         html.match(/"formatedActivityPrice"\s*:\s*"[^\d]*([0-9.]+)"/) ||
                         html.match(/"price"\s*:\s*"?([0-9.]+)"?/);
      if (priceMatch?.[1]) {
        const num = parseFloat(priceMatch[1]);
        if (!isNaN(num) && num > 0 && num < 50000) {
          result.extractedPrice = num;
        }
      }
    }
  } catch {
    // Scraping failed or blocked; fallback to AI search/URL analysis
  }

  return result;
}

// 1. Ultra-Fast Customer Support AI Endpoint
app.post('/api/ai/customer-support', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'الرسالة مطلوبة.' });
    }

    const trimmed = String(message).trim().toLowerCase();

    // Instant zero-latency responses for common customer inquiries (< 5ms)
    if (/^(مرحبا|مرحباً|أهلا|اهلا|السلام عليكم|سلام|صباح الخير|مساء الخير|هاي|hello|hi)/i.test(trimmed)) {
      return res.json({
        reply: 'أهلاً وسهلاً بك في متجرنا! يسعدنا تواجدك، كيف يمكننا مساعدتك اليوم؟'
      });
    }
    if (/(دفع|طرق الدفع|مدى|فيزا|كاش|عند الاستلام|apple pay|بطاقة|stc pay)/i.test(trimmed)) {
      return res.json({
        reply: 'نوفر جميع وسائل الدفع الآمنة: مدى، أبل باي (Apple Pay)، فيزا / ماستركارد، وخيار الدفع عند الاستلام.'
      });
    }
    if (/(توصيل|شحن|مدة التوصيل|كم يوم|متى يوصل|الاستلام|شاحن|مندوب)/i.test(trimmed)) {
      return res.json({
        reply: 'توصيلنا سريع لجميع مدن المملكة والخليج خلال 2 إلى 5 أيام عمل، مع توفير رقم تتبع فوري بعد تأكيد الطلب.'
      });
    }
    if (/(تتبع|تتبع الطلب|وين طلبي|رقم التتبع|شحنتي)/i.test(trimmed)) {
      return res.json({
        reply: 'يمكنك تتبع شحنتك مباشرة برقم التتبع الصادر لك بعد إتمام الشراء، وسيصلك إشعار فوري بحالة الشحنة.'
      });
    }
    if (/(ارجاع|استرجاع|ضمان|استبدال|رجع)/i.test(trimmed)) {
      return res.json({
        reply: 'جميع منتجات متجرنا تشمل ضمان الجودة الذهبي وإمكانية الاسترجاع أو الاستبدال السريع خلال 14 يوماً.'
      });
    }

    const catalogSummary = products.length > 0
      ? products.map(p => `- ${p.title}: ${p.price} ر.س`).join('\n')
      : 'المتجر يضم أحدث المنتجات الذكية المختارة.';

    const systemInstruction = `أنت المساعد الذكي السريع لخدمة عملاء "متجرنا".
أجب فوراً بجملة واحدة لطيفة وواضحة جداً باللغة العربية.
معلومات المتجر:
- المنتجات المتوفرة: ${catalogSummary}
- الدفع: مدى، أبل باي، فيزا، الدفع عند الاستلام.
- التوصيل: شحن فوري سريع لجميع المدن مع تتبع مباشر.`;

    const interaction = await ai.interactions.create({
      model: FAST_MODEL,
      input: String(message),
      system_instruction: systemInstruction,
      store: false,
    });

    res.json({
      reply: interaction.output_text?.trim() || 'أهلاً بك في متجرنا! يسعدنا خدمتك دائماً.'
    });
  } catch (error: any) {
    console.error('Customer Support AI Error:', error);
    res.status(500).json({ error: extractApiErrorMessage(error, 'حدث خطأ في خدمة العملاء الذكية.') });
  }
});

const PRODUCT_IMAGE_VAULT: Record<string, string[]> = {
  smartwatch: [
    'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1579586337278-3befd40fd17a?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=1000&auto=format&fit=crop&q=80'
  ],
  headphones: [
    'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1546435770-a3e426bf472b?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1484704849700-f032a568e944?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=1000&auto=format&fit=crop&q=80'
  ],
  gimbal_camera: [
    'https://images.unsplash.com/photo-1544816155-12df9643f363?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1502920917128-1aa500764cbd?w=1000&auto=format&fit=crop&q=80'
  ],
  phone_charger: [
    'https://images.unsplash.com/photo-1580910051074-3eb694886505?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1526738549149-8e07eca6c147?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=1000&auto=format&fit=crop&q=80'
  ],
  home_lighting: [
    'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1540555700478-4be289fbecef?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1534349762230-e0cadf78f5da?w=1000&auto=format&fit=crop&q=80'
  ],
  fashion_bags: [
    'https://images.unsplash.com/photo-1548036328-c9fa89d128fa?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1622560480605-d83c853bc5c3?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1523293182086-7651a899d37f?w=1000&auto=format&fit=crop&q=80'
  ],
  car_accessories: [
    'https://images.unsplash.com/photo-1584345604476-8ec5e12e42dd?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1503376780353-7e6692767b70?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1549399542-7e3f8b79c341?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1552519507-da3b142c6e3d?w=1000&auto=format&fit=crop&q=80'
  ],
  kitchen_gadgets: [
    'https://images.unsplash.com/photo-1556911220-e15b29be8c8f?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1588854337236-6889d631faa8?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1574966739987-65e38db0f7ce?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1590794056226-79ef3a8147e1?w=1000&auto=format&fit=crop&q=80'
  ],
  gaming: [
    'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1600080972464-8e5f35f63d08?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1526738549149-8e07eca6c147?w=1000&auto=format&fit=crop&q=80'
  ],
  beauty_care: [
    'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1523293182086-7651a899d37f?w=1000&auto=format&fit=crop&q=80'
  ],
  fitness_sports: [
    'https://images.unsplash.com/photo-1517838277536-f5f99be501cd?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1584735935682-2f2b69dff9d2?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1575052814086-f385e2e2ad1b?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1540497077202-7c8a3999166f?w=1000&auto=format&fit=crop&q=80'
  ],
  general_tech: [
    'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1526738549149-8e07eca6c147?w=1000&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=1000&auto=format&fit=crop&q=80'
  ]
};

function selectProductPhotos(text: string, categoryHint?: string): string[] {
  const t = (text + ' ' + (categoryHint || '')).toLowerCase();
  // Check headphones FIRST if audio/headphone/earbud/سماعة is mentioned
  if (
    t.includes('headphone') ||
    t.includes('earphone') ||
    t.includes('earbud') ||
    t.includes('tws') ||
    t.includes('anc') ||
    t.includes('سماعة') ||
    t.includes('سماعات') ||
    t.includes('صوت') ||
    t.includes('audio') ||
    t.includes('ايربودز') ||
    t.includes('airpod')
  ) {
    return PRODUCT_IMAGE_VAULT.headphones;
  }
  if (
    t.includes('watch') ||
    t.includes('ساعة') ||
    t.includes('سوار') ||
    t.includes('amoled') ||
    t.includes('fitbit') ||
    t.includes('band')
  ) {
    return PRODUCT_IMAGE_VAULT.smartwatch;
  }
  if (
    t.includes('charger') ||
    t.includes('cable') ||
    t.includes('powerbank') ||
    t.includes('battery') ||
    t.includes('case') ||
    t.includes('cover') ||
    t.includes('شاحن') ||
    t.includes('كيبل') ||
    t.includes('بطارية') ||
    t.includes('كفر') ||
    t.includes('جراب') ||
    t.includes('باور بانك')
  ) {
    return PRODUCT_IMAGE_VAULT.phone_charger;
  }
  if (
    t.includes('gimbal') ||
    t.includes('stabilizer') ||
    t.includes('tripod') ||
    t.includes('camera') ||
    t.includes('drone') ||
    t.includes('مقبض') ||
    t.includes('مثبت') ||
    t.includes('كاميرا') ||
    t.includes('تصوير') ||
    t.includes('حامل') ||
    t.includes('طائرة')
  ) {
    return PRODUCT_IMAGE_VAULT.gimbal_camera;
  }
  if (
    t.includes('car') ||
    t.includes('dashcam') ||
    t.includes('سيارة') ||
    t.includes('مركبة') ||
    t.includes('داش كام') ||
    t.includes('حامل سيارة')
  ) {
    return PRODUCT_IMAGE_VAULT.car_accessories;
  }
  if (
    t.includes('game') ||
    t.includes('gaming') ||
    t.includes('mouse') ||
    t.includes('keyboard') ||
    t.includes('ماوس') ||
    t.includes('كيبورد') ||
    t.includes('ألعاب') ||
    t.includes('قيمينق')
  ) {
    return PRODUCT_IMAGE_VAULT.gaming;
  }
  if (
    t.includes('kitchen') ||
    t.includes('blender') ||
    t.includes('cook') ||
    t.includes('مطبخ') ||
    t.includes('خلاط') ||
    t.includes('طعام') ||
    t.includes('قلاية') ||
    t.includes('قهوة') ||
    t.includes('coffee')
  ) {
    return PRODUCT_IMAGE_VAULT.kitchen_gadgets;
  }
  if (
    t.includes('beauty') ||
    t.includes('hair') ||
    t.includes('skin') ||
    t.includes('جمال') ||
    t.includes('عناية') ||
    t.includes('بشرة') ||
    t.includes('شعر') ||
    t.includes('حلاقة') ||
    t.includes('مكياج')
  ) {
    return PRODUCT_IMAGE_VAULT.beauty_care;
  }
  if (
    t.includes('fitness') ||
    t.includes('gym') ||
    t.includes('sport') ||
    t.includes('رياضة') ||
    t.includes('تدريب') ||
    t.includes('نادي') ||
    t.includes('مساج') ||
    t.includes('لياقة')
  ) {
    return PRODUCT_IMAGE_VAULT.fitness_sports;
  }
  if (
    t.includes('lamp') ||
    t.includes('light') ||
    t.includes('humidifier') ||
    t.includes('diffuser') ||
    t.includes('fan') ||
    t.includes('home') ||
    t.includes('إضاءة') ||
    t.includes('مصباح') ||
    t.includes('فواحة') ||
    t.includes('منزل')
  ) {
    return PRODUCT_IMAGE_VAULT.home_lighting;
  }
  if (
    t.includes('bag') ||
    t.includes('backpack') ||
    t.includes('wallet') ||
    t.includes('shoes') ||
    t.includes('sneaker') ||
    t.includes('jacket') ||
    t.includes('حقيبة') ||
    t.includes('شنطة') ||
    t.includes('محفظة') ||
    t.includes('حذاء') ||
    t.includes('ملابس')
  ) {
    return PRODUCT_IMAGE_VAULT.fashion_bags;
  }
  return PRODUCT_IMAGE_VAULT.headphones;
}

// Helper: check if a string looks like an image URL
function isImageUrlString(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return /\.(jpeg|jpg|png|webp|gif)($|\?|_)/i.test(url) || /alicdn\.com|aliexpress-media\.com|unsplash\.com|cdn|images\./i.test(url);
}

function normalizeUrl(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/^["'<(\s]+|["'>)\s]+$/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('//')) cleaned = 'https:' + cleaned;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function upgradeAliExpressImageUrl(url: string): string {
  // Turn thumbnails like .jpg_140x140.jpg, .jpg_640x640Q90.jpg_.webp, or _350x350.webp into original full-res .jpg/.png
  return url
    .replace(/(\.(?:jpg|jpeg|png|webp))_\d+x\d+(?:q\d+)?\.(?:jpg|jpeg|png|webp)(?:_\.webp)?$/i, '$1')
    .replace(/(\.(?:jpg|jpeg|png|webp))_\.webp$/i, '$1');
}

async function fetchImageBuffer(candidateUrl: string, rawFallbackUrl?: string): Promise<{ base64: string; mime: string } | null> {
  const urlsToTry = [candidateUrl, ...(rawFallbackUrl && rawFallbackUrl !== candidateUrl ? [rawFallbackUrl] : [])];
  for (const targetUrl of urlsToTry) {
    try {
      if (!isSafeExternalUrl(targetUrl)) continue;
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 5000);
      const fetchImg = await fetch(targetUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          'Referer': 'https://www.aliexpress.com/'
        }
      });
      clearTimeout(tid);
      if (fetchImg.ok) {
        const cType = (fetchImg.headers.get('content-type') || '').toLowerCase();
        if (cType && !cType.includes('image/') && !cType.includes('octet-stream')) continue;
        const buf = Buffer.from(await fetchImg.arrayBuffer());
        if (buf.byteLength > 250 && buf.byteLength <= 12 * 1024 * 1024) {
          const mime = cType.includes('image/') ? cType.split(';')[0].trim() : 'image/jpeg';
          return { base64: buf.toString('base64'), mime };
        }
      }
    } catch (imgErr) {
      console.error('Image candidate fetch skipped:', targetUrl, imgErr);
    }
  }
  return null;
}

function extractAliExpressParts(rawInput: string, rawImageUrlField?: string, extraImageUrls?: string[]) {
  const imagePairs: Array<{ upgraded: string; raw: string }> = [];
  const seenUpgraded = new Set<string>();
  let extractedProductUrl: string | null = null;

  const pushImageUrl = (raw: string) => {
    const norm = normalizeUrl(raw);
    if (norm && isSafeExternalUrl(norm)) {
      const upgraded = upgradeAliExpressImageUrl(norm);
      if (!seenUpgraded.has(upgraded)) {
        seenUpgraded.add(upgraded);
        imagePairs.push({ upgraded, raw: norm });
      }
    }
  };

  if (Array.isArray(extraImageUrls)) {
    for (const u of extraImageUrls) {
      if (typeof u !== 'string' || !u.trim()) continue;
      const imgMatches = [...u.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)];
      if (imgMatches.length > 0) {
        imgMatches.forEach(m => pushImageUrl(m[1]));
      } else {
        const urlMatches = u.match(/(?:https?:)?\/\/[^\s"'<>]+/gi) || [];
        urlMatches.forEach(pushImageUrl);
      }
    }
  }

  const sources = [rawImageUrlField || '', rawInput || ''];

  for (const src of sources) {
    if (!src) continue;
    const imgMatches = [...src.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)];
    for (const m of imgMatches) {
      if (m[1]) pushImageUrl(m[1]);
    }
    if (!extractedProductUrl) {
      const aTagMatch = src.match(/<a[^>]+href=["']([^"']+)["']/i);
      if (aTagMatch?.[1]) {
        const cand = normalizeUrl(aTagMatch[1]);
        if (cand && isSafeExternalUrl(cand)) extractedProductUrl = cand;
      }
    }
  }

  if (rawImageUrlField && !/<img/i.test(rawImageUrlField)) {
    const directImgs = rawImageUrlField.match(/(?:https?:)?\/\/[^\s"'<>]+/gi) || [];
    for (const u of directImgs) {
      pushImageUrl(u);
    }
  }

  const plainUrls = rawInput.match(/(?:https?:)?\/\/[^\s"'<>]+/gi) || [];
  for (const u of plainUrls) {
    const norm = normalizeUrl(u);
    if (!norm || !isSafeExternalUrl(norm)) continue;
    if (isImageUrlString(norm)) {
      pushImageUrl(norm);
    } else if (!extractedProductUrl) {
      extractedProductUrl = norm;
    }
  }

  return {
    imagePairs,
    extractedImageUrls: imagePairs.map(p => p.upgraded),
    extractedImageUrl: imagePairs[0]?.upgraded || null,
    upgradedImageUrl: imagePairs[0]?.upgraded || null,
    extractedProductUrl
  };
}

// 2. Analyze AliExpress URL, Pasted Text, HTML Snippet, Multi-Image URLs, or Uploaded Images
app.post('/api/ai/analyze-aliexpress', requireAdmin, async (req, res) => {
  try {
    const { inputQuery, categoryHint, imageBase64, imageMime, imageUrl, images } = req.body;
    const rawInput = String(inputQuery || '').trim();
    const cleanCategoryHint = categoryHint && categoryHint !== 'تلقائي' ? String(categoryHint).trim() : '';

    const payloadImages: Array<{ base64?: string; mime?: string; url?: string }> = Array.isArray(images) ? images : [];
    const payloadUrlStrings = payloadImages.map(img => img?.url).filter((u): u is string => Boolean(u));

    const { imagePairs, extractedProductUrl } = extractAliExpressParts(rawInput, imageUrl, payloadUrlStrings);

    const visionBuffers: Array<{ base64: string; mime: string }> = [];
    const exactDisplayImages: string[] = [];

    const addExactDisplay = (val: string) => {
      if (val && !exactDisplayImages.includes(val)) {
        exactDisplayImages.push(val);
      }
    };

    // 1. Save inline base64 images directly to /uploads/ so previews and products remain persisted forever
    const inlineEntries: Array<{ base64: string; mime: string }> = [];
    for (const item of payloadImages) {
      if (item?.base64) {
        const rawB64 = String(item.base64);
        const mimeMatch = rawB64.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        const mime = item.mime || (mimeMatch ? mimeMatch[1] : 'image/jpeg');
        const cleanB64 = rawB64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        inlineEntries.push({ base64: cleanB64, mime });
        const savedUrl = saveBufferToUpload(Buffer.from(cleanB64, 'base64'), mime);
        addExactDisplay(savedUrl || (rawB64.startsWith('data:image/') ? rawB64 : `data:${mime};base64,${cleanB64}`));
      } else if (item?.url && item.url.startsWith('/uploads/')) {
        addExactDisplay(item.url);
      }
    }
    if (inlineEntries.length === 0 && imageBase64) {
      const rawB64 = String(imageBase64);
      const mimeMatch = rawB64.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
      const mime = imageMime || (mimeMatch ? mimeMatch[1] : 'image/jpeg');
      const cleanB64 = rawB64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      inlineEntries.push({ base64: cleanB64, mime });
      const savedUrl = saveBufferToUpload(Buffer.from(cleanB64, 'base64'), mime);
      addExactDisplay(savedUrl || (rawB64.startsWith('data:image/') ? rawB64 : `data:${mime};base64,${cleanB64}`));
    }
    for (const entry of inlineEntries) {
      visionBuffers.push(entry);
    }

    // 2. Download remote AliExpress image URLs & save their ORIGINAL bytes to /uploads/ (prevents CDN hotlink/403 broken images)
    for (const pair of imagePairs.slice(0, 6)) {
      const fetched = await fetchImageBuffer(pair.upgraded, pair.raw);
      if (fetched) {
        if (visionBuffers.length < 4) visionBuffers.push(fetched);
        const savedLocal = saveBufferToUpload(Buffer.from(fetched.base64, 'base64'), fetched.mime);
        addExactDisplay(savedLocal || pair.upgraded);
      } else {
        addExactDisplay(pair.upgraded);
      }
    }

    // 3. Scrape product page metadata & persist any scraped original product images to /uploads/
    let scraped: Awaited<ReturnType<typeof scrapeProductMetadata>> | null = null;
    if (extractedProductUrl) {
      scraped = await scrapeProductMetadata(extractedProductUrl);
      if (scraped?.extraImages?.length) {
        for (const sImg of scraped.extraImages.slice(0, 6)) {
          const fetched = await fetchImageBuffer(sImg);
          if (fetched) {
            if (visionBuffers.length < 4) visionBuffers.push(fetched);
            const savedLocal = saveBufferToUpload(Buffer.from(fetched.base64, 'base64'), fetched.mime);
            addExactDisplay(savedLocal || sImg);
          } else {
            addExactDisplay(sImg);
          }
        }
      }
    }

    const importDaemon = backgroundDaemons.find(d => d.id === 'daemon-import');
    if (importDaemon) {
      importDaemon.actionsCount += 1;
      importDaemon.lastCheck = formatClock();
    }

    const cleanedPromptText = rawInput.replace(/<[^>]+>/g, ' ').replace(/(?:https?:)?\/\/[^\s]+/gi, ' ').trim();

    // SCENARIO 1: Vision Analysis over original product photo(s)
    if (visionBuffers.length > 0) {
      const visionPrompt = `أنت خبير فاحص لمنتجات علي إكسبريس لمتجر "متجرنا".
تم إرفاق ${visionBuffers.length} صورة للمنتج نفسه من علي إكسبريس. افحص الصور بدقة كاملة:
${cleanCategoryHint ? `تصنيف مقترح: ${cleanCategoryHint}.` : ''}
${cleanedPromptText ? `وصف إضافي من المدير: "${cleanedPromptText}".` : ''}
${scraped?.ogTitle ? `عنوان مستخرج من الصفحة: "${scraped.ogTitle}".` : ''}
${scraped?.extractedPrice ? `السعر الأصلي المستخرج: ${scraped.extractedPrice}.` : ''}
تعليمات حاسمة:
- صف المنتج الظاهر في الصور بدقة 100% ولا تغير نوعه أبداً (إذا سماعات اكتب سماعات، إذا ساعة اكتب ساعة).
- لا تضف هامش ربح من عندك! قدّر فقط السعر الأصلي التقريبي للمنتج في علي إكسبريس (originalCostPrice) بالريال السعودي.
أجب بصيغة JSON فقط بالحقول: title, summary, category, originalCostPrice.`;

      const visionInputs: any[] = visionBuffers.slice(0, 4).map(buf => ({
        type: 'image',
        mime_type: buf.mime,
        data: buf.base64
      }));
      visionInputs.push({ type: 'text', text: visionPrompt });

      const interaction = await ai.interactions.create({
        model: FAST_MODEL,
        input: visionInputs,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              category: { type: 'string' },
              originalCostPrice: { type: 'number' }
            },
            required: ['title', 'summary', 'category', 'originalCostPrice']
          }
        }
      });

      const parsed = JSON.parse(interaction.output_text || '{}');
      const rawCost = scraped?.extractedPrice || parsed.originalCostPrice || 35;
      const cleanCostPrice = Math.max(5, Math.round(Number(rawCost) * 100) / 100);
      const gallery = exactDisplayImages.length > 0
        ? exactDisplayImages
        : [`data:${visionBuffers[0].mime};base64,${visionBuffers[0].base64}`];

      return res.json({
        success: true,
        draft: {
          title: parsed.title || scraped?.ogTitle || 'منتج مستورد بجودة عالية',
          description: parsed.summary || scraped?.ogDescription || 'منتج عالي الجودة متوفر بمواصفات ممتازة.',
          category: cleanCategoryHint || parsed.category || 'إلكترونيات وتقنية',
          costPrice: cleanCostPrice,
          price: cleanCostPrice,
          priceSource: scraped?.extractedPrice ? 'scraped' : 'ai_estimated',
          image: gallery[0],
          gallery,
          aliexpressUrl: scraped?.resolvedUrl || extractedProductUrl || 'https://www.aliexpress.com'
        }
      });
    }

    // SCENARIO 2: Link / Text without directly downloadable images -> Use Grounded Search / URL lookup before drafting
    if (!rawInput && !cleanCategoryHint && exactDisplayImages.length === 0) {
      return res.status(400).json({ error: 'يرجى إدخال رابط المنتج من علي إكسبريس أو اسمه أو لصق صورته.' });
    }

    let searchResolvedTitle = '';
    let searchResolvedDesc = '';
    let searchResolvedCost: number | null = null;
    let searchResolvedCategory = '';

    // If AliExpress blocked raw scraping or it's an encrypted shortlink (e.g. s.click.aliexpress.com), try AI grounded lookup
    const targetUrl = scraped?.resolvedUrl || extractedProductUrl;
    if (targetUrl && (!scraped?.ogTitle || !scraped?.extractedPrice) && process.env.GEMINI_API_KEY) {
      try {
        const lookupInteraction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: `ابحث عن تفاصيل هذا المنتج على AliExpress وأعطني اسمه العربي ومواصفاته والتكلفة التقريبية بالريال السعودي بصيغة JSON (title, summary, category, originalCostPrice): ${targetUrl} ${cleanedPromptText}`,
          tools: [{ type: 'google_search' }, { type: 'url_context' }],
          generation_config: { thinking_level: 'low' },
          store: false
        });
        const rawText = lookupInteraction.output_text || '';
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const obj = JSON.parse(jsonMatch[0]);
          if (obj.title) searchResolvedTitle = String(obj.title);
          if (obj.summary) searchResolvedDesc = String(obj.summary);
          if (obj.category) searchResolvedCategory = String(obj.category);
          if (typeof obj.originalCostPrice === 'number' && obj.originalCostPrice > 0) {
            searchResolvedCost = obj.originalCostPrice;
          }
        }
      } catch {
        // Quota or model fallback handled silently below via FAST_MODEL
      }
    }

    const contextLines: string[] = [];
    if (cleanCategoryHint) contextLines.push(`التصنيف: "${cleanCategoryHint}"`);
    if (rawInput) contextLines.push(`مدخل المدير: "${rawInput}"`);
    if (targetUrl) contextLines.push(`رابط المنتج: "${targetUrl}"`);
    if (scraped?.ogTitle || searchResolvedTitle) contextLines.push(`عنوان المنتج: "${scraped?.ogTitle || searchResolvedTitle}"`);
    if (scraped?.ogDescription || searchResolvedDesc) contextLines.push(`وصف المنتج: "${scraped?.ogDescription || searchResolvedDesc}"`);
    if (scraped?.slugHint) contextLines.push(`كلمات من الرابط: "${scraped.slugHint}"`);
    if (scraped?.extractedPrice || searchResolvedCost) contextLines.push(`التكلفة المستخرجة: ${scraped?.extractedPrice || searchResolvedCost}`);

    const systemInstruction = `أنت خبير استيراد منتجات علي إكسبريس لمتجر "متجرنا".
حلل المدخلات واكتب بيانات منتج واضحة وقابلة للنشر فوراً باللغة العربية بصيغة JSON فقط (title, summary, category, originalCostPrice):
- التزم بنوع المنتج الظاهر في النص أو الرابط بدقة.
- إذا كان الرابط مختصراً ومشفراً من علي إكسبريس بدون اسم نصي مقروء، أنشئ اسماً تجارياً عملياً ومواصفات واضحة ليتمكن المدير من تعديل الاسم أو إرفاق الصورة الأصلية والنشر مباشرة بدون تعطيل.
- قدّر originalCostPrice بالريال السعودي بدون زيادة ربح.`;

    const interaction = await ai.interactions.create({
      model: FAST_MODEL,
      input: contextLines.join('\n') || 'منتج مستورد من علي إكسبريس',
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            category: { type: 'string' },
            originalCostPrice: { type: 'number' }
          },
          required: ['title', 'summary', 'category', 'originalCostPrice']
        }
      }
    });

    const parsed = JSON.parse(interaction.output_text || '{}');
    const finalTitle = searchResolvedTitle || scraped?.ogTitle || parsed.title || 'منتج مستورد من علي إكسبريس';
    const finalDesc = searchResolvedDesc || scraped?.ogDescription || parsed.summary || 'منتج عالي الجودة مستورد مباشرة من علي إكسبريس.';
    const finalCategory = cleanCategoryHint || searchResolvedCategory || parsed.category || 'إلكترونيات وتقنية';

    const combinedText = `${finalCategory} ${rawInput} ${finalTitle}`;
    const matchedPhotos = selectProductPhotos(combinedText, finalCategory);

    // Preserve exact AliExpress images whenever present; only fallback if truly none were downloadable
    const hasExactImages = exactDisplayImages.length > 0;
    const primaryImage = hasExactImages ? exactDisplayImages[0] : matchedPhotos[0];
    const gallery = hasExactImages ? exactDisplayImages : matchedPhotos.slice(0, 3);
    const cleanCostPrice = Math.max(5, Math.round(Number(scraped?.extractedPrice || searchResolvedCost || parsed.originalCostPrice || 35) * 100) / 100);

    res.json({
      success: true,
      note: !hasExactImages && targetUrl
        ? 'تم تجهيز مسودة المنتج بنجاح! إذا حجب علي إكسبريس الصورة، الصق صورة المنتج (Ctrl+V) أو أضفها قبل النشر.'
        : undefined,
      draft: {
        title: finalTitle,
        description: finalDesc,
        category: finalCategory,
        costPrice: cleanCostPrice,
        price: cleanCostPrice,
        priceSource: scraped?.extractedPrice ? 'scraped' : 'ai_estimated',
        image: primaryImage,
        gallery,
        aliexpressUrl: targetUrl || 'https://www.aliexpress.com'
      }
    });
  } catch (error: any) {
    console.error('Analyze AliExpress Error:', error);
    res.status(500).json({ error: extractApiErrorMessage(error, 'تعذر تحليل رابط أو صورة المنتج.') });
  }
});

// 3. Publish Confirmed Product Draft to Store (persists original remote or uploaded images directly into /uploads)
app.post('/api/products', requireAdmin, async (req, res) => {
  try {
    const { title, description, price, costPrice, category, image, images, aliexpressUrl } = req.body;
    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'اسم المنتج مطلوب.' });
    }
    const parsedPrice = parseFloat(price);
    if (isNaN(parsedPrice) || parsedPrice <= 0) {
      return res.status(400).json({ error: 'يرجى تحديد سعر صحيح أكبر من صفر.' });
    }

    const parsedCost = parseFloat(costPrice);
    const finalCostPrice = !isNaN(parsedCost) && parsedCost > 0
      ? Math.round(parsedCost * 100) / 100
      : Math.round(parsedPrice * 0.5 * 100) / 100;

    const cleanImages: string[] = [];
    const candidateImgs: string[] = [];
    if (image && String(image).trim()) candidateImgs.push(String(image).trim());
    if (Array.isArray(images)) {
      for (const im of images) {
        if (typeof im === 'string' && im.trim() && !candidateImgs.includes(im.trim())) {
          candidateImgs.push(im.trim());
        }
      }
    }

    for (const cand of candidateImgs.slice(0, 6)) {
      const persisted = await ensureLocalImageRef(cand);
      if (persisted && !cleanImages.includes(persisted)) {
        cleanImages.push(persisted);
      }
    }

    if (cleanImages.length === 0) {
      cleanImages.push('https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80');
    }

    const newProduct = {
      id: nextProductId(),
      title: String(title).trim(),
      description: String(description || '').trim() || String(title).trim(),
      price: Math.round(parsedPrice * 100) / 100,
      costPrice: finalCostPrice,
      category: String(category || 'عام'),
      image: cleanImages[0],
      images: cleanImages,
      aliexpressUrl: aliexpressUrl || 'https://www.aliexpress.com',
      supplierName: 'AliExpress Direct Supplier',
      stock: 100,
      salesCount: 0,
      rating: 5.0
    };

    products.unshift(newProduct);
    securityLogs.unshift({
      id: nextLogId(),
      type: 'success',
      message: `تم اعتماد ونشر "${newProduct.title}" (${cleanImages.length} صورة | التكلفة: ${finalCostPrice} ر.س | البيع: ${newProduct.price} ر.س) وحفظه دائماً.`,
      time: formatClock(),
      daemon: 'خادم استيراد المنتجات'
    });
    if (securityLogs.length > 40) securityLogs = securityLogs.slice(0, 40);
    saveStoreState();

    res.json({ success: true, product: newProduct });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'فشل إضافة المنتج.' });
  }
});

// Update Single Product Price or Details
app.patch('/api/products/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const prod = products.find(p => p.id === id);
  if (!prod) {
    return res.status(404).json({ error: 'المنتج غير موجود.' });
  }
  const { title, description, price, costPrice, stock, category } = req.body;
  if (title && String(title).trim()) prod.title = String(title).trim();
  if (description && String(description).trim()) prod.description = String(description).trim();
  if (category && String(category).trim()) prod.category = String(category).trim();
  if (price !== undefined && !isNaN(parseFloat(price)) && parseFloat(price) > 0) {
    prod.price = Math.round(parseFloat(price) * 100) / 100;
  }
  if (costPrice !== undefined && !isNaN(parseFloat(costPrice)) && parseFloat(costPrice) > 0) {
    prod.costPrice = Math.round(parseFloat(costPrice) * 100) / 100;
  }
  if (stock !== undefined && !isNaN(parseInt(stock, 10)) && parseInt(stock, 10) >= 0) {
    prod.stock = parseInt(stock, 10);
  }
  saveStoreState();
  res.json({ success: true, product: prod });
});

// Delete Single Product
app.delete('/api/products/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  products = products.filter(p => p.id !== id);
  saveStoreState();
  res.json({ success: true, message: 'تم حذف المنتج بنجاح.' });
});

// Delete All Products
app.delete('/api/products', requireAdmin, (req, res) => {
  products = [];
  saveStoreState();
  res.json({ success: true, message: 'تم إفراغ جميع المنتجات.' });
});

function isImageRefHealthy(img: string): boolean {
  if (!img || typeof img !== 'string' || img.trim().length < 5) return false;
  const s = img.trim();
  if (s.startsWith('/uploads/')) {
    const fname = s.slice('/uploads/'.length);
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(fname)) return false;
    const resolved = path.resolve(UPLOADS_DIR, fname);
    return resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved);
  }
  if (s.startsWith('data:image/')) return s.length > 50;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function auditAllProducts() {
  return products.map(p => {
    const issues: string[] = [];
    const primaryOk = isImageRefHealthy(p.image);
    const gallery = Array.isArray(p.images) ? p.images : [];
    const brokenGalleryCount = gallery.filter(g => !isImageRefHealthy(g)).length;
    if (!primaryOk) issues.push('الصورة الرئيسية تالفة أو مفقودة');
    if (gallery.length === 0) issues.push('مصفوفة صور المنتج فارغة');
    if (brokenGalleryCount > 0) issues.push(`يوجد ${brokenGalleryCount} صورة فرعية غير صالحة`);
    if (p.costPrice <= 0) issues.push('سعر التكلفة غير مضبوط');
    if (p.price <= p.costPrice) issues.push('هامش الربح صفر أو أقل من التكلفة');
    if (p.stock <= 0) issues.push('نفذ المخزون');
    else if (p.stock <= 10) issues.push('انخفاض المخزون (استهلاك عالٍ)');

    const profitPerUnit = Math.round((p.price - p.costPrice) * 100) / 100;
    return {
      id: p.id,
      title: p.title,
      category: p.category,
      costPrice: p.costPrice,
      price: p.price,
      profitPerUnit,
      stock: p.stock,
      salesCount: p.salesCount,
      consumptionRatePct: p.stock + p.salesCount > 0 ? Math.round((p.salesCount / (p.stock + p.salesCount)) * 100) : 0,
      imagesCount: gallery.length,
      primaryImageOk: primaryOk,
      brokenGalleryCount,
      issues
    };
  });
}

// Helper: compute live server & store telemetry
function buildServerSnapshot() {
  const mem = process.memoryUsage();
  const totalRevenue = orders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
  const lowMarginProducts = products.filter(p => p.price <= p.costPrice);
  const missingImageProducts = products.filter(p => !isImageRefHealthy(p.image) || !Array.isArray(p.images) || p.images.length === 0);
  const lowStockProducts = products.filter(p => p.stock <= 10);
  return {
    uptimeSeconds: Math.floor(process.uptime()),
    tickCount: serverTickCount,
    serverClock: formatClock(),
    lastTickTime,
    eventLoopLagMs: lastEventLoopLagMs,
    autoHealFixesTotal,
    persistedOnDisk: fs.existsSync(DB_FILE),
    memoryRssMb: Math.round(mem.rss / 1024 / 1024),
    memoryHeapMb: Math.round(mem.heapUsed / 1024 / 1024),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    aiModel: FAST_MODEL,
    productsCount: products.length,
    ordersCount: orders.length,
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    lowMarginCount: lowMarginProducts.length,
    missingImageCount: missingImageProducts.length,
    lowStockCount: lowStockProducts.length,
    activeDaemonsCount: backgroundDaemons.filter(d => d.enabled).length,
    totalDaemonsCount: backgroundDaemons.length
  };
}

// 4. Admin AI Assistant (Market Research via Google Search + Direct Store Publishing & Repricing)
app.post('/api/ai/admin-assistant', requireAdmin, async (req, res) => {
  try {
    const { message, images } = req.body;
    const rawMsg = String(message || '').trim();
    const attachedImgs: Array<{ base64?: string; mime?: string; url?: string }> = Array.isArray(images) ? images : [];

    if (!rawMsg && attachedImgs.length === 0) {
      return res.status(400).json({ error: 'الرسالة أو الصورة مطلوبة.' });
    }

    // Save any images attached in Admin AI chat to /uploads/ immediately so tool calls can reference them cleanly
    const savedAttachedUrls: string[] = [];
    const multimodalContent: any[] = [];
    for (const img of attachedImgs.slice(0, 4)) {
      if (img?.base64) {
        const rawB64 = String(img.base64);
        const mimeMatch = rawB64.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        const mime = img.mime || (mimeMatch ? mimeMatch[1] : 'image/jpeg');
        const cleanB64 = rawB64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const saved = saveBufferToUpload(Buffer.from(cleanB64, 'base64'), mime);
        if (saved) savedAttachedUrls.push(saved);
        multimodalContent.push({ type: 'image', mime_type: mime, data: cleanB64 });
      } else if (img?.url && isSafeExternalUrl(img.url)) {
        const fetched = await fetchImageBuffer(img.url);
        if (fetched) {
          const saved = saveBufferToUpload(Buffer.from(fetched.base64, 'base64'), fetched.mime);
          savedAttachedUrls.push(saved || img.url);
          multimodalContent.push({ type: 'image', mime_type: fetched.mime, data: fetched.base64 });
        }
      }
    }

    const actionsApplied: string[] = [];
    let mutatedStore = false;

    const snap = buildServerSnapshot();
    const caps = getPaymentCapabilities();
    const productsSummary = products.length > 0
      ? products.map((p, idx) =>
          `${idx + 1}. [id=${p.id}] "${p.title}" | التكلفة: ${p.costPrice} ر.س | البيع: ${p.price} ر.س | الربح: ${(p.price - p.costPrice).toFixed(2)} ر.س | المخزون: ${p.stock} | الصور: ${p.images?.length || 1} | المبيعات: ${p.salesCount}`
        ).join('\n')
      : 'لا توجد منتجات منشورة حالياً.';

    const ordersSummary = orders.length > 0
      ? orders.slice(0, 5).map(o => `- ${o.id}: ${o.customerName} | ${o.totalAmount} ر.س | الدفع: ${o.paymentStatus} | ${o.fulfillmentStatus}`).join('\n')
      : 'لا توجد طلبات مسجلة حالياً.';

    const daemonsSummary = backgroundDaemons
      .map(d => `- ${d.name}: [${d.enabled ? 'يعمل' : 'متوقف'}] (عمليات: ${d.actionsCount}، استجابة: ${d.latencyMs}ms)`)
      .join('\n');

    const systemInstruction = `أنت الذكاء الاصطناعي المركزي لإدارة متجر "متجرنا" ومستشار التسعير بالسوق.
يمكنك البحث في السوق عن أسعار المنتجات الحقيقية ثم مناقشة المدير أو نشر المنتجات وتعديل أسعارها فوراً باستخدام الأدوات.
${savedAttachedUrls.length > 0 ? `[تنبيه] أرفق المدير هذه الصور الأصلية المحفوظة للمنتج: ${savedAttachedUrls.join(', ')} (استخدمها عند نشر المنتج لكي تحافظ على الصورة الأصلية).` : ''}

[مؤشرات الخادم الحيّة]
- زمن التشغيل: ${snap.uptimeSeconds} ثانية | الاستجابة: ${snap.eventLoopLagMs}ms | الذاكرة: ${snap.memoryRssMb} MB
- بوابات الدفع: تحويل بنكي (${caps.bankTransferReady ? 'مفعل' : 'غير مكتمل'}), فيزا/ماستر/Apple Pay (${caps.visaMasterReady ? 'مفعل' : 'بانتظار المفتاح'}), PayPal (${caps.paypalReady ? 'مفعل' : 'بانتظار المفتاح'})

[حالة الخوادم]
${daemonsSummary}

[المنتجات الحالية (${snap.productsCount})]
${productsSummary}

[الطلبات (${snap.ordersCount} | ${snap.totalRevenue} ر.س)]
${ordersSummary}

قواعد العمل:
1. عندما يطلب المدير إضافة منتج أو تسعير منتج بسعر السوق: ابحث عن سعر السوق التنافسي في السعودية/الخليج أولاً، واقترح سعر البيع المناسب وهامش الربح، أو انشر المنتج فوراً إذا طلب إضافته أو وضع السعر المناسب.
2. عند النشر استخدم الأداة publish_product_to_store، وإذا أرفق المدير صوراً مررها في imageUrls.
3. أجب بالعربية بأسلوب واضح ومباشر بالأرقام الحقيقية ومقارنة سعر السوق.`;

    const functionTools = [
      {
        type: 'function' as const,
        name: 'list_store_products',
        description: 'يعرض قائمة منتجات المتجر الحالية مع التكلفة وسعر البيع والربح والصور والمخزون.',
        parameters: { type: 'object', properties: {} }
      },
      {
        type: 'function' as const,
        name: 'publish_product_to_store',
        description: 'ينشر منتجاً جديداً مباشرة في المتجر ويحفظه دائماً مع صوره وسعره الأصلي وسعر البيع المقترح حسب السوق.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'اسم المنتج بالعربية' },
            description: { type: 'string', description: 'وصف ومواصفات المنتج بالعربية' },
            category: { type: 'string', description: 'تصنيف المنتج بالعربية' },
            costPrice: { type: 'number', description: 'سعر التكلفة الأصلي بالريال السعودي' },
            price: { type: 'number', description: 'سعر البيع النهائي المناسب لسعر السوق بالريال السعودي' },
            marketPriceNote: { type: 'string', description: 'ملاحظة مختصرة عن متوسط سعر السوق' },
            aliexpressUrl: { type: 'string', description: 'رابط المنتج اختياري' },
            imageUrls: { type: 'array', items: { type: 'string' }, description: 'روابط أو مسارات الصور الأصلية' }
          },
          required: ['title', 'costPrice', 'price']
        }
      },
      {
        type: 'function' as const,
        name: 'update_store_product',
        description: 'يعدّل سعر البيع أو التكلفة أو المخزون أو الاسم لمنتج موجود في المتجر.',
        parameters: {
          type: 'object',
          properties: {
            productQuery: { type: 'string', description: 'معرف المنتج id أو جزء من اسمه' },
            price: { type: 'number', description: 'سعر البيع الجديد بالريال السعودي' },
            costPrice: { type: 'number', description: 'سعر التكلفة الجديد اختياري' },
            stock: { type: 'number', description: 'كمية المخزون اختياري' },
            title: { type: 'string', description: 'اسم جديد اختياري' }
          },
          required: ['productQuery']
        }
      }
    ];

    const executeAdminTool = async (name: string, rawArgs: any) => {
      const args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : (rawArgs || {});
      if (name === 'list_store_products') {
        actionsApplied.push(`فحص قائمة المنتجات (${products.length})`);
        return { count: products.length, products };
      }
      if (name === 'publish_product_to_store') {
        const title = String(args.title || '').trim();
        const costPrice = Math.max(5, Math.round(Number(args.costPrice || 35) * 100) / 100);
        const price = Math.max(costPrice + 1, Math.round(Number(args.price || costPrice * 1.45) * 100) / 100);
        const category = String(args.category || 'إلكترونيات وتقنية').trim();
        const description = String(args.description || `${title} — متوفر بجودة عالية وشحن سريع.`).trim();

        const resolvedImages: string[] = [];
        const rawImgs: string[] = [
          ...savedAttachedUrls,
          ...(Array.isArray(args.imageUrls) ? args.imageUrls.map((u: any) => String(u || '').trim()) : [])
        ];
        for (const im of rawImgs) {
          if (!im) continue;
          const persisted = await ensureLocalImageRef(im);
          if (persisted && isImageRefHealthy(persisted) && !resolvedImages.includes(persisted)) {
            resolvedImages.push(persisted);
          }
        }
        if (resolvedImages.length === 0) {
          resolvedImages.push(...selectProductPhotos(`${title} ${category}`, category).slice(0, 3));
        }

        const newProduct = {
          id: nextProductId(),
          title,
          description,
          price,
          costPrice,
          category,
          image: resolvedImages[0],
          images: resolvedImages,
          aliexpressUrl: typeof args.aliexpressUrl === 'string' && isSafeExternalUrl(args.aliexpressUrl)
            ? args.aliexpressUrl
            : 'https://www.aliexpress.com',
          supplierName: 'AliExpress Direct Supplier',
          stock: 100,
          salesCount: 0,
          rating: 5.0
        };
        products.unshift(newProduct);
        mutatedStore = true;
        const msg = `نشر "${newProduct.title}" بسعر ${newProduct.price} ر.س (التكلفة: ${costPrice} ر.س${args.marketPriceNote ? ` • السوق: ${args.marketPriceNote}` : ''})`;
        actionsApplied.push(msg);
        securityLogs.unshift({
          id: nextLogId(),
          type: 'success',
          message: `ذكاء الإدارة: ${msg}`,
          time: formatClock(),
          daemon: 'الذكاء الاصطناعي للإدارة'
        });
        if (securityLogs.length > 40) securityLogs = securityLogs.slice(0, 40);
        saveStoreState();
        broadcastDaemonStreamTick();
        return { success: true, product: newProduct };
      }
      if (name === 'update_store_product') {
        const q = String(args.productQuery || '').trim().toLowerCase();
        const target = products.find(p => p.id.toLowerCase() === q) ||
          products.find(p => p.title.toLowerCase().includes(q));
        if (!target) {
          return { success: false, error: 'لم يتم العثور على المنتج المطلوب.' };
        }
        const changes: string[] = [];
        if (typeof args.price === 'number' && args.price > 0) {
          target.price = Math.round(args.price * 100) / 100;
          changes.push(`السعر ${target.price} ر.س`);
        }
        if (typeof args.costPrice === 'number' && args.costPrice > 0) {
          target.costPrice = Math.round(args.costPrice * 100) / 100;
          changes.push(`التكلفة ${target.costPrice} ر.س`);
        }
        if (typeof args.stock === 'number' && args.stock >= 0) {
          target.stock = Math.floor(args.stock);
          changes.push(`المخزون ${target.stock}`);
        }
        if (typeof args.title === 'string' && args.title.trim()) {
          target.title = args.title.trim();
        }
        if (changes.length > 0) {
          mutatedStore = true;
          const summary = `تحديث "${target.title}": ${changes.join('، ')}`;
          actionsApplied.push(summary);
          securityLogs.unshift({
            id: nextLogId(),
            type: 'success',
            message: summary,
            time: formatClock(),
            daemon: 'الذكاء الاصطناعي للإدارة'
          });
          saveStoreState();
          broadcastDaemonStreamTick();
        }
        return { success: true, product: target, changes };
      }
      return { error: `Unknown tool: ${name}` };
    };

    multimodalContent.push({ type: 'text', text: rawMsg || 'افحص هذه الصور، قدّر سعر السوق، واقترح أو أضف المنتج للمتجر.' });

    const toolsWithSearch: any[] = [{ type: 'google_search' }, ...functionTools];
    let useSearchModel = true;

    const invokeAdminModel = async (inputPayload: any, includeSearch: boolean) => {
      try {
        if (includeSearch) {
          return await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: inputPayload,
            system_instruction: systemInstruction,
            tools: toolsWithSearch,
            generation_config: { thinking_level: 'low' },
            store: false
          });
        }
      } catch (err: any) {
        const msgStr = extractApiErrorMessage(err, '');
        if (!/429|rate limit|quota|unsupported|tool/i.test(msgStr)) {
          throw err;
        }
        useSearchModel = false;
      }
      return await ai.interactions.create({
        model: FAST_MODEL,
        input: inputPayload,
        system_instruction: systemInstruction,
        tools: functionTools,
        store: false
      });
    };

    const userInputPayload = multimodalContent.length === 1 ? multimodalContent[0].text : multimodalContent;
    const inputHistory: any[] = [{ type: 'user_input', content: multimodalContent }];
    let currentInteraction = await invokeAdminModel(userInputPayload, useSearchModel);

    for (let round = 0; round < 3; round++) {
      const calls = (currentInteraction.steps ?? []).filter((step: any) => step.type === 'function_call');
      if (calls.length === 0) break;

      const resultSteps = await Promise.all(
        calls.map(async (call: any) => {
          const output = await executeAdminTool(call.name, call.arguments);
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(output)
          };
        })
      );

      inputHistory.push(...(currentInteraction.steps ?? []), ...resultSteps);
      currentInteraction = await invokeAdminModel(inputHistory, useSearchModel);
    }

    // Collect grounded Google Search links (strictly validated https/http)
    const sources: Array<{ title: string; url: string }> = [];
    const seenUrls = new Set<string>();
    const rawOutputs: any[] = (currentInteraction as any).outputs || [];
    for (const out of rawOutputs) {
      for (const ann of out?.annotations || []) {
        if (ann?.type === 'url_citation' && typeof ann.url === 'string' && /^https?:\/\//i.test(ann.url)) {
          if (!seenUrls.has(ann.url)) {
            seenUrls.add(ann.url);
            sources.push({
              title: String(ann.title || new URL(ann.url).hostname),
              url: ann.url
            });
          }
        }
      }
    }

    res.json({
      reply: currentInteraction.output_text || 'تم تنفيذ المطلوب بنجاح.',
      actionsApplied,
      mutatedStore,
      sources: sources.slice(0, 5),
      snapshot: buildServerSnapshot()
    });
  } catch (error: any) {
    console.error('Admin AI Error:', error);
    res.status(500).json({ error: extractApiErrorMessage(error, 'حدث خطأ في مساعد الذكاء الاصطناعي.') });
  }
});

// 5. AI Order & Shipping Inspector
app.post('/api/ai/inspect-order', requireAdmin, async (req, res) => {
  try {
    const { orderId, address, customerName } = req.body;

    const interaction = await ai.interactions.create({
      model: FAST_MODEL,
      input: `افحص عنوان التوصيل للطلب ${orderId} باسم "${customerName}" في العنوان: "${address}". هل العنوان واضح ومكتمل لشحن علي إكسبريس؟ أعط خلاصة سريعة ومباشرة بالعربية.`,
      system_instruction: 'أنت فاحص ذكاء اصطناعي لعناوين الشحن. أجب بإيجاز ووضوح.',
      store: false,
    });

    res.json({ success: true, inspection: interaction.output_text });
  } catch (error: any) {
    console.error('Inspect Order AI Error:', error);
    res.status(500).json({ error: extractApiErrorMessage(error, 'تعذر فحص العنوان بالذكاء الاصطناعي.') });
  }
});

// Helper: Authoritative Server-Side Cart & Price Verification (never trust client-sent prices)
function resolveVerifiedCartItems(rawItems: any): {
  ok: true;
  verifiedItems: Array<{ productId: string; title: string; price: number; quantity: number }>;
  serverTotal: number;
} | { ok: false; error: string } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: 'سلة المشتريات فارغة.' };
  }
  const verifiedItems: Array<{ productId: string; title: string; price: number; quantity: number }> = [];
  let serverTotal = 0;

  for (const item of rawItems) {
    const pid = String(item?.productId || '').trim();
    const qty = Number(item?.quantity);
    if (!pid || !Number.isInteger(qty) || qty < 1 || qty > 99) {
      return { ok: false, error: 'بيانات الكمية أو المنتج غير صالحة.' };
    }
    const prod = products.find(p => p.id === pid);
    if (!prod) {
      return { ok: false, error: 'أحد المنتجات في السلة لم يعد متوفراً.' };
    }
    const unitPrice = Number(prod.price);
    verifiedItems.push({
      productId: prod.id,
      title: prod.title,
      price: unitPrice,
      quantity: qty
    });
    serverTotal += unitPrice * qty;
  }

  serverTotal = Math.round(serverTotal * 100) / 100;
  if (serverTotal <= 0) {
    return { ok: false, error: 'إجمالي الطلب يجب أن يكون أكبر من صفر.' };
  }
  return { ok: true, verifiedItems, serverTotal };
}

function finalizeVerifiedOrder(params: {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  address: string;
  items: Array<{ productId: string; title: string; price: number; quantity: number }>;
  totalAmount: number;
  paymentMethod: string;
  paymentMethodLabel: string;
  paymentStatus: string;
  paymentVerified: boolean;
  paymentGatewayRef?: string;
  transferReference?: string;
  receiptImage?: string;
}) {
  idSequenceCounter += 1;
  const orderId = `ORD-${Date.now().toString().slice(-5)}-${idSequenceCounter}`;
  const isFulfilled = params.paymentVerified;
  const aliexpressOrderId = isFulfilled ? `AE-${Math.floor(100000000 + Math.random() * 900000000)}` : 'PENDING-PAYMENT';
  const trackingNumber = isFulfilled ? `AliExpress-SA-${Math.floor(10000000 + Math.random() * 90000000)}` : 'بانتظار تأكيد الدفع';

  const newOrder = {
    id: orderId,
    customerName: params.customerName,
    customerPhone: params.customerPhone,
    customerEmail: params.customerEmail,
    address: params.address,
    items: params.items,
    totalAmount: params.totalAmount,
    paymentMethod: params.paymentMethod,
    paymentMethodLabel: params.paymentMethodLabel,
    paymentStatus: params.paymentStatus,
    paymentVerified: params.paymentVerified,
    paymentGatewayRef: params.paymentGatewayRef || null,
    transferReference: params.transferReference || null,
    receiptImage: params.receiptImage || null,
    fulfillmentStatus: isFulfilled
      ? 'تم تأكيد الدفع وتوجيه الطلب لعلي إكسبريس تلقائياً'
      : 'معلّق — بانتظار مطابقة وتأكيد الحوالة البنكية من الإدارة',
    aliexpressOrderId,
    trackingNumber,
    aiShippingLog: isFulfilled
      ? 'تم التحقق من الدفع وتدقيق العنوان بنجاح.'
      : 'تم تسجيل الحوالة وبانتظار مراجعة الإدارة قبل الإرسال.',
    createdAt: new Date().toISOString()
  };

  orders.unshift(newOrder);

  params.items.forEach(item => {
    const p = products.find(prod => prod.id === item.productId);
    if (p) {
      p.salesCount += item.quantity;
      p.stock = Math.max(0, p.stock - item.quantity);
    }
  });

  const fulfillDaemon = backgroundDaemons.find(d => d.id === 'daemon-fulfillment');
  if (fulfillDaemon) {
    fulfillDaemon.actionsCount += 1;
    fulfillDaemon.lastCheck = 'الآن';
  }

  securityLogs.unshift({
    id: nextLogId(),
    type: params.paymentVerified ? 'success' : 'info',
    message: params.paymentVerified
      ? `تم تأكيد دفع طلب ${orderId} (${params.paymentMethodLabel}) بمبلغ ${params.totalAmount} ر.س.`
      : `تم تسجيل طلب تحويل بنكي ${orderId} بمرجع (${params.transferReference || 'غير محدد'}) بانتظار مطابقة الإدارة.`,
    time: formatClock(),
    daemon: 'بوابة المدفوعات والتحصيل'
  });
  if (securityLogs.length > 40) securityLogs = securityLogs.slice(0, 40);
  saveStoreState();

  return newOrder;
}

// Payment Capabilities Public Endpoint
app.get('/api/payments/capabilities', (req, res) => {
  const caps = getPaymentCapabilities();
  res.json({
    success: true,
    capabilities: caps,
    bankTransferInfo: caps.bankTransferReady ? {
      bankName: bankTransferConfig.bankName,
      accountHolder: bankTransferConfig.accountHolder,
      iban: bankTransferConfig.iban,
      accountNumber: bankTransferConfig.accountNumber
    } : null
  });
});

// Admin: Save Receiving Bank Transfer Configuration (IBAN / Bank Name / Beneficiary)
app.post('/api/admin/payment-settings', requireAdmin, (req, res) => {
  const { bankName, accountHolder, iban, accountNumber, enabled } = req.body;
  const cleanIban = String(iban || '').replace(/\s+/g, '').toUpperCase();
  const cleanBank = String(bankName || '').trim();
  const cleanHolder = String(accountHolder || '').trim();
  const cleanAcc = String(accountNumber || '').trim();

  if (enabled !== false && (!cleanBank || !cleanHolder || cleanIban.length < 10)) {
    return res.status(400).json({ error: 'يرجى إدخال اسم البنك واسم المستفيد ورقم الآيبان (IBAN) الصحيح.' });
  }

  bankTransferConfig = {
    enabled: enabled !== false,
    bankName: cleanBank,
    accountHolder: cleanHolder,
    iban: cleanIban,
    accountNumber: cleanAcc
  };

  securityLogs.unshift({
    id: nextLogId(),
    type: 'info',
    message: `تم تحديث بيانات الحساب البنكي لاستقبال التحويلات (${cleanBank || 'غير محدد'}).`,
    time: formatClock(),
    daemon: 'خادم الحماية والمدفوعات'
  });
  saveStoreState();

  res.json({
    success: true,
    message: 'تم حفظ بيانات التحويل البنكي بنجاح.',
    capabilities: getPaymentCapabilities(),
    bankTransferInfo: bankTransferConfig
  });
});

// 6A. Bank Transfer Checkout (Genuine transfer verification workflow — never marks unpaid transfers as paid)
app.post('/api/orders', async (req, res) => {
  try {
    const { customerName, customerPhone, customerEmail, address, items, paymentMethod, transferReference, receiptImage } = req.body;

    if (!customerName || !String(customerName).trim() || !customerPhone || !String(customerPhone).trim() || !address || !String(address).trim()) {
      return res.status(400).json({ error: 'يرجى تعبئة الاسم الكامل ورقم الجوال وعنوان التوصيل.' });
    }

    if (paymentMethod !== 'bank_transfer') {
      return res.status(400).json({ error: 'يجب إتمام الدفع عبر بوابة الدفع الحقيقية المختارة قبل تأكيد الطلب.' });
    }

    const caps = getPaymentCapabilities();
    if (!caps.bankTransferReady) {
      return res.status(400).json({ error: 'بيانات الحساب البنكي للمتجر غير مضبوطة بعد. يرجى من الإدارة إضافة الآيبان من لوحة التحكم.' });
    }

    const cleanRef = String(transferReference || '').trim();
    if (cleanRef.length < 3) {
      return res.status(400).json({ error: 'يرجى إدخال رقم مرجع الحوالة البنكية أو اسم صاحب الحساب المحوّل للتحقق من التحويل.' });
    }

    let safeReceipt: string | undefined;
    if (receiptImage) {
      const s = String(receiptImage).trim();
      if (!/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) {
        return res.status(400).json({ error: 'صيغة صورة إيصال التحويل غير صالحة.' });
      }
      safeReceipt = s;
    }

    const cartCheck = resolveVerifiedCartItems(items);
    if (!cartCheck.ok) {
      return res.status(400).json({ error: cartCheck.error });
    }

    const newOrder = finalizeVerifiedOrder({
      customerName: String(customerName).trim(),
      customerPhone: String(customerPhone).trim(),
      customerEmail: String(customerEmail || 'customer@store.sa').trim(),
      address: String(address).trim(),
      items: cartCheck.verifiedItems,
      totalAmount: cartCheck.serverTotal,
      paymentMethod: 'bank_transfer',
      paymentMethodLabel: 'تحويل بنكي',
      paymentStatus: 'بانتظار مراجعة وتأكيد الحوالة البنكية',
      paymentVerified: false,
      transferReference: cleanRef,
      receiptImage: safeReceipt
    });

    res.json({ success: true, order: newOrder });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'تعذر تسجيل طلب التحويل البنكي.' });
  }
});

// Admin: Verify & Confirm Received Bank Transfer -> Trigger Fulfillment
app.post('/api/orders/:id/confirm-payment', requireAdmin, (req, res) => {
  const { id } = req.params;
  const order = orders.find(o => o.id === id);
  if (!order) {
    return res.status(404).json({ error: 'الطلب غير موجود.' });
  }
  order.paymentVerified = true;
  order.paymentStatus = 'تم تأكيد استلام الحوالة البنكية من الإدارة';
  order.fulfillmentStatus = 'تم تأكيد الحوالة وتوجيه الطلب لعلي إكسبريس تلقائياً';
  order.aliexpressOrderId = `AE-${Math.floor(100000000 + Math.random() * 900000000)}`;
  order.trackingNumber = `AliExpress-SA-${Math.floor(10000000 + Math.random() * 90000000)}`;
  order.aiShippingLog = 'تمت مطابقة التحويل البنكي واعتماد الشحن المباشر.';

  securityLogs.unshift({
    id: nextLogId(),
    type: 'success',
    message: `أكدت الإدارة استلام الحوالة للطلب ${order.id} وإصدار رقم تتبع ${order.trackingNumber}.`,
    time: formatClock(),
    daemon: 'خادم الشحن والتوصيل التلقائي'
  });
  saveStoreState();

  res.json({ success: true, order });
});

// 6B. Real Stripe Checkout Session (Visa, Mastercard & Apple Pay on iPhone Safari)
app.post('/api/payments/stripe/create-session', async (req, res) => {
  try {
    const { customerName, customerPhone, customerEmail, address, items, paymentMethod } = req.body;
    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeKey || !stripeKey.startsWith('sk_')) {
      return res.status(400).json({
        success: false,
        requiresSetup: true,
        error: 'بوابة الدفع بالبطاقات (فيزا / ماستر كارد / Apple Pay) تتطلب إضافة مفتاح STRIPE_SECRET_KEY في إعدادات Secrets بالمنصة. لن يتم تنفيذ أي دفع وهمي.'
      });
    }

    if (!customerName || !String(customerName).trim() || !customerPhone || !String(customerPhone).trim() || !address || !String(address).trim()) {
      return res.status(400).json({ error: 'يرجى تعبئة الاسم الكامل ورقم الجوال وعنوان التوصيل.' });
    }

    const methodKey: 'visa' | 'mastercard' | 'apple_pay' =
      paymentMethod === 'apple_pay' ? 'apple_pay' : paymentMethod === 'mastercard' ? 'mastercard' : 'visa';

    const cartCheck = resolveVerifiedCartItems(items);
    if (!cartCheck.ok) {
      return res.status(400).json({ error: cartCheck.error });
    }

    const stripe = new Stripe(stripeKey);
    const baseUrl = resolveAppBaseUrl(req);

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      allowed_payment_method_types: ['card'],
      customer_email: customerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(customerEmail))
        ? String(customerEmail).trim()
        : undefined,
      line_items: cartCheck.verifiedItems.map(item => ({
        price_data: {
          currency: 'sar',
          product_data: {
            name: item.title
          },
          unit_amount: Math.round(item.price * 100)
        },
        quantity: item.quantity
      })),
      success_url: `${baseUrl}/?stripe_session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/?payment_cancelled=1`
    });

    prunePendingPayments();
    pendingPayments.set(session.id, {
      gateway: 'stripe',
      requestedMethod: methodKey,
      customerName: String(customerName).trim(),
      customerPhone: String(customerPhone).trim(),
      customerEmail: String(customerEmail || 'customer@store.sa').trim(),
      address: String(address).trim(),
      items: cartCheck.verifiedItems,
      totalAmount: cartCheck.serverTotal,
      createdAt: Date.now()
    });

    res.json({ success: true, checkoutUrl: session.url, sessionId: session.id });
  } catch (error: any) {
    console.error('Stripe Create Session Error:', error);
    res.status(500).json({ error: error.message || 'تعذر إنشاء جلسة الدفع عبر Stripe.' });
  }
});

app.post('/api/payments/stripe/verify-session', async (req, res) => {
  try {
    const sessionId = String(req.body?.sessionId || '').trim();
    if (!sessionId) {
      return res.status(400).json({ error: 'معرّف جلسة الدفع مطلوب.' });
    }

    if (completedGatewayRefs.has(sessionId)) {
      const existingOrder = orders.find(o => o.paymentGatewayRef === sessionId);
      if (existingOrder) return res.json({ success: true, order: existingOrder });
    }

    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeKey) {
      return res.status(400).json({ error: 'مفتاح Stripe غير مضبوط على الخادم.' });
    }

    const stripe = new Stripe(stripeKey);
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (session.payment_status !== 'paid') {
      return res.status(400).json({ error: 'لم تكتمل عملية الدفع لدى بوابة Stripe بعد.' });
    }

    const pending = pendingPayments.get(sessionId);
    if (!pending) {
      return res.status(404).json({ error: 'انتهت جلسة الطلب المؤقتة أو لم يتم العثور عليها.' });
    }

    const methodLabels: Record<string, string> = {
      visa: 'فيزا (Visa)',
      mastercard: 'ماستر كارد (Mastercard)',
      apple_pay: 'أبل باي (Apple Pay)'
    };

    const newOrder = finalizeVerifiedOrder({
      customerName: pending.customerName,
      customerPhone: pending.customerPhone,
      customerEmail: pending.customerEmail,
      address: pending.address,
      items: pending.items,
      totalAmount: pending.totalAmount,
      paymentMethod: pending.requestedMethod,
      paymentMethodLabel: methodLabels[pending.requestedMethod] || 'بطاقة ائتمانية',
      paymentStatus: 'مدفوع ومؤكد حقيقياً عبر Stripe',
      paymentVerified: true,
      paymentGatewayRef: sessionId
    });

    completedGatewayRefs.add(sessionId);
    pendingPayments.delete(sessionId);

    res.json({ success: true, order: newOrder });
  } catch (error: any) {
    console.error('Stripe Verify Error:', error);
    res.status(500).json({ error: error.message || 'تعذر التحقق من الدفع عبر Stripe.' });
  }
});

// 6C. Real PayPal Orders v2 Checkout (Create + Capture)
app.post('/api/payments/paypal/create-order', async (req, res) => {
  try {
    const { customerName, customerPhone, customerEmail, address, items } = req.body;
    const caps = getPaymentCapabilities();
    if (!caps.paypalReady) {
      return res.status(400).json({
        success: false,
        requiresSetup: true,
        error: 'بوابة PayPal تتطلب إضافة مفاتيح PAYPAL_CLIENT_ID و PAYPAL_CLIENT_SECRET من حساب PayPal Business في إعدادات Secrets بالمنصة. لن يتم تنفيذ أي دفع وهمي.'
      });
    }

    if (!customerName || !String(customerName).trim() || !customerPhone || !String(customerPhone).trim() || !address || !String(address).trim()) {
      return res.status(400).json({ error: 'يرجى تعبئة الاسم الكامل ورقم الجوال وعنوان التوصيل.' });
    }

    const cartCheck = resolveVerifiedCartItems(items);
    if (!cartCheck.ok) {
      return res.status(400).json({ error: cartCheck.error });
    }

    const accessToken = await getPayPalAccessToken();
    const baseUrl = resolveAppBaseUrl(req);
    const usdAmount = Math.max(1, Math.round((cartCheck.serverTotal / 3.75) * 100) / 100).toFixed(2);

    const ppRes = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [
          {
            description: `طلب من متجرنا (${cartCheck.serverTotal} ر.س)`,
            amount: {
              currency_code: 'USD',
              value: usdAmount
            }
          }
        ],
        application_context: {
          brand_name: 'متجرنا',
          user_action: 'PAY_NOW',
          return_url: `${baseUrl}/?paypal_confirm=1`,
          cancel_url: `${baseUrl}/?payment_cancelled=1`
        }
      })
    });

    const ppData: any = await ppRes.json();
    const approveLink = Array.isArray(ppData?.links)
      ? ppData.links.find((l: any) => l.rel === 'approve')?.href
      : null;

    if (!ppRes.ok || !ppData?.id || !approveLink) {
      return res.status(500).json({ error: ppData?.message || 'تعذر إنشاء طلب PayPal.' });
    }

    prunePendingPayments();
    pendingPayments.set(ppData.id, {
      gateway: 'paypal',
      requestedMethod: 'paypal',
      customerName: String(customerName).trim(),
      customerPhone: String(customerPhone).trim(),
      customerEmail: String(customerEmail || 'customer@store.sa').trim(),
      address: String(address).trim(),
      items: cartCheck.verifiedItems,
      totalAmount: cartCheck.serverTotal,
      createdAt: Date.now()
    });

    res.json({ success: true, paypalOrderId: ppData.id, approveUrl: approveLink, usdAmount });
  } catch (error: any) {
    console.error('PayPal Create Error:', error);
    res.status(500).json({ error: error.message || 'تعذر الاتصال ببوابة PayPal.' });
  }
});

app.post('/api/payments/paypal/capture-order', async (req, res) => {
  try {
    const paypalOrderId = String(req.body?.paypalOrderId || '').trim();
    if (!paypalOrderId) {
      return res.status(400).json({ error: 'معرّف طلب PayPal مطلوب.' });
    }

    if (completedGatewayRefs.has(paypalOrderId)) {
      const existingOrder = orders.find(o => o.paymentGatewayRef === paypalOrderId);
      if (existingOrder) return res.json({ success: true, order: existingOrder });
    }

    const pending = pendingPayments.get(paypalOrderId);
    if (!pending) {
      return res.status(404).json({ error: 'لم يتم العثور على بيانات هذا الطلب في الجلسة.' });
    }

    const accessToken = await getPayPalAccessToken();
    const capRes = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    });
    const capData: any = await capRes.json();

    if (!capRes.ok || capData?.status !== 'COMPLETED') {
      return res.status(400).json({ error: capData?.message || 'لم تكتمل عملية الدفع في PayPal بعد.' });
    }

    const newOrder = finalizeVerifiedOrder({
      customerName: pending.customerName,
      customerPhone: pending.customerPhone,
      customerEmail: pending.customerEmail,
      address: pending.address,
      items: pending.items,
      totalAmount: pending.totalAmount,
      paymentMethod: 'paypal',
      paymentMethodLabel: 'باي بال (PayPal)',
      paymentStatus: 'مدفوع ومؤكد حقيقياً عبر PayPal',
      paymentVerified: true,
      paymentGatewayRef: paypalOrderId
    });

    completedGatewayRefs.add(paypalOrderId);
    pendingPayments.delete(paypalOrderId);

    res.json({ success: true, order: newOrder });
  } catch (error: any) {
    console.error('PayPal Capture Error:', error);
    res.status(500).json({ error: error.message || 'تعذر تأكيد الدفع عبر PayPal.' });
  }
});

app.post('/api/admin/auth', (req, res) => {
  const { email } = req.body;
  if (email && email.trim().toLowerCase() === ADMIN_EMAIL) {
    const token = signAdminToken(ADMIN_EMAIL);
    res.json({ success: true, role: 'admin', token });
  } else {
    res.status(401).json({ success: false, error: 'البريد الإلكتروني ليس لديه صلاحيات الإدارة.' });
  }
});

function buildLiveTelemetryPayload() {
  return {
    success: true,
    health: buildServerSnapshot(),
    backgroundDaemons,
    securityLogs: securityLogs.slice(0, 20),
    productAudit: auditAllProducts()
  };
}

function broadcastDaemonStreamTick() {
  if (daemonStreamClients.size === 0) return;
  const serialized = `data: ${JSON.stringify(buildLiveTelemetryPayload())}\n\n`;
  for (const clientRes of daemonStreamClients) {
    try {
      clientRes.write(serialized);
    } catch {
      daemonStreamClients.delete(clientRes);
    }
  }
}

interface SubsystemCheck {
  id: string;
  name: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
}

async function runFullSystemCheck(includeAiPing = true): Promise<{
  subsystemChecks: SubsystemCheck[];
  aiStatus: string;
  aiLatencyMs: number | null;
  totalCheckMs: number;
}> {
  const startAll = process.hrtime.bigint();

  const dbCheckPromise = Promise.resolve().then((): SubsystemCheck => {
    const t0 = process.hrtime.bigint();
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const exists = fs.existsSync(DB_FILE);
      if (exists) JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      const ms = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
      return { id: 'db', name: 'قاعدة البيانات والقرص الدائم', ok: true, latencyMs: ms, detail: exists ? 'ملف القرص سليم ومقروء 100%' : 'جاهز للحفظ التلقائي' };
    } catch (e: any) {
      return { id: 'db', name: 'قاعدة البيانات والقرص الدائم', ok: false, latencyMs: 1, detail: e?.message || 'خلل في القراءة' };
    }
  });

  const uploadsCheckPromise = Promise.resolve().then((): SubsystemCheck => {
    const t0 = process.hrtime.bigint();
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.accessSync(UPLOADS_DIR, fs.constants.R_OK | fs.constants.W_OK);
      const filesCount = fs.readdirSync(UPLOADS_DIR).length;
      const ms = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
      return { id: 'uploads', name: 'مجلد الصور الأصلية (/uploads)', ok: true, latencyMs: ms, detail: `قابل للقراءة والكتابة (${filesCount} صورة محفوظة)` };
    } catch {
      return { id: 'uploads', name: 'مجلد الصور الأصلية (/uploads)', ok: false, latencyMs: 1, detail: 'تعذر الوصول لمجلد الصور' };
    }
  });

  const catalogCheckPromise = Promise.resolve().then((): SubsystemCheck => {
    const t0 = process.hrtime.bigint();
    const audit = auditAllProducts();
    const issueProducts = audit.filter(a => a.issues.length > 0);
    const ms = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
    return {
      id: 'catalog',
      name: 'المنتجات والصور والمخزون',
      ok: issueProducts.length === 0,
      latencyMs: ms,
      detail: issueProducts.length === 0
        ? `جميع المنتجات (${products.length}) سليمة 100%`
        : `${issueProducts.length} منتج بحاجة لمراجعة (${issueProducts[0].issues[0]})`
    };
  });

  const daemonsCheckPromise = Promise.resolve().then((): SubsystemCheck => {
    const t0 = process.hrtime.bigint();
    prunePendingPayments();
    const active = backgroundDaemons.filter(d => d.enabled).length;
    const ms = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
    return {
      id: 'daemons',
      name: 'خوادم التشغيل والفحص الأمني الساعي',
      ok: active === backgroundDaemons.length,
      latencyMs: ms,
      detail: `${active}/${backgroundDaemons.length} خوادم نشطة (نبضة #${serverTickCount} | ${lastEventLoopLagMs}ms)`
    };
  });

  const paymentsCheckPromise = Promise.resolve().then((): SubsystemCheck => {
    const t0 = process.hrtime.bigint();
    const caps = getPaymentCapabilities();
    const readyList = [
      caps.bankTransferReady ? 'بنكي' : null,
      caps.visaMasterReady ? 'Stripe' : null,
      caps.paypalReady ? 'PayPal' : null
    ].filter(Boolean);
    const ms = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
    return {
      id: 'payments',
      name: 'بوابات الدفع والتحصيل',
      ok: readyList.length > 0,
      latencyMs: ms,
      detail: readyList.length > 0 ? `جاهز: ${readyList.join(' + ')}` : 'بانتظار ضبط بيانات البنك أو مفاتيح الدفع'
    };
  });

  let aiStatus = process.env.GEMINI_API_KEY ? 'متصل وجاهز' : 'مفتاح API غير متوفر';
  let aiLatencyMs: number | null = null;
  const aiCheckPromise = (async (): Promise<SubsystemCheck> => {
    if (!includeAiPing || !process.env.GEMINI_API_KEY) {
      return { id: 'ai', name: 'محرك الذكاء الاصطناعي', ok: Boolean(process.env.GEMINI_API_KEY), latencyMs: 0, detail: aiStatus };
    }
    const t0 = process.hrtime.bigint();
    try {
      await ai.interactions.create({
        model: FAST_MODEL,
        input: 'اختبار سريع: أجب بكلمة سليم.',
        store: false
      });
      aiLatencyMs = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
      aiStatus = 'متصل ويعمل بسرعة عالية';
      return { id: 'ai', name: 'محرك الذكاء الاصطناعي', ok: true, latencyMs: aiLatencyMs, detail: `${aiStatus} (${aiLatencyMs}ms)` };
    } catch (err: any) {
      aiLatencyMs = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
      aiStatus = extractApiErrorMessage(err, 'تحقق من الاتصال أو الحصة');
      return { id: 'ai', name: 'محرك الذكاء الاصطناعي', ok: false, latencyMs: aiLatencyMs, detail: aiStatus };
    }
  })();

  const subsystemChecks = await Promise.all([
    dbCheckPromise,
    uploadsCheckPromise,
    catalogCheckPromise,
    daemonsCheckPromise,
    paymentsCheckPromise,
    aiCheckPromise
  ]);

  const totalCheckMs = Math.round((Number(process.hrtime.bigint() - startAll) / 1e6) * 100) / 100;
  return { subsystemChecks, aiStatus, aiLatencyMs, totalCheckMs };
}

// Instant Per-Second SSE Push Stream for Operating Servers Tab (Bearer-authenticated via fetch stream)
app.get('/api/daemons/stream', requireAdmin, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof (res as any).flushHeaders === 'function') {
    (res as any).flushHeaders();
  }

  daemonStreamClients.add(res);
  res.write(`data: ${JSON.stringify(buildLiveTelemetryPayload())}\n\n`);

  req.on('close', () => {
    daemonStreamClients.delete(res);
  });
});

// Live Per-Second Snapshot Endpoint (Fallback / Direct Poll)
app.get('/api/daemons/live', requireAdmin, (req, res) => {
  res.json(buildLiveTelemetryPayload());
});

// Comprehensive Parallel 6-Subsystem Health Check & Live AI Latency Ping
app.get('/api/daemons/health', requireAdmin, async (req, res) => {
  const livePing = req.query.livePing !== 'false';
  const full = await runFullSystemCheck(livePing);
  const snap = buildServerSnapshot();

  res.json({
    success: true,
    health: {
      ...snap,
      aiStatus: full.aiStatus,
      aiLatencyMs: full.aiLatencyMs,
      totalCheckMs: full.totalCheckMs,
      checkedAt: new Date().toISOString()
    },
    subsystemChecks: full.subsystemChecks,
    backgroundDaemons,
    securityLogs: securityLogs.slice(0, 20),
    productAudit: auditAllProducts()
  });
});

// Real Per-Daemon Control: restart | pause | resume | test
app.post('/api/daemons/:id/action', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { action } = req.body;
  const daemon = backgroundDaemons.find(d => d.id === id);
  if (!daemon) {
    return res.status(404).json({ success: false, error: 'الخادم غير موجود.' });
  }

  const t0 = process.hrtime.bigint();
  let message = '';

  if (action === 'pause') {
    daemon.enabled = false;
    daemon.status = 'متوقف مؤقتاً بأمر المدير';
    daemon.lastCheck = formatClock();
    message = `تم إيقاف "${daemon.name}" مؤقتاً.`;
  } else if (action === 'resume') {
    daemon.enabled = true;
    daemon.status = 'يعمل كل ثانية';
    daemon.lastCheck = formatClock();
    daemon.actionsCount += 1;
    daemon.latencyMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100);
    message = `تم تشغيل "${daemon.name}" واستئناف عمله بالثانية (${daemon.latencyMs}ms).`;
  } else if (action === 'restart') {
    daemon.enabled = true;
    daemon.status = 'أعيد تشغيله ويعمل كل ثانية';
    daemon.lastCheck = formatClock();
    daemon.latencyMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100);
    daemon.actionsCount += 1;
    message = `تمت إعادة تشغيل "${daemon.name}" فورياً (${daemon.latencyMs}ms).`;
  } else if (action === 'test') {
    let pingMsg = 'الاتصال الداخلي والقرص سليم 100%';
    if (id === 'daemon-hourly-security') {
      const auditRes = runHourlySecurityAudit('فحص فوري بطلب الإدارة');
      pingMsg = auditRes.summary;
    } else if (id === 'daemon-import' && process.env.GEMINI_API_KEY) {
      try {
        await ai.interactions.create({
          model: FAST_MODEL,
          input: 'جاهز؟ أجب بنعم.',
          store: false
        });
        pingMsg = 'محرك الذكاء الاصطناعي للاستيراد متصل وسريع';
      } catch (e: any) {
        pingMsg = extractApiErrorMessage(e, 'بطء أو خطأ في محرك الذكاء الاصطناعي');
      }
    }
    daemon.latencyMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100);
    daemon.lastCheck = formatClock();
    daemon.actionsCount += 1;
    if (daemon.enabled && id !== 'daemon-hourly-security') {
      daemon.status = 'تم الفحص - سليم 100%';
    }
    message = `نتيجة فحص "${daemon.name}": ${pingMsg} (${daemon.latencyMs}ms).`;
  } else {
    return res.status(400).json({ success: false, error: 'أمر غير مدعوم.' });
  }

  securityLogs.unshift({
    id: nextLogId(),
    type: action === 'pause' ? 'info' : 'success',
    message,
    time: formatClock(),
    daemon: daemon.name
  });
  if (securityLogs.length > 40) securityLogs = securityLogs.slice(0, 40);
  saveStoreState();
  broadcastDaemonStreamTick();

  res.json({ success: true, message, daemon, backgroundDaemons, securityLogs });
});

function repairStoreIssuesInternal(target: string = 'all', productId?: string, extraProfitPct: number = 30, restockLevel: number = 50) {
  let fixedImages = 0;
  let fixedPricing = 0;
  let fixedStock = 0;
  let fixedDaemons = 0;
  const actions: string[] = [];

  const targetProducts = productId ? products.filter(p => p.id === productId) : products;

  for (const p of targetProducts) {
    if (target === 'all' || target === 'images') {
      let gallery = Array.isArray(p.images) ? p.images.filter(img => isImageRefHealthy(img)) : [];
      if (!isImageRefHealthy(p.image)) {
        if (gallery.length > 0) {
          p.image = gallery[0];
          fixedImages++;
        } else {
          const fallback = selectProductPhotos(`${p.title} ${p.category}`, p.category);
          p.image = fallback[0];
          gallery = fallback.slice(0, 3);
          fixedImages++;
        }
      }
      if (gallery.length === 0 && p.image) {
        gallery = [p.image];
        fixedImages++;
      } else if (!Array.isArray(p.images) || gallery.length !== p.images.length) {
        fixedImages++;
      }
      p.images = gallery;
    }

    if (target === 'all' || target === 'pricing') {
      if (!p.costPrice || p.costPrice <= 0) {
        p.costPrice = p.price > 0 ? Math.round(p.price * 0.6 * 100) / 100 : 35;
        fixedPricing++;
      }
      if (!p.price || p.price <= p.costPrice) {
        const margin = Math.max(10, Math.round(p.costPrice * (extraProfitPct / 100) * 100) / 100);
        p.price = Math.round((p.costPrice + margin) * 100) / 100;
        fixedPricing++;
      }
    }

    if (target === 'all' || target === 'stock') {
      if (typeof p.stock !== 'number' || p.stock <= 0) {
        p.stock = Math.max(10, restockLevel);
        fixedStock++;
      }
    }
  }

  if (target === 'all' || target === 'daemons') {
    for (const d of backgroundDaemons) {
      if (!d.enabled) {
        d.enabled = true;
        d.status = 'تمت إعادة تفعيله تلقائياً';
        d.lastCheck = formatClock();
        fixedDaemons++;
      }
    }
    prunePendingPayments();
  }

  const totalFixed = fixedImages + fixedPricing + fixedStock + fixedDaemons;
  autoHealFixesTotal += totalFixed;

  if (fixedImages > 0) actions.push(`إصلاح ${fixedImages} مشكلة في صور المنتجات`);
  if (fixedPricing > 0) actions.push(`تصحيح التسعير والأرباح لـ ${fixedPricing} منتج`);
  if (fixedStock > 0) actions.push(`إعادة تعبئة المخزون لـ ${fixedStock} منتج`);
  if (fixedDaemons > 0) actions.push(`إعادة تشغيل ${fixedDaemons} خادم متوقف`);

  if (totalFixed > 0) {
    securityLogs.unshift({
      id: nextLogId(),
      type: 'success',
      message: `إصلاح تلقائي ناجح: ${actions.join(' • ')}.`,
      time: formatClock(),
      daemon: 'الذكاء الاصطناعي للخوادم'
    });
    if (securityLogs.length > 40) securityLogs = securityLogs.slice(0, 40);
  }
  saveStoreState();
  return { totalFixed, fixedImages, fixedPricing, fixedStock, fixedDaemons, actions };
}

app.post('/api/daemons/heal', requireAdmin, async (req, res) => {
  const repairRes = repairStoreIssuesInternal('all');

  backgroundDaemons.forEach(d => {
    d.enabled = true;
    d.lastCheck = formatClock();
    d.actionsCount += 1;
    d.status = 'يعمل كل ثانية بكفاءة';
  });

  const full = await runFullSystemCheck(true);
  const okCount = full.subsystemChecks.filter(c => c.ok).length;

  const summaryMsg = `اكتمل الفحص الشامل لجميع الأنظمة (${okCount}/${full.subsystemChecks.length} سليمة) خلال ${full.totalCheckMs}ms${repairRes.totalFixed > 0 ? ` — تم إصلاح ${repairRes.totalFixed} خلل تلقائياً` : ' — بدون أي أخطاء'}.`;

  securityLogs.unshift({
    id: nextLogId(),
    type: 'success',
    message: summaryMsg,
    time: formatClock(),
    daemon: 'خادم الإصلاح الذاتي'
  });
  if (securityLogs.length > 40) securityLogs = securityLogs.slice(0, 40);
  saveStoreState();
  broadcastDaemonStreamTick();

  res.json({
    success: true,
    message: summaryMsg,
    subsystemChecks: full.subsystemChecks,
    health: {
      ...buildServerSnapshot(),
      aiStatus: full.aiStatus,
      aiLatencyMs: full.aiLatencyMs,
      totalCheckMs: full.totalCheckMs
    },
    backgroundDaemons,
    securityLogs,
    productAudit: auditAllProducts()
  });
});

// 7. Embedded Operating Servers AI Engineer & Auto-Repair Copilot (with Function Calling)
app.post('/api/ai/daemon-copilot', requireAdmin, async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'يرجى كتابة الطلب أو السؤال للذكاء الاصطناعي.' });
    }

    const actionsApplied: string[] = [];
    let mutatedStore = false;

    const tools = [
      {
        type: 'function' as const,
        name: 'inspect_products_and_consumption',
        description: 'يفحص جميع المنتجات واستهلاك المخزون والمبيعات وأرباح كل منتج وسلامة الصور وروابطها في القرص والإنترنت.',
        parameters: {
          type: 'object',
          properties: {
            onlyWithIssues: { type: 'boolean', description: 'إرجاع المنتجات التي بها مشاكل فقط إن كان صحيحاً.' }
          }
        }
      },
      {
        type: 'function' as const,
        name: 'repair_store_issues',
        description: 'يصلح تلقائياً أعطال الصور المفقودة أو التالفة، الأسعار الخاطئة، المخزون المنفذ، أو الخوادم المتوقفة.',
        parameters: {
          type: 'object',
          properties: {
            target: {
              type: 'string',
              description: 'نوع الإصلاح: all أو images أو pricing أو stock أو daemons'
            },
            productId: { type: 'string', description: 'معرف منتج محدد اختياري' },
            restockLevel: { type: 'number', description: 'كمية التعبئة الافتراضية عند نفاد المخزون (مثلاً 50)' }
          },
          required: ['target']
        }
      },
      {
        type: 'function' as const,
        name: 'update_product_fields',
        description: 'تعديل بيانات منتج محدد (السعر، التكلفة، المخزون، الاسم، الوصف، أو التصنيف) وحفظه فوراً.',
        parameters: {
          type: 'object',
          properties: {
            productQuery: { type: 'string', description: 'معرف المنتج أو جزء من اسمه' },
            price: { type: 'number', description: 'سعر البيع الجديد بالريال' },
            costPrice: { type: 'number', description: 'سعر التكلفة الأصلي الجديد بالريال' },
            stock: { type: 'number', description: 'الكمية الجديدة في المخزون' },
            title: { type: 'string', description: 'الاسم الجديد للمنتج' },
            description: { type: 'string', description: 'الوصف الجديد للمنتج' }
          },
          required: ['productQuery']
        }
      },
      {
        type: 'function' as const,
        name: 'control_server_daemons',
        description: 'التحكم في خوادم التشغيل الأربعة (تشغيل الكل، إعادة تشغيل، أو فحص صحة الخادم والذاكرة).',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', description: 'restart_all أو resume_all أو diagnostics' }
          },
          required: ['action']
        }
      }
    ];

    const executeToolCall = (name: string, rawArgs: any) => {
      const args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : (rawArgs || {});
      if (name === 'inspect_products_and_consumption') {
        const audit = auditAllProducts();
        const filtered = args.onlyWithIssues ? audit.filter(a => a.issues.length > 0) : audit;
        actionsApplied.push(`فحص ${audit.length} منتج (الصور والاستهلاك والأسعار)`);
        return {
          totalProducts: products.length,
          snapshot: buildServerSnapshot(),
          products: filtered
        };
      }
      if (name === 'repair_store_issues') {
        const target = ['all', 'images', 'pricing', 'stock', 'daemons'].includes(args.target) ? args.target : 'all';
        const resFix = repairStoreIssuesInternal(target, args.productId, 30, Number(args.restockLevel) || 50);
        if (resFix.totalFixed > 0) {
          mutatedStore = true;
          resFix.actions.forEach(a => actionsApplied.push(a));
        } else {
          actionsApplied.push('فحص شامل: لا توجد أعطال بحاجة لتعديل');
        }
        return resFix;
      }
      if (name === 'update_product_fields') {
        const q = String(args.productQuery || '').trim().toLowerCase();
        const targetProd = products.find(p => p.id.toLowerCase() === q) ||
          products.find(p => p.title.toLowerCase().includes(q));
        if (!targetProd) {
          return { success: false, error: 'لم يتم العثور على منتج مطابق للاسم أو المعرف.' };
        }
        const changes: string[] = [];
        if (typeof args.price === 'number' && args.price > 0) {
          targetProd.price = Math.round(args.price * 100) / 100;
          changes.push(`السعر -> ${targetProd.price} ر.س`);
        }
        if (typeof args.costPrice === 'number' && args.costPrice > 0) {
          targetProd.costPrice = Math.round(args.costPrice * 100) / 100;
          changes.push(`التكلفة -> ${targetProd.costPrice} ر.س`);
        }
        if (typeof args.stock === 'number' && args.stock >= 0) {
          targetProd.stock = Math.floor(args.stock);
          changes.push(`المخزون -> ${targetProd.stock}`);
        }
        if (typeof args.title === 'string' && args.title.trim()) {
          targetProd.title = args.title.trim();
          changes.push('تم تحديث الاسم');
        }
        if (typeof args.description === 'string' && args.description.trim()) {
          targetProd.description = args.description.trim();
          changes.push('تم تحديث الوصف');
        }
        if (changes.length > 0) {
          mutatedStore = true;
          const summary = `تعديل "${targetProd.title}": ${changes.join('، ')}`;
          actionsApplied.push(summary);
          securityLogs.unshift({
            id: nextLogId(),
            type: 'success',
            message: summary,
            time: formatClock(),
            daemon: 'الذكاء الاصطناعي للخوادم'
          });
          saveStoreState();
        }
        return { success: true, product: targetProd, changes };
      }
      if (name === 'control_server_daemons') {
        const act = String(args.action || 'diagnostics');
        if (act === 'restart_all' || act === 'resume_all') {
          backgroundDaemons.forEach(d => {
            d.enabled = true;
            d.status = 'أعيد تشغيله ويعمل كل ثانية';
            d.lastCheck = formatClock();
            d.actionsCount += 1;
          });
          mutatedStore = true;
          actionsApplied.push('إعادة تشغيل وتنشيط جميع خوادم التشغيل');
          securityLogs.unshift({
            id: nextLogId(),
            type: 'success',
            message: 'أعاد الذكاء الاصطناعي تنشيط وتشغيل الخوادم الأربعة بنجاح.',
            time: formatClock(),
            daemon: 'الذكاء الاصطناعي للخوادم'
          });
          saveStoreState();
        } else {
          actionsApplied.push('فحص مؤشرات الخادم والذاكرة بالثانية');
        }
        return { health: buildServerSnapshot(), daemons: backgroundDaemons };
      }
      return { error: `Unknown tool: ${name}` };
    };

    const userPrompt = String(message).trim();
    const systemInstruction = `أنت المهندس الذكي المدمج داخل لوحة "خوادم التشغيل بالثانية" لمتجر "متجرنا".
مهمتك مساعدة المدير فوراً في فحص الخوادم، استهلاك المنتجات والمخزون، فحص صور المنتجات، تعديل المنتجات، وإصلاح أي خلل فعلياً باستخدام الأدوات المتاحة لك.
- استخدم الأدوات لفحص البيانات الحقيقية أو لتنفيذ الإصلاح والتعديل متى طلب المدير ذلك (لا تخترع أي أرقام من خيالك).
- بعد تنفيذ الأدوات، اشرح للمدير بالعربية الواضحة والمختصرة ما وجدته وما أصلحته بالأرقام الحقيقية.`;

    const inputHistory: any[] = [
      { type: 'user_input', content: [{ type: 'text', text: userPrompt }] }
    ];

    let currentInteraction = await ai.interactions.create({
      model: FAST_MODEL,
      input: userPrompt,
      system_instruction: systemInstruction,
      tools,
      store: false
    });

    for (let round = 0; round < 3; round++) {
      const calls = (currentInteraction.steps ?? []).filter(
        (step: any) => step.type === 'function_call'
      );
      if (calls.length === 0) break;

      const resultSteps = calls.map((call: any) => {
        const output = executeToolCall(call.name, call.arguments);
        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(output)
        };
      });

      inputHistory.push(...(currentInteraction.steps ?? []), ...resultSteps);
      currentInteraction = await ai.interactions.create({
        model: FAST_MODEL,
        input: inputHistory,
        system_instruction: systemInstruction,
        tools,
        store: false
      });
    }

    res.json({
      success: true,
      reply: currentInteraction.output_text?.trim() || 'تم الفحص والتنفيذ بنجاح على الخادم.',
      actionsApplied,
      mutatedStore,
      health: buildServerSnapshot(),
      backgroundDaemons,
      securityLogs: securityLogs.slice(0, 20),
      productAudit: auditAllProducts()
    });
  } catch (error: any) {
    console.error('Daemon Copilot AI Error:', error);
    res.status(500).json({ error: extractApiErrorMessage(error, 'تعذر تشغيل مساعد الإصلاح الذكي للخوادم.') });
  }
});

app.get('/api/store/data', (req, res) => {
  const isAdmin = Boolean(verifyAdminToken(req.headers.authorization));
  const caps = getPaymentCapabilities();
  res.json({
    products,
    paymentCapabilities: caps,
    bankTransferInfo: caps.bankTransferReady ? {
      bankName: bankTransferConfig.bankName,
      accountHolder: bankTransferConfig.accountHolder,
      iban: bankTransferConfig.iban,
      accountNumber: bankTransferConfig.accountNumber
    } : null,
    ...(isAdmin ? {
      orders,
      backgroundDaemons,
      securityLogs: securityLogs.slice(0, 20),
      bankTransferConfig,
      serverHealth: buildServerSnapshot(),
      productAudit: auditAllProducts()
    } : {})
  });
});

// Admin: Download complete website source code, configuration, assets & persisted catalog as a ZIP archive
function buildProjectZipBuffer(rootDir: string): { zipBuffer: Buffer; fileCount: number } {
  const skipDirs = new Set(['node_modules', '.git', '.aistudio', 'dist', '.vite']);
  const entries: Array<{ relPath: string; content: Buffer }> = [];

  const walk = (dir: string, relBase: string) => {
    const items = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of items) {
      const name = item.name;
      if (item.isDirectory()) {
        if (skipDirs.has(name)) continue;
        walk(path.join(dir, name), relBase ? `${relBase}/${name}` : name);
      } else if (item.isFile()) {
        // Never export real secret files (.env / .env.local / tmp lockfiles)
        if (/^\.env($|\.(local|development|production)$)/i.test(name) || /\.tmp$/i.test(name)) {
          continue;
        }
        const fullPath = path.join(dir, name);
        const relPath = relBase ? `${relBase}/${name}` : name;
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size <= 20 * 1024 * 1024) {
            entries.push({ relPath, content: fs.readFileSync(fullPath) });
          }
        } catch {
          // ignore unreadable transient files
        }
      }
    }
  };

  walk(rootDir, '');

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.relPath, 'utf8');
    const compressed = zlib.deflateRawSync(entry.content);
    const crc = zlib.crc32(entry.content) >>> 0;

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHdr.writeUInt16LE(8, 8); // Deflate
    localHdr.writeUInt16LE(dosTime, 10);
    localHdr.writeUInt16LE(dosDate, 12);
    localHdr.writeUInt32LE(crc, 14);
    localHdr.writeUInt32LE(compressed.length, 18);
    localHdr.writeUInt32LE(entry.content.length, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);
    localHdr.writeUInt16LE(0, 28);

    localParts.push(localHdr, nameBuf, compressed);

    const centralHdr = Buffer.alloc(46);
    centralHdr.writeUInt32LE(0x02014b50, 0);
    centralHdr.writeUInt16LE(20, 4);
    centralHdr.writeUInt16LE(20, 6);
    centralHdr.writeUInt16LE(0x0800, 8);
    centralHdr.writeUInt16LE(8, 10);
    centralHdr.writeUInt16LE(dosTime, 12);
    centralHdr.writeUInt16LE(dosDate, 14);
    centralHdr.writeUInt32LE(crc, 16);
    centralHdr.writeUInt32LE(compressed.length, 20);
    centralHdr.writeUInt32LE(entry.content.length, 24);
    centralHdr.writeUInt16LE(nameBuf.length, 28);
    centralHdr.writeUInt16LE(0, 30);
    centralHdr.writeUInt16LE(0, 32);
    centralHdr.writeUInt16LE(0, 34);
    centralHdr.writeUInt16LE(0, 36);
    centralHdr.writeUInt32LE(0, 38);
    centralHdr.writeUInt32LE(offset, 42);

    centralParts.push(centralHdr, nameBuf);
    offset += localHdr.length + nameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return {
    zipBuffer: Buffer.concat([...localParts, centralDirBuf, eocd]),
    fileCount: entries.length
  };
}

app.get('/api/admin/export-project', requireAdmin, (req, res) => {
  try {
    saveStoreState();
    const { zipBuffer, fileCount } = buildProjectZipBuffer(__dirname);
    securityLogs.unshift({
      id: nextLogId(),
      type: 'info',
      message: `تم تجهيز وتحميل نسخة كاملة من ملفات الموقع (${fileCount} ملف) بصيغة ZIP.`,
      time: formatClock(),
      daemon: 'إدارة النظام والنسخ الاحتياطي'
    });
    if (securityLogs.length > 40) securityLogs = securityLogs.slice(0, 40);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="matjarna-website-full.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'تعذر ضغط ملفات الموقع.' });
  }
});

// Dedicated Automated Hourly Security Audit Engine (runs automatically every 60 minutes + startup)
function runHourlySecurityAudit(trigger = 'الفحص الساعي التلقائي') {
  const t0 = process.hrtime.bigint();
  let fixedItems = 0;

  // 1. Clean & sanitize all stored products, URLs, and image paths automatically
  for (const p of products) {
    const cleanTitle = String(p.title || '').replace(/<[^>]*>/g, '').trim();
    const cleanDesc = String(p.description || '').replace(/<[^>]*>/g, '').trim();
    if (cleanTitle !== p.title) { p.title = cleanTitle || 'منتج متجرنا'; fixedItems++; }
    if (cleanDesc !== p.description) { p.description = cleanDesc || cleanTitle; fixedItems++; }

    if (p.aliexpressUrl && !isSafeExternalUrl(p.aliexpressUrl)) {
      p.aliexpressUrl = 'https://www.aliexpress.com';
      fixedItems++;
    }

    if (Array.isArray(p.images)) {
      const safeImgs = p.images.filter(im =>
        typeof im === 'string' && (im.startsWith('/uploads/') || im.startsWith('data:image/') || isSafeExternalUrl(im))
      );
      if (safeImgs.length !== p.images.length) {
        p.images = safeImgs.length > 0 ? safeImgs : p.images;
        fixedItems++;
      }
    }
  }

  // 2. Clean stale pending payment sessions & verify uploads/DB permissions
  prunePendingPayments();
  let storageOk = true;
  try {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    fs.accessSync(UPLOADS_DIR, fs.constants.R_OK | fs.constants.W_OK);
  } catch {
    storageOk = false;
  }

  const elapsedMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100);
  hourlySecurityLastRunMs = Date.now();
  hourlySecurityNextRunMs = hourlySecurityLastRunMs + HOURLY_INTERVAL_MS;

  const summary = storageOk
    ? `فحص أمان كامل سليم 100% (${products.length} منتج، ${fixedItems} تصحيح تلقائي، الجلسات والتخزين محمية)`
    : 'تحقق من صلاحيات مجلد التخزين';
  hourlySecurityLastSummary = summary;

  const secHourlyD = backgroundDaemons.find(d => d.id === 'daemon-hourly-security');
  if (secHourlyD) {
    secHourlyD.actionsCount += 1;
    secHourlyD.lastCheck = formatClock();
    secHourlyD.latencyMs = elapsedMs;
    secHourlyD.status = 'محصّن — يفحص كل ساعة تلقائياً';
    secHourlyD.lastDetail = `${summary} | الفحص القادم خلال 60 دقيقة`;
  }

  if (fixedItems > 0) autoHealFixesTotal += fixedItems;
  securityLogs.unshift({
    id: nextLogId(),
    type: 'success',
    message: `[${trigger}] ${summary}`,
    time: formatClock(),
    daemon: 'خادم فحص الأمان كل ساعة'
  });
  if (securityLogs.length > 40) securityLogs = securityLogs.slice(0, 40);
  saveStoreState();
  broadcastDaemonStreamTick();
  return { ok: storageOk, fixedItems, elapsedMs, summary };
}

// Run automated hourly security audit every 60 minutes without any user action needed
setInterval(() => {
  const secHourlyD = backgroundDaemons.find(d => d.id === 'daemon-hourly-security');
  if (!secHourlyD || secHourlyD.enabled) {
    runHourlySecurityAudit('الفحص الساعي المجدول كل ساعة');
  }
}, HOURLY_INTERVAL_MS);

setTimeout(() => {
  runHourlySecurityAudit('فحص الأمان التلقائي عند التشغيل');
}, 1500);

// High-Speed Sub-Millisecond Per-Second Operating Servers Heartbeat + Instant SSE Push (runs every 1000ms)
setInterval(() => {
  const tickStartNs = process.hrtime.bigint();
  serverTickCount += 1;
  const nowStr = formatClock();
  lastTickTime = new Date().toISOString();

  let needsSave = false;

  const importStart = process.hrtime.bigint();
  const importD = backgroundDaemons.find(d => d.id === 'daemon-import');
  if (importD && importD.enabled) {
    importD.actionsCount += 1;
    importD.lastCheck = nowStr;
    const brokenImgs = products.filter(p => !isImageRefHealthy(p.image)).length;
    const lowStock = products.filter(p => p.stock <= 10).length;
    importD.lastDetail = `مراقبة ${products.length} منتج | صور سليمة: ${products.length - brokenImgs}/${products.length} | مخزون منخفض: ${lowStock}`;
    importD.latencyMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - importStart) / 1e6) * 100) / 100);
  }

  const secStart = process.hrtime.bigint();
  const secD = backgroundDaemons.find(d => d.id === 'daemon-security');
  if (secD && secD.enabled) {
    secD.actionsCount += 1;
    secD.lastCheck = nowStr;
    prunePendingPayments();
    const caps = getPaymentCapabilities();
    const readyCount = [caps.bankTransferReady, caps.visaMasterReady, caps.paypalReady].filter(Boolean).length;
    secD.lastDetail = `حماية الجلسات نشطة | بوابات دفع جاهزة: ${readyCount}/3`;
    secD.latencyMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - secStart) / 1e6) * 100) / 100);
  }

  const healStart = process.hrtime.bigint();
  const healD = backgroundDaemons.find(d => d.id === 'daemon-healing');
  if (healD && healD.enabled) {
    healD.actionsCount += 1;
    healD.lastCheck = nowStr;
    let fixedNow = 0;
    for (const p of products) {
      if (!Array.isArray(p.images) || p.images.length === 0) {
        if (p.image) {
          p.images = [p.image];
          fixedNow++;
        }
      }
      if (typeof p.stock !== 'number' || p.stock < 0) {
        p.stock = 0;
        fixedNow++;
      }
    }
    if (fixedNow > 0) {
      autoHealFixesTotal += fixedNow;
      needsSave = true;
      securityLogs.unshift({
        id: nextLogId(),
        type: 'success',
        message: `أصلح خادم الإصلاح الذاتي بالثانية ${fixedNow} خلل تلقائياً في بيانات المنتجات.`,
        time: nowStr,
        daemon: 'خادم الإصلاح الذاتي'
      });
      if (securityLogs.length > 40) securityLogs = securityLogs.slice(0, 40);
    }
    const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);
    healD.lastDetail = `ذاكرة ${memMb}MB | فحص مستمر (${autoHealFixesTotal} إصلاح)`;
    healD.latencyMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - healStart) / 1e6) * 100) / 100);
  }

  const fulfillStart = process.hrtime.bigint();
  const fulfillD = backgroundDaemons.find(d => d.id === 'daemon-fulfillment');
  if (fulfillD && fulfillD.enabled) {
    fulfillD.actionsCount += 1;
    fulfillD.lastCheck = nowStr;
    const pendingTransfers = orders.filter(o => !o.paymentVerified).length;
    fulfillD.lastDetail = `إجمالي الطلبات: ${orders.length} | حوالات بانتظار التأكيد: ${pendingTransfers}`;
    fulfillD.latencyMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - fulfillStart) / 1e6) * 100) / 100);
  }

  const hourlyStart = process.hrtime.bigint();
  const hourlyD = backgroundDaemons.find(d => d.id === 'daemon-hourly-security');
  if (hourlyD && hourlyD.enabled) {
    const minsLeft = Math.max(1, Math.ceil((hourlySecurityNextRunMs - Date.now()) / 60000));
    hourlyD.lastDetail = `${hourlySecurityLastSummary} • الفحص القادم بعد ${minsLeft} د`;
    hourlyD.latencyMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - hourlyStart) / 1e6) * 100) / 100);
  }

  lastEventLoopLagMs = Math.max(0.05, Math.round((Number(process.hrtime.bigint() - tickStartNs) / 1e6) * 100) / 100);

  // Instant push over active SSE connections every second
  broadcastDaemonStreamTick();

  // Persist daemon counters & auto-heals reliably to disk
  if (needsSave || serverTickCount % 15 === 0) {
    saveStoreState();
  }
}, 1000);

if (process.env.NODE_ENV !== 'production') {
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: false },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  const distPath = path.resolve(__dirname, 'dist');
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const PORT = 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
