/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  Shield,
  Server,
  Package,
  ShoppingBag,
  Truck,
  CheckCircle,
  RefreshCw,
  Activity,
  LogOut,
  Sparkles,
  Trash2,
  Plus,
  MessageSquare,
  Send,
  User,
  Link2,
  Image as ImageIcon,
  Bot,
  AlertCircle,
  Upload,
  X,
  Power,
  Play,
  Pause,
  Cpu,
  CreditCard,
  Landmark,
  Smartphone,
  Wallet,
  Copy,
  Download
} from 'lucide-react';

interface ImportedImageItem {
  id: string;
  preview: string;
  base64?: string;
  mime?: string;
  url?: string;
}

interface ProductDraft {
  title: string;
  description: string;
  category: string;
  costPrice: string;
  markupAmount: string;
  price: string;
  priceSource?: 'scraped' | 'ai_estimated';
  image: string;
  gallery: string[];
  aliexpressUrl: string;
}

export default function App() {
  const [storeData, setStoreData] = useState<{
    products: any[];
    orders?: any[];
    backgroundDaemons?: any[];
    securityLogs?: any[];
    serverHealth?: any;
    productAudit?: any[];
    paymentCapabilities?: {
      bankTransferReady: boolean;
      visaMasterReady: boolean;
      applePayReady: boolean;
      paypalReady: boolean;
    };
    bankTransferInfo?: {
      bankName: string;
      accountHolder: string;
      iban: string;
      accountNumber?: string;
    } | null;
    bankTransferConfig?: {
      enabled: boolean;
      bankName: string;
      accountHolder: string;
      iban: string;
      accountNumber: string;
    };
  } | null>(null);

  const [loading, setLoading] = useState(true);

  // Authentication state (Bearer token kept strictly in JS memory, never localStorage)
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [customerEmail, setCustomerEmail] = useState<string | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [loginError, setLoginError] = useState('');

  // View state: 'store' or 'admin'
  const [currentView, setCurrentView] = useState<'store' | 'admin'>('store');
  const [adminTab, setAdminTab] = useState<'importer' | 'ai' | 'daemons' | 'payments' | 'orders'>('importer');

  // Live second ticker for daemons
  const [secondsElapsed, setSecondsElapsed] = useState(0);

  // Cart & Real Payment Checkout state
  const [cart, setCart] = useState<Array<{ productId: string; title: string; price: number; quantity: number; image: string }>>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [checkoutForm, setCheckoutForm] = useState({
    customerName: 'فهد عبدالله القحطاني',
    customerPhone: '+966551234567',
    customerEmail: 'customer@store.sa',
    address: 'شارع الملك فهد، حي الصحافة، منزل 14، الرياض، المملكة العربية السعودية',
    paymentMethod: 'bank_transfer' as 'bank_transfer' | 'visa' | 'mastercard' | 'apple_pay' | 'paypal',
    transferReference: '',
    receiptImage: ''
  });
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [gatewayRedirectUrl, setGatewayRedirectUrl] = useState('');
  const [orderSuccess, setOrderSuccess] = useState<any>(null);

  // Admin Bank Transfer Settings Form state
  const [bankForm, setBankForm] = useState({
    bankName: '',
    accountHolder: '',
    iban: '',
    accountNumber: '',
    enabled: true
  });
  const [savingBank, setSavingBank] = useState(false);
  const [bankSaveMsg, setBankSaveMsg] = useState('');

  // Unified AliExpress AI Importer state (clean, zero clutter)
  const [importQuery, setImportQuery] = useState('');
  const [importImages, setImportImages] = useState<ImportedImageItem[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState('');
  const [analyzeNote, setAnalyzeNote] = useState('');
  const [draft, setDraft] = useState<ProductDraft | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishMessage, setPublishMessage] = useState('');
  const [activeProductImgIdx, setActiveProductImgIdx] = useState<Record<string, number>>({});

  // Admin AI Assistant Chat state (Market Pricing Research + Direct Store Publishing)
  const [adminAiMessages, setAdminAiMessages] = useState<Array<{
    sender: 'ai' | 'user';
    text: string;
    images?: string[];
    actions?: string[];
    sources?: Array<{ title: string; url: string }>;
    time: string;
  }>>([
    {
      sender: 'ai',
      text: 'أهلاً بك أيها المدير. أنا الذكاء الاصطناعي لإدارة متجرنا. أستطيع البحث عن أسعار السوق الحقيقية، اقتراح أو تحديد سعر البيع المناسب، إضافة منتجات جديدة مباشرة بصورها الأصلية، ومتابعة صحة الخوادم.',
      time: 'الآن'
    }
  ]);
  const [adminAiInput, setAdminAiInput] = useState('');
  const [adminAiImages, setAdminAiImages] = useState<ImportedImageItem[]>([]);
  const [adminAiLoading, setAdminAiLoading] = useState(false);

  // Customer Support AI Chat Widget state
  const [isSupportChatOpen, setIsSupportChatOpen] = useState(false);
  const [supportInput, setSupportInput] = useState('');
  const [supportMessages, setSupportMessages] = useState<Array<{ sender: 'ai' | 'user'; text: string; time: string }>>([
    {
      sender: 'ai',
      text: 'مرحباً بك في متجرنا! أنا المساعد الذكي لخدمة العملاء. كيف يمكنني مساعدتك اليوم؟',
      time: 'الآن'
    }
  ]);
  const [supportLoading, setSupportLoading] = useState(false);

  // Server Health, Control & Full 6-Subsystem Self-healing state
  const [healing, setHealing] = useState(false);
  const [healMessage, setHealMessage] = useState('');
  const [liveHealth, setLiveHealth] = useState<any>(null);
  const [subsystemChecks, setSubsystemChecks] = useState<Array<{ id: string; name: string; ok: boolean; latencyMs: number; detail: string }>>([]);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [daemonBusyId, setDaemonBusyId] = useState<string | null>(null);
  const [inspectingOrderId, setInspectingOrderId] = useState<string | null>(null);
  const [inspectionResult, setInspectionResult] = useState('');
  const [exportingZip, setExportingZip] = useState(false);

  // Embedded AI Engineer & Auto-Repair Copilot inside Operating Servers Tab
  const [daemonAiMessages, setDaemonAiMessages] = useState<Array<{
    sender: 'ai' | 'user';
    text: string;
    actions?: string[];
    time: string;
  }>>([
    {
      sender: 'ai',
      text: 'مرحباً بك في وحدة الذكاء الاصطناعي لخوادم التشغيل. أستطيع الآن فحص استهلاك المنتجات والمخزون، فحص صور المنتجات، تعديل أي منتج، وإصلاح أي خلل في التطبيق أو الخوادم تلقائياً.',
      time: 'الآن'
    }
  ]);
  const [daemonAiInput, setDaemonAiInput] = useState('');
  const [daemonAiLoading, setDaemonAiLoading] = useState(false);

  const getAuthHeaders = (tokenOverride?: string | null): Record<string, string> => {
    const t = tokenOverride !== undefined ? tokenOverride : adminToken;
    return t ? { Authorization: `Bearer ${t}` } : {};
  };

  const handleDownloadProjectZip = async () => {
    if (exportingZip) return;
    setExportingZip(true);
    try {
      const res = await fetch('/api/admin/export-project', {
        headers: getAuthHeaders()
      });
      if (res.status === 401) {
        setAdminToken(null);
        setLoginError('انتهت جلسة الإدارة — يرجى تسجيل الدخول لتحميل نسخة الموقع.');
        setLoginModalOpen(true);
        return;
      }
      if (!res.ok) throw new Error('فشل تجهيز ملفات الموقع');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'matjarna-website-full.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setHealMessage('تعذر تحميل ملفات الموقع، حاول مرة أخرى.');
    } finally {
      setExportingZip(false);
    }
  };

  const fetchStoreData = async (tokenOverride?: string | null) => {
    try {
      const res = await fetch('/api/store/data', {
        headers: getAuthHeaders(tokenOverride)
      });
      const data = await res.json();
      setStoreData(data);
      if (data.serverHealth) {
        setLiveHealth((prev: any) => prev ? { ...prev, ...data.serverHealth } : data.serverHealth);
      }
      if (data.bankTransferConfig && !bankForm.iban && data.bankTransferConfig.iban) {
        setBankForm({
          bankName: data.bankTransferConfig.bankName || '',
          accountHolder: data.bankTransferConfig.accountHolder || '',
          iban: data.bankTransferConfig.iban || '',
          accountNumber: data.bankTransferConfig.accountNumber || '',
          enabled: data.bankTransferConfig.enabled !== false
        });
      }
      setLoading(false);
    } catch {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStoreData();
    const interval = setInterval(() => fetchStoreData(), 8000);
    const ticker = setInterval(() => {
      setSecondsElapsed(prev => prev + 1);
    }, 1000);
    return () => {
      clearInterval(interval);
      clearInterval(ticker);
    };
  }, [adminToken]);

  // Ultra-fast per-second live SSE push stream when viewing Operating Servers tab (zero polling overhead)
  useEffect(() => {
    if (!adminToken || currentView !== 'admin' || adminTab !== 'daemons') return;
    let cancelled = false;
    const abortCtrl = new AbortController();

    const applyTelemetry = (data: any) => {
      if (!data?.success) return;
      setLiveHealth((prev: any) => ({ ...(prev || {}), ...data.health }));
      setStoreData(prev => prev ? {
        ...prev,
        backgroundDaemons: data.backgroundDaemons || prev.backgroundDaemons,
        securityLogs: data.securityLogs || prev.securityLogs,
        productAudit: data.productAudit || prev.productAudit
      } : prev);
    };

    const connectStream = async () => {
      try {
        const res = await fetch('/api/daemons/stream', {
          headers: getAuthHeaders(),
          signal: abortCtrl.signal
        });
        if (res.status === 401 && !cancelled) {
          setAdminToken(null);
          setLoginError('تمت إعادة تشغيل الخادم — منتجاتك وبياناتك محفوظة بأمان. يرجى تأكيد تسجيل الدخول للمتابعة.');
          setLoginModalOpen(true);
          return;
        }
        const reader = res.body?.getReader();
        if (!reader) return;
        const decoder = new TextDecoder();
        let buffer = '';
        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const line = frame.split('\n').find(l => l.startsWith('data:'));
            if (line) {
              try {
                const payload = JSON.parse(line.slice(5).trim());
                if (!cancelled) applyTelemetry(payload);
              } catch {
                // ignore malformed SSE chunk
              }
            }
          }
        }
      } catch {
        if (!cancelled) {
          setTimeout(() => {
            if (!cancelled) connectStream();
          }, 1500);
        }
      }
    };

    connectStream();
    return () => {
      cancelled = true;
      abortCtrl.abort();
    };
  }, [adminToken, currentView, adminTab]);

  // Verify returning Stripe / PayPal checkout sessions from URL query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stripeSessionId = params.get('stripe_session_id');
    const paypalConfirm = params.get('paypal_confirm');
    const paypalToken = params.get('token');

    if (stripeSessionId) {
      fetch('/api/payments/stripe/verify-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: stripeSessionId })
      })
        .then(r => r.json())
        .then(data => {
          if (data.success) {
            setOrderSuccess(data.order);
            setCart([]);
            fetchStoreData();
          } else if (data.error) {
            setCheckoutError(data.error);
          }
        })
        .finally(() => {
          window.history.replaceState({}, '', window.location.pathname);
        });
    } else if (paypalConfirm && paypalToken) {
      fetch('/api/payments/paypal/capture-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paypalOrderId: paypalToken })
      })
        .then(r => r.json())
        .then(data => {
          if (data.success) {
            setOrderSuccess(data.order);
            setCart([]);
            fetchStoreData();
          } else if (data.error) {
            setCheckoutError(data.error);
          }
        })
        .finally(() => {
          window.history.replaceState({}, '', window.location.pathname);
        });
    }
  }, []);

  // Handle Login with Email
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const email = emailInput.trim().toLowerCase();
    if (!email) return;

    if (email === 'xftr50@gmail.com') {
      try {
        const res = await fetch('/api/admin/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email })
        });
        const data = await res.json();
        if (data.success && data.token) {
          setAdminEmail('xftr50@gmail.com');
          setAdminToken(data.token);
          setLoginModalOpen(false);
          setEmailInput('');
          setCurrentView('admin');
          fetchStoreData(data.token);
        } else {
          setLoginError('فشل التحقق من الحساب.');
        }
      } catch {
        setLoginError('خطأ في الاتصال بالخادم.');
      }
    } else {
      setCustomerEmail(email);
      setLoginModalOpen(false);
      setEmailInput('');
    }
  };

  // Helper: extract clean full-res image URLs from text or AliExpress HTML snippets <a><img src="..."/></a>
  const extractCleanImageUrls = (val: string): string[] => {
    const trimmed = val.trim();
    if (!trimmed) return [];
    const results: string[] = [];
    const pushClean = (rawUrl: string) => {
      let url = rawUrl.trim();
      if (!url) return;
      if (url.startsWith('//')) url = 'https:' + url;
      url = url.replace(/(\.(?:jpg|jpeg|png|webp))_\d+x\d+(?:q\d+)?\.(?:jpg|jpeg|png|webp)$/i, '$1');
      if (/^https?:\/\//i.test(url) && !results.includes(url)) {
        results.push(url);
      }
    };

    const imgMatches = [...trimmed.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)];
    if (imgMatches.length > 0) {
      imgMatches.forEach(m => m[1] && pushClean(m[1]));
    } else {
      const urlMatches = trimmed.match(/(?:https?:)?\/\/[^\s"'<>]+/gi) || [];
      urlMatches.forEach(pushClean);
    }
    return results;
  };

  const cleanImageFieldValue = (val: string): string => {
    const urls = extractCleanImageUrls(val);
    return urls[0] || val.trim();
  };

  // Helper: append an uploaded or pasted image file to importImages (supports multiple photos)
  const readImageFileToImport = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (result.startsWith('data:image/')) {
        const mimeMatch = result.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        setImportImages(prev => {
          if (prev.length >= 6) return prev;
          return [
            ...prev,
            {
              id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              preview: result,
              base64: result,
              mime
            }
          ];
        });
        setAnalyzeError('');
      }
    };
    reader.readAsDataURL(file);
  };

  const appendImageUrlStrings = (rawText: string) => {
    const urls = extractCleanImageUrls(rawText);
    if (urls.length === 0) return;
    setImportImages(prev => {
      const next = [...prev];
      for (const u of urls) {
        if (next.length >= 6) break;
        if (!next.some(item => item.preview === u || item.url === u)) {
          next.push({
            id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            preview: u,
            url: u
          });
        }
      }
      return next;
    });
    setAnalyzeError('');
  };

  const handleImporterPaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    let handledBinaryImage = false;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          readImageFileToImport(file);
          handledBinaryImage = true;
        }
      }
    }

    // Extract any copied product images & links seamlessly when pasting full product cards or images from AliExpress
    const htmlData = e.clipboardData.getData('text/html') || '';
    const plainText = e.clipboardData.getData('text') || '';

    if (htmlData) {
      const htmlUrls = extractCleanImageUrls(htmlData);
      if (htmlUrls.length > 0) {
        appendImageUrlStrings(htmlData);
      }
      if (!importQuery.trim()) {
        const aMatch = htmlData.match(/<a[^>]+href=["']([^"']+)["']/i);
        const cleanHref = aMatch?.[1] && /^https?:\/\//i.test(aMatch[1]) ? aMatch[1] : '';
        const textHint = plainText.trim();
        if (cleanHref || textHint) {
          const combined = [textHint, cleanHref].filter(Boolean).join('\n');
          setImportQuery(combined);
        }
      }
    }

    if (!handledBinaryImage && plainText && (/<img/i.test(plainText) || /\.(jpeg|jpg|png|webp)/i.test(plainText))) {
      appendImageUrlStrings(plainText);
    }
  };

  // Step 1: Analyze AliExpress Link, Pasted Images, or Name -> Exact Original Images + Original Cost
  const handleAnalyzeProduct = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!importQuery.trim() && importImages.length === 0) {
      setAnalyzeError('يرجى لصق رابط علي إكسبريس أو إرفاق/لصق صورة المنتج.');
      return;
    }

    setAnalyzing(true);
    setAnalyzeError('');
    setAnalyzeNote('');
    setPublishMessage('');
    setDraft(null);

    try {
      const combinedPayloadImages = importImages.map(item => ({
        base64: item.base64,
        mime: item.mime,
        url: item.url
      }));

      const res = await fetch('/api/ai/analyze-aliexpress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          inputQuery: importQuery,
          images: combinedPayloadImages
        })
      });
      if (res.status === 401) {
        setAdminToken(null);
        setLoginError('انتهت الجلسة بعد إعادة التشغيل — يرجى تأكيد تسجيل الدخول للمتابعة.');
        setLoginModalOpen(true);
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.success) {
        setAnalyzeError(data.error || 'تعذر تحليل رابط أو صور المنتج.');
      } else {
        if (data.note) setAnalyzeNote(data.note);
        const costVal = Number(data.draft.costPrice || data.draft.price || 35);
        setDraft({
          title: data.draft.title,
          description: data.draft.description,
          category: data.draft.category,
          costPrice: String(costVal),
          markupAmount: '0',
          price: String(costVal),
          priceSource: data.draft.priceSource || 'ai_estimated',
          image: data.draft.image || '',
          gallery: Array.isArray(data.draft.gallery) && data.draft.gallery.length > 0
            ? data.draft.gallery
            : [data.draft.image || ''],
          aliexpressUrl: data.draft.aliexpressUrl || 'https://www.aliexpress.com'
        });
      }
    } catch {
      setAnalyzeError('حدث خطأ في الاتصال بالخادم أثناء تحليل المنتج.');
    } finally {
      setAnalyzing(false);
    }
  };

  // Update Cost Price / Markup / Selling Price cleanly in sync
  const updateDraftPricing = (field: 'costPrice' | 'markupAmount' | 'price', rawValue: string) => {
    if (!draft) return;
    const val = parseFloat(rawValue);
    if (field === 'costPrice') {
      const nextCost = isNaN(val) ? 0 : Math.max(0, val);
      const markup = parseFloat(draft.markupAmount || '0') || 0;
      const nextPrice = Math.round((nextCost + markup) * 100) / 100;
      setDraft({ ...draft, costPrice: rawValue, price: String(nextPrice) });
    } else if (field === 'markupAmount') {
      const cost = parseFloat(draft.costPrice || '0') || 0;
      const nextMarkup = isNaN(val) ? 0 : val;
      const nextPrice = Math.max(1, Math.round((cost + nextMarkup) * 100) / 100);
      setDraft({ ...draft, markupAmount: rawValue, price: String(nextPrice) });
    } else {
      const cost = parseFloat(draft.costPrice || '0') || 0;
      const nextPrice = isNaN(val) ? 0 : Math.max(0, val);
      const nextMarkup = Math.round((nextPrice - cost) * 100) / 100;
      setDraft({ ...draft, price: rawValue, markupAmount: String(nextMarkup) });
    }
  };

  // Re-analyze attached gallery images inside Step 2 so title & summary match the photos 100%
  const handleReanalyzeDraftImage = async (targetGallery?: string[]) => {
    const imgsToCheck = targetGallery ?? (draft?.gallery?.length ? draft.gallery : draft?.image ? [draft.image] : []);
    if (imgsToCheck.length === 0 || analyzing || !draft) return;

    setAnalyzing(true);
    setAnalyzeError('');
    try {
      const imagesPayload = imgsToCheck.map(img =>
        img.startsWith('data:image/')
          ? { base64: img }
          : { url: img }
      );
      const res = await fetch('/api/ai/analyze-aliexpress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          inputQuery: importQuery,
          images: imagesPayload
        })
      });
      if (res.status === 401) {
        setAdminToken(null);
        setLoginError('انتهت الجلسة — يرجى تأكيد تسجيل الدخول.');
        setLoginModalOpen(true);
        return;
      }
      const data = await res.json();
      if (res.ok && data.success) {
        const syncedGallery = Array.isArray(data.draft.gallery) && data.draft.gallery.length > 0
          ? data.draft.gallery
          : imgsToCheck;
        const nextCost = Number(data.draft.costPrice || draft.costPrice || 35);
        const currentMarkup = parseFloat(draft.markupAmount || '0') || 0;
        setDraft({
          ...draft,
          title: data.draft.title,
          description: data.draft.description,
          category: data.draft.category,
          costPrice: String(nextCost),
          price: String(Math.round((nextCost + currentMarkup) * 100) / 100),
          image: syncedGallery.includes(draft.image) ? draft.image : syncedGallery[0],
          gallery: syncedGallery
        });
      } else if (!data.success) {
        setAnalyzeError(data.error || 'تعذر مطابقة الوصف مع الصور.');
      }
    } catch {
      setAnalyzeError('تعذر الاتصال بالخادم لمطابقة الصور.');
    } finally {
      setAnalyzing(false);
    }
  };

  // Step 2: Publish Confirmed Draft with Original Cost + User's Markup & All Exact Original Images
  const handlePublishDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft || publishing) return;

    setPublishing(true);
    setAnalyzeError('');
    try {
      const orderedGallery = draft.image
        ? [draft.image, ...draft.gallery.filter(g => g !== draft.image)]
        : draft.gallery;

      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          title: draft.title,
          description: draft.description,
          price: draft.price,
          costPrice: draft.costPrice,
          category: draft.category,
          image: orderedGallery[0] || draft.image,
          images: orderedGallery,
          aliexpressUrl: draft.aliexpressUrl
        })
      });
      if (res.status === 401) {
        setAdminToken(null);
        setLoginError('انتهت الجلسة بعد إعادة التشغيل — يرجى تأكيد تسجيل الدخول للمتابعة.');
        setLoginModalOpen(true);
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.success) {
        setAnalyzeError(data.error || 'فشل نشر المنتج.');
      } else {
        setPublishMessage(`تم اعتماد ونشر "${data.product.title}" (${data.product.images?.length || 1} صور) بسعر ${data.product.price} ر.س في متجرنا بنجاح.`);
        setDraft(null);
        setImportQuery('');
        setImportImages([]);
        setAnalyzeNote('');
        fetchStoreData();
      }
    } catch {
      setAnalyzeError('حدث خطأ أثناء نشر المنتج.');
    } finally {
      setPublishing(false);
    }
  };

  const handleDeleteProduct = async (id: string) => {
    try {
      await fetch(`/api/products/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
      fetchStoreData();
    } catch {
      setAnalyzeError('فشل حذف المنتج.');
    }
  };

  const handleClearAllProducts = async () => {
    try {
      await fetch('/api/products', { method: 'DELETE', headers: getAuthHeaders() });
      fetchStoreData();
    } catch {
      setAnalyzeError('فشل مسح المنتجات.');
    }
  };

  // Real Checkout Execution (Bank Transfer / Stripe Visa-Mastercard-Apple Pay / PayPal)
  const handleDirectCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0 || checkoutLoading) return;
    setCheckoutError('');
    setGatewayRedirectUrl('');
    setCheckoutLoading(true);

    const itemsPayload = cart.map(item => ({ productId: item.productId, quantity: item.quantity }));

    try {
      if (checkoutForm.paymentMethod === 'bank_transfer') {
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: checkoutForm.customerName,
            customerPhone: checkoutForm.customerPhone,
            customerEmail: checkoutForm.customerEmail,
            address: checkoutForm.address,
            paymentMethod: 'bank_transfer',
            transferReference: checkoutForm.transferReference,
            receiptImage: checkoutForm.receiptImage || undefined,
            items: itemsPayload
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setCheckoutError(data.error || 'تعذر تسجيل التحويل البنكي.');
        } else {
          setOrderSuccess(data.order);
          setCart([]);
          setCheckoutForm(prev => ({ ...prev, transferReference: '', receiptImage: '' }));
          setIsCartOpen(false);
          fetchStoreData();
        }
      } else if (
        checkoutForm.paymentMethod === 'visa' ||
        checkoutForm.paymentMethod === 'mastercard' ||
        checkoutForm.paymentMethod === 'apple_pay'
      ) {
        const res = await fetch('/api/payments/stripe/create-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: checkoutForm.customerName,
            customerPhone: checkoutForm.customerPhone,
            customerEmail: checkoutForm.customerEmail,
            address: checkoutForm.address,
            paymentMethod: checkoutForm.paymentMethod,
            items: itemsPayload
          })
        });
        const data = await res.json();
        const safeUrl = typeof data.checkoutUrl === 'string' && data.checkoutUrl.startsWith('https://') ? data.checkoutUrl : '';
        if (!res.ok || !data.success || !safeUrl) {
          setCheckoutError(data.error || 'تعذر فتح بوابة الدفع Stripe.');
        } else {
          setGatewayRedirectUrl(safeUrl);
          try {
            if (window.top) window.top.location.href = safeUrl;
          } catch {
            // Link button rendered directly in UI as fallback
          }
        }
      } else if (checkoutForm.paymentMethod === 'paypal') {
        const res = await fetch('/api/payments/paypal/create-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: checkoutForm.customerName,
            customerPhone: checkoutForm.customerPhone,
            customerEmail: checkoutForm.customerEmail,
            address: checkoutForm.address,
            items: itemsPayload
          })
        });
        const data = await res.json();
        const safeUrl = typeof data.approveUrl === 'string' && data.approveUrl.startsWith('https://') ? data.approveUrl : '';
        if (!res.ok || !data.success || !safeUrl) {
          setCheckoutError(data.error || 'تعذر فتح بوابة PayPal.');
        } else {
          setGatewayRedirectUrl(safeUrl);
          try {
            if (window.top) window.top.location.href = safeUrl;
          } catch {
            // Link button rendered directly in UI as fallback
          }
        }
      }
    } catch {
      setCheckoutError('تعذر الاتصال بخادم المدفوعات.');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleSavePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBank(true);
    setBankSaveMsg('');
    try {
      const res = await fetch('/api/admin/payment-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(bankForm)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setBankSaveMsg(data.error || 'تعذر حفظ بيانات البنك.');
      } else {
        setBankSaveMsg(data.message || 'تم حفظ بيانات التحويل البنكي بنجاح.');
        fetchStoreData();
      }
    } catch {
      setBankSaveMsg('تعذر الاتصال بالخادم.');
    } finally {
      setSavingBank(false);
    }
  };

  const handleConfirmBankOrder = async (orderId: string) => {
    try {
      const res = await fetch(`/api/orders/${orderId}/confirm-payment`, {
        method: 'POST',
        headers: { ...getAuthHeaders() }
      });
      const data = await res.json();
      if (data.success) {
        fetchStoreData();
      }
    } catch {
      // handled silently
    }
  };

  const readAdminAiImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (result.startsWith('data:image/')) {
        const mimeMatch = result.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        setAdminAiImages(prev => prev.length >= 4 ? prev : [
          ...prev,
          { id: `ai-img-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, preview: result, base64: result, mime }
        ]);
      }
    };
    reader.readAsDataURL(file);
  };

  // Admin AI Assistant Send (Market Pricing + Multimodal Image + Store Product Actions)
  const handleSendAdminAi = async (messageText?: string) => {
    const textToSend = (messageText ?? adminAiInput).trim();
    if ((!textToSend && adminAiImages.length === 0) || adminAiLoading) return;

    const currentImgs = [...adminAiImages];
    if (!messageText) setAdminAiInput('');
    setAdminAiImages([]);
    setAdminAiMessages(prev => [
      ...prev,
      {
        sender: 'user',
        text: textToSend || 'أفحص هذه الصور وأضف المنتج بسعر السوق المناسب',
        images: currentImgs.map(i => i.preview),
        time: 'الآن'
      }
    ]);
    setAdminAiLoading(true);

    try {
      const res = await fetch('/api/ai/admin-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          message: textToSend,
          images: currentImgs.map(i => ({ base64: i.base64, mime: i.mime, url: i.url }))
        })
      });
      if (res.status === 401) {
        setAdminToken(null);
        setLoginError('انتهت جلسة الإدارة — يرجى تأكيد تسجيل الدخول للمتابعة.');
        setLoginModalOpen(true);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setAdminAiMessages(prev => [...prev, { sender: 'ai', text: `تنبيه: ${data.error || 'تعذر الرد حالياً.'}`, time: 'الآن' }]);
      } else {
        setAdminAiMessages(prev => [
          ...prev,
          {
            sender: 'ai',
            text: data.reply,
            actions: Array.isArray(data.actionsApplied) ? data.actionsApplied : [],
            sources: Array.isArray(data.sources) ? data.sources : [],
            time: data.snapshot?.serverClock || 'الآن'
          }
        ]);
        if (data.mutatedStore) {
          fetchStoreData();
        }
      }
    } catch {
      setAdminAiMessages(prev => [...prev, { sender: 'ai', text: 'تعذر الاتصال بمساعد الذكاء الاصطناعي.', time: 'الآن' }]);
    } finally {
      setAdminAiLoading(false);
    }
  };

  // Customer Support AI Send (Fast)
  const handleSendSupportMessage = async (messageText?: string) => {
    const userText = (messageText ?? supportInput).trim();
    if (!userText || supportLoading) return;

    if (!messageText) setSupportInput('');
    setSupportMessages(prev => [...prev, { sender: 'user', text: userText, time: 'الآن' }]);
    setSupportLoading(true);

    try {
      const res = await fetch('/api/ai/customer-support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userText })
      });
      const data = await res.json();
      if (!res.ok) {
        setSupportMessages(prev => [...prev, { sender: 'ai', text: data.error || 'عذراً، خدمة الدعم مشغولة حالياً.', time: 'الآن' }]);
      } else {
        setSupportMessages(prev => [...prev, { sender: 'ai', text: data.reply, time: 'الآن' }]);
      }
    } catch {
      setSupportMessages(prev => [...prev, { sender: 'ai', text: 'عذراً، تعذر الاتصال بخدمة العملاء حالياً.', time: 'الآن' }]);
    } finally {
      setSupportLoading(false);
    }
  };

  const runServerHealthCheck = async (livePing = true) => {
    setCheckingHealth(true);
    try {
      const res = await fetch(`/api/daemons/health?livePing=${livePing ? 'true' : 'false'}`, {
        headers: getAuthHeaders()
      });
      if (res.status === 401) {
        setAdminToken(null);
        setLoginError('انتهت جلسة الإدارة — يرجى تأكيد تسجيل الدخول للمتابعة.');
        setLoginModalOpen(true);
        return;
      }
      const data = await res.json();
      if (data.success) {
        setLiveHealth(data.health);
        if (Array.isArray(data.subsystemChecks)) setSubsystemChecks(data.subsystemChecks);
        setStoreData(prev => prev ? {
          ...prev,
          backgroundDaemons: data.backgroundDaemons || prev.backgroundDaemons,
          securityLogs: data.securityLogs || prev.securityLogs,
          productAudit: data.productAudit || prev.productAudit
        } : prev);
      }
    } finally {
      setCheckingHealth(false);
    }
  };

  const handleDaemonAction = async (daemonId: string, action: 'restart' | 'pause' | 'resume' | 'test') => {
    setDaemonBusyId(daemonId);
    setHealMessage('');
    try {
      const res = await fetch(`/api/daemons/${daemonId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ action })
      });
      if (res.status === 401) {
        setAdminToken(null);
        setLoginModalOpen(true);
        return;
      }
      const data = await res.json();
      if (data.success) {
        setHealMessage(data.message);
        setStoreData(prev => prev ? {
          ...prev,
          backgroundDaemons: data.backgroundDaemons,
          securityLogs: data.securityLogs
        } : prev);
      }
    } finally {
      setDaemonBusyId(null);
    }
  };

  const runSelfHealing = async () => {
    setHealing(true);
    setHealMessage('');
    try {
      const res = await fetch('/api/daemons/heal', { method: 'POST', headers: getAuthHeaders() });
      if (res.status === 401) {
        setAdminToken(null);
        setLoginError('انتهت جلسة الإدارة — يرجى تأكيد تسجيل الدخول للمتابعة.');
        setLoginModalOpen(true);
        return;
      }
      const data = await res.json();
      if (data.success) {
        setHealMessage(data.message);
        if (data.health) setLiveHealth(data.health);
        if (Array.isArray(data.subsystemChecks)) setSubsystemChecks(data.subsystemChecks);
        fetchStoreData();
      }
    } finally {
      setHealing(false);
    }
  };

  const handleSendDaemonAi = async (messageText?: string) => {
    const textToSend = (messageText ?? daemonAiInput).trim();
    if (!textToSend || daemonAiLoading) return;

    if (!messageText) setDaemonAiInput('');
    setDaemonAiMessages(prev => [...prev, { sender: 'user', text: textToSend, time: 'الآن' }]);
    setDaemonAiLoading(true);

    try {
      const res = await fetch('/api/ai/daemon-copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ message: textToSend })
      });
      if (res.status === 401) {
        setAdminToken(null);
        setLoginError('انتهت جلسة الإدارة بعد إعادة التشغيل — يرجى تأكيد تسجيل الدخول للمتابعة.');
        setLoginModalOpen(true);
        setDaemonAiMessages(prev => [...prev, { sender: 'ai', text: 'يرجى تأكيد تسجيل الدخول أولاً ليتمكن الذكاء الاصطناعي من تنفيذ التعديل.', time: 'الآن' }]);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setDaemonAiMessages(prev => [...prev, { sender: 'ai', text: `تنبيه: ${data.error || 'تعذر تنفيذ الطلب حالياً.'}`, time: 'الآن' }]);
      } else {
        setDaemonAiMessages(prev => [
          ...prev,
          {
            sender: 'ai',
            text: data.reply,
            actions: Array.isArray(data.actionsApplied) ? data.actionsApplied : [],
            time: data.health?.serverClock || 'الآن'
          }
        ]);
        if (data.health) setLiveHealth((prev: any) => ({ ...(prev || {}), ...data.health }));
        setStoreData(prev => prev ? {
          ...prev,
          backgroundDaemons: data.backgroundDaemons || prev.backgroundDaemons,
          securityLogs: data.securityLogs || prev.securityLogs,
          productAudit: data.productAudit || prev.productAudit
        } : prev);
        if (data.mutatedStore) {
          fetchStoreData();
        }
      }
    } catch {
      setDaemonAiMessages(prev => [...prev, { sender: 'ai', text: 'تعذر الاتصال بمهندس الذكاء الاصطناعي للخوادم.', time: 'الآن' }]);
    } finally {
      setDaemonAiLoading(false);
    }
  };

  const inspectOrderAI = async (orderId: string, address: string, customerName: string) => {
    setInspectingOrderId(orderId);
    setInspectionResult('');
    try {
      const res = await fetch('/api/ai/inspect-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ orderId, address, customerName })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setInspectionResult(data.inspection);
      } else {
        setInspectionResult(data.error || 'تعذر فحص العنوان.');
      }
    } catch {
      setInspectionResult('فشل الاتصال بفاحص الذكاء الاصطناعي.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-white text-slate-800 flex items-center justify-center font-sans">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-slate-800 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-xs text-slate-600">جاري تحميل متجرنا...</p>
        </div>
      </div>
    );
  }

  const products = storeData?.products || [];
  const orders = storeData?.orders || [];
  const backgroundDaemons = storeData?.backgroundDaemons || [];
  const securityLogs = storeData?.securityLogs || [];

  const formatUptime = (baseSeconds: number) => {
    const totalSecs = baseSeconds + secondsElapsed;
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    return `${hours.toString().padStart(2, '0')}س ${mins.toString().padStart(2, '0')}د ${secs.toString().padStart(2, '0')}ث`;
  };

  const cartTotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);

  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans selection:bg-slate-200" dir="rtl">

      {/* ==========================================
          CLASSIC WHITE TOP HEADER
          ========================================== */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 px-6 py-3.5 flex items-center justify-between">
        <div
          onClick={() => setCurrentView('store')}
          className="flex items-center gap-2.5 cursor-pointer"
        >
          <div className="w-8 h-8 bg-slate-900 text-white rounded flex items-center justify-center font-bold text-xs">
            متجرنا
          </div>
          <div>
            <h1 className="text-sm font-bold text-slate-900">متجرنا</h1>
          </div>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-3">
          {adminEmail ? (
            <div className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded border border-slate-300 text-xs">
              <button
                onClick={() => setCurrentView(currentView === 'admin' ? 'store' : 'admin')}
                className="bg-slate-900 text-white px-2.5 py-1 rounded text-[11px] hover:bg-slate-800 transition font-medium"
              >
                {currentView === 'admin' ? 'معاينة المتجر' : 'لوحة الإدارة'}
              </button>
              <button
                onClick={() => {
                  setAdminEmail(null);
                  setAdminToken(null);
                  setCurrentView('store');
                }}
                title="تسجيل الخروج"
                className="text-slate-500 hover:text-slate-900 pr-1 text-[11px]"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => {
                setLoginError('');
                setLoginModalOpen(true);
              }}
              className="border border-slate-300 hover:border-slate-400 bg-white text-slate-800 px-3.5 py-1.5 rounded text-xs transition flex items-center gap-1.5 font-medium"
            >
              <User className="w-3.5 h-3.5 text-slate-600" /> {customerEmail ? `حسابي (${customerEmail})` : 'تسجيل الدخول'}
            </button>
          )}

          <button
            onClick={() => {
              setCheckoutError('');
              setGatewayRedirectUrl('');
              setIsCartOpen(true);
            }}
            className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-1.5 rounded text-xs transition flex items-center gap-2 font-medium"
          >
            <ShoppingBag className="w-3.5 h-3.5" /> سلة الشراء ({cart.length})
          </button>
        </div>
      </header>

      {/* ==========================================
          VIEW 1: STOREFRONT FOR CUSTOMERS
          ========================================== */}
      {currentView === 'store' && (
        <main className="max-w-7xl mx-auto p-6 space-y-6">
          {orderSuccess && (
            <div className="bg-slate-50 border border-slate-300 p-4 rounded text-xs space-y-1.5 max-w-xl mx-auto shadow-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-700" />
                  {orderSuccess.paymentVerified
                    ? 'تم تأكيد الدفع بنجاح وجاري تجهيز طلبك للشحن!'
                    : 'تم تسجيل طلبك وحوالة البنك بانتظار مطابقة الإدارة!'}
                </span>
                <button onClick={() => setOrderSuccess(null)} className="text-slate-500 hover:text-slate-900">✕</button>
              </div>
              <p className="text-slate-700">رقم الطلب: <strong className="font-mono">{orderSuccess.id}</strong> | وسيلة الدفع: <strong>{orderSuccess.paymentMethodLabel}</strong></p>
              <p className="text-slate-600">حالة الشحن: <strong className="text-slate-900 font-mono">{orderSuccess.trackingNumber}</strong></p>
            </div>
          )}

          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">المنتجات المعروضة</h2>
              <p className="text-xs text-slate-500 mt-0.5">تسوق من متجرنا مع توصيل سريع ودفع آمن.</p>
            </div>
            {adminEmail && (
              <button
                onClick={() => {
                  setCurrentView('admin');
                  setAdminTab('importer');
                }}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs px-3 py-1.5 rounded flex items-center gap-1.5 font-medium transition"
              >
                <Plus className="w-3.5 h-3.5" /> إضافة منتج جديد
              </button>
            )}
          </div>

          {products.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200 rounded p-12 text-center space-y-3 max-w-md mx-auto">
              <Package className="w-10 h-10 text-slate-400 mx-auto" />
              <h3 className="text-xs font-bold text-slate-800">لا توجد منتجات معروضة حالياً</h3>
              {adminEmail ? (
                <>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    المتجر فارغ حالياً. يمكنك البدء بإضافة المنتجات من مستورد علي إكسبريس الآن.
                  </p>
                  <button
                    onClick={() => {
                      setCurrentView('admin');
                      setAdminTab('importer');
                    }}
                    className="bg-slate-900 hover:bg-slate-800 text-white text-xs px-4 py-2 rounded transition font-medium"
                  >
                    الذهاب لمستورد المنتجات وإضافة أول منتج
                  </button>
                </>
              ) : (
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  لا توجد منتجات معروضة حالياً. تابعنا قريباً لتصفح المنتجات الجديدة.
                </p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
              {products.map(prod => {
                const imgs: string[] = Array.isArray(prod.images) && prod.images.length > 0 ? prod.images : [prod.image];
                const currentIdx = Math.min(activeProductImgIdx[prod.id] || 0, imgs.length - 1);
                const activeImg = imgs[currentIdx] || prod.image;
                return (
                <div key={prod.id} className="bg-white border border-slate-200 rounded overflow-hidden flex flex-col justify-between shadow-xs hover:border-slate-300 transition">
                  <div>
                    <div className="h-52 overflow-hidden relative border-b border-slate-100 bg-slate-50">
                      <img src={activeImg} alt={prod.title} className="w-full h-full object-cover" />
                      <span className="absolute top-2 right-2 bg-white border border-slate-300 text-slate-900 text-xs px-2.5 py-1 rounded font-mono font-bold">
                        {prod.price} ر.س
                      </span>
                      {imgs.length > 1 && (
                        <div className="absolute bottom-2 inset-x-2 flex items-center justify-center gap-1.5">
                          {imgs.map((thumbUrl: string, tIdx: number) => (
                            <button
                              key={tIdx}
                              type="button"
                              onClick={() => setActiveProductImgIdx(prev => ({ ...prev, [prod.id]: tIdx }))}
                              className={`w-8 h-8 rounded border-2 overflow-hidden bg-white shadow transition ${
                                currentIdx === tIdx ? 'border-slate-900 scale-105' : 'border-white/80 opacity-80 hover:opacity-100'
                              }`}
                            >
                              <img src={thumbUrl} alt={`${prod.title} ${tIdx + 1}`} className="w-full h-full object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="p-4 space-y-2">
                      <span className="text-[10px] bg-slate-100 border border-slate-200 text-slate-700 px-2 py-0.5 rounded">{prod.category}</span>
                      <h3 className="font-bold text-xs text-slate-900 line-clamp-1">{prod.title}</h3>
                      <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-2">{prod.description}</p>
                    </div>
                  </div>
                  <div className="p-4 pt-0 flex items-center justify-between border-t border-slate-100 mt-2">
                    <span className="text-xs text-slate-500">⭐ {prod.rating}</span>
                    <button
                      onClick={() => {
                        setCart(prev => {
                          const existing = prev.find(item => item.productId === prod.id);
                          if (existing) {
                            return prev.map(item => item.productId === prod.id ? { ...item, quantity: item.quantity + 1 } : item);
                          }
                          return [...prev, { productId: prod.id, title: prod.title, price: prod.price, quantity: 1, image: activeImg }];
                        });
                        setIsCartOpen(true);
                      }}
                      className="bg-slate-900 hover:bg-slate-800 text-white text-xs px-4 py-2 rounded transition font-medium flex items-center gap-1.5"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" /> إضافة وشراء
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </main>
      )}

      {/* ==========================================
          VIEW 2: ADMIN DASHBOARD (PRIVATE FOR OWNER)
          ========================================== */}
      {currentView === 'admin' && adminEmail && (
        <main className="max-w-7xl mx-auto p-6 space-y-6">
          {/* Sub Navigation */}
          <div className="flex flex-wrap items-center justify-between border-b border-slate-200 pb-3 gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setAdminTab('importer')}
                className={`px-4 py-1.5 rounded text-xs font-medium border transition ${adminTab === 'importer' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}
              >
                مستورد علي إكسبريس الذكي
              </button>
              <button
                onClick={() => setAdminTab('ai')}
                className={`px-4 py-1.5 rounded text-xs font-medium border transition flex items-center gap-1.5 ${adminTab === 'ai' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}
              >
                <Bot className="w-3.5 h-3.5" /> الذكاء الاصطناعي للإدارة
              </button>
              <button
                onClick={() => setAdminTab('daemons')}
                className={`px-4 py-1.5 rounded text-xs font-medium border transition ${adminTab === 'daemons' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}
              >
                خوادم التشغيل 24/7 بالثانية
              </button>
              <button
                onClick={() => setAdminTab('payments')}
                className={`px-4 py-1.5 rounded text-xs font-medium border transition flex items-center gap-1.5 ${adminTab === 'payments' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}
              >
                <CreditCard className="w-3.5 h-3.5" /> بوابات وطرق الدفع
              </button>
              <button
                onClick={() => setAdminTab('orders')}
                className={`px-4 py-1.5 rounded text-xs font-medium border transition ${adminTab === 'orders' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}
              >
                سجلات التوصيل والطلبات ({orders.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleDownloadProjectZip}
                disabled={exportingZip}
                className="text-xs text-slate-800 hover:bg-slate-100 flex items-center gap-1.5 border border-slate-300 px-3 py-1.5 rounded bg-white font-medium disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingZip ? 'جاري تجهيز الملفات...' : 'تحميل ملفات الموقع كاملة (ZIP)'}
              </button>
              {products.length > 0 && (
                <button
                  onClick={handleClearAllProducts}
                  className="text-xs text-red-600 hover:text-red-700 flex items-center gap-1 border border-red-200 px-3 py-1.5 rounded bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5" /> حذف جميع المنتجات ({products.length})
                </button>
              )}
            </div>
          </div>

          {/* ==========================================
              TAB 1: REDESIGNED 2-STEP ALIEXPRESS IMPORTER
              ========================================== */}
          {adminTab === 'importer' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                
                {/* Left/Top Card: Step 1 - Clean Streamlined AliExpress AI Importer */}
                <div onPaste={handleImporterPaste} className="lg:col-span-5 bg-white border border-slate-300 rounded p-5 space-y-4 shadow-xs">
                  <div className="border-b border-slate-200 pb-3">
                    <h2 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Link2 className="w-4 h-4 text-slate-800" /> 1. مستورد علي إكسبريس بالذكاء الاصطناعي
                    </h2>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                      انسخ المنتج كامل أو صورته أو رابطه من علي إكسبريس والصقه هنا مباشرة (Ctrl+V)، وكل الفحص والصور الأصلية والأمان يتم تلقائياً عنك.
                    </p>
                  </div>

                  <form onSubmit={handleAnalyzeProduct} className="space-y-3 text-xs">
                    <div>
                      <label className="block text-slate-700 mb-1 font-medium">
                        رابط علي إكسبريس أو اسم المنتج:
                      </label>
                      <textarea
                        rows={3}
                        value={importQuery}
                        onChange={e => setImportQuery(e.target.value)}
                        placeholder="انسخ المنتج أو رابطه أو صورته والصقه هنا (Ctrl+V)..."
                        className="w-full bg-slate-50 border border-slate-300 rounded p-2.5 text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900 leading-relaxed text-xs"
                      />
                    </div>

                    {/* Multi-Image Attach / Paste Exact Original Product Photos */}
                    <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1">
                          <ImageIcon className="w-3.5 h-3.5" /> الصور الأصلية المرفقة ({importImages.length}):
                        </span>
                        {importImages.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setImportImages([])}
                            className="text-[10px] text-red-600 hover:underline flex items-center gap-0.5"
                          >
                            <X className="w-3 h-3" /> مسح الكل
                          </button>
                        )}
                      </div>

                      {importImages.length > 0 && (
                        <div className="grid grid-cols-3 gap-2">
                          {importImages.map((imgItem, idx) => (
                            <div key={imgItem.id} className="relative h-20 rounded border border-slate-300 bg-white overflow-hidden">
                              <img src={imgItem.preview} alt={`صورة ${idx + 1}`} className="w-full h-full object-cover" />
                              <span className="absolute bottom-0.5 right-0.5 bg-slate-900/80 text-white text-[9px] px-1.5 rounded">
                                {idx === 0 ? 'الرئيسية' : `صورة ${idx + 1}`}
                              </span>
                              <button
                                type="button"
                                onClick={() => setImportImages(prev => prev.filter(i => i.id !== imgItem.id))}
                                className="absolute top-0.5 left-0.5 bg-white/90 hover:bg-red-50 text-red-600 rounded-full p-0.5 border border-slate-200"
                                title="حذف هذه الصورة"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <label className="flex items-center justify-center gap-1.5 w-full bg-white hover:bg-slate-100 border border-dashed border-slate-400 rounded py-2.5 px-3 cursor-pointer text-[11px] text-slate-700 transition">
                        <Upload className="w-3.5 h-3.5 text-slate-700" />
                        <span>ارفع الصور الأصلية للمنتج أو اضغط Ctrl+V للصقها مباشرة</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={e => {
                            const files = Array.from(e.target.files || []);
                            files.forEach(f => readImageFileToImport(f));
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={analyzing}
                      className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium py-2.5 rounded transition flex items-center justify-center gap-2 text-xs disabled:opacity-50"
                    >
                      {analyzing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {analyzing ? 'جاري استخراج الصور الأصلية والتكلفة...' : 'تجهيز المنتج بالصور الأصلية'}
                    </button>
                  </form>

                  {analyzeError && (
                    <div className="bg-red-50 border border-red-200 text-red-700 text-[11px] p-3 rounded flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{analyzeError}</span>
                    </div>
                  )}

                  {analyzeNote && (
                    <div className="bg-amber-50 border border-amber-200 text-amber-900 text-[11px] p-3 rounded flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                      <span>{analyzeNote}</span>
                    </div>
                  )}

                  {publishMessage && (
                    <div className="bg-slate-50 border border-slate-300 text-slate-800 text-xs p-3 rounded flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-slate-800 shrink-0" />
                      <span>{publishMessage}</span>
                    </div>
                  )}
                </div>

                {/* Right/Bottom Card: Step 2 - Exact Multi-Image Gallery, Original Cost + Admin Markup */}
                <div className="lg:col-span-7 bg-white border border-slate-300 rounded p-5 space-y-4 shadow-xs">
                  <div className="border-b border-slate-200 pb-3 flex items-center justify-between">
                    <div>
                      <h2 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Package className="w-4 h-4 text-slate-800" /> 2. معاينة الصور والسعر الأصلي وإضافة زيادتك
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        يظهر السعر الأصلي للمنتج أولاً، ثم تضيف الزيادة التي تريدها لتحديد السعر النهائي في متجرنا.
                      </p>
                    </div>
                    {draft && (
                      <button
                        type="button"
                        onClick={() => setDraft(null)}
                        className="text-[11px] text-slate-500 hover:text-slate-900 underline"
                      >
                        مسح المعاينة
                      </button>
                    )}
                  </div>

                  {!draft ? (
                    <div className="bg-slate-50 border border-dashed border-slate-300 rounded p-10 text-center space-y-2">
                      <ImageIcon className="w-8 h-8 text-slate-400 mx-auto" />
                      <p className="text-xs font-medium text-slate-700">بانتظار فحص المنتج بالذكاء الاصطناعي</p>
                      <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                        بعد الضغط على الزر، ستظهر هنا الصور نفسها التي نسختها (صورة أو 2 أو 3 صور) مع السعر الأصلي من علي إكسبريس وخانة الزيادة الخاصة بك.
                      </p>
                    </div>
                  ) : (
                    <form onSubmit={handlePublishDraft} className="space-y-4 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-start">
                        {/* Exact Product Images Panel (5 columns) */}
                        <div className="sm:col-span-5 space-y-2.5">
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[11px] font-bold text-slate-800">صور المنتج المعتمدة ({draft.gallery.length}):</span>
                            </div>
                            <div className="h-44 bg-slate-100 border border-slate-300 rounded overflow-hidden relative shadow-xs">
                              <img
                                src={draft.image || 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=1000&auto=format&fit=crop&q=80'}
                                alt={draft.title}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute bottom-1.5 right-1.5 bg-slate-900/80 text-white text-[9px] px-2 py-0.5 rounded backdrop-blur-xs">
                                الصورة الرئيسية
                              </span>
                            </div>
                          </div>

                          {/* Multi-image Gallery Strip (user's exact copied 2-3 images) */}
                          {draft.gallery && draft.gallery.length > 0 && (
                            <div className="space-y-1">
                              <span className="block text-[10px] text-slate-600">الصور المرفقة للمنتج (انقر لتعيين الرئيسية):</span>
                              <div className="grid grid-cols-4 gap-1.5">
                                {draft.gallery.map((imgUrl, idx) => (
                                  <div key={idx} className="relative">
                                    <button
                                      type="button"
                                      onClick={() => setDraft({ ...draft, image: imgUrl })}
                                      className={`w-full h-12 rounded border-2 overflow-hidden transition relative ${draft.image === imgUrl ? 'border-slate-900 ring-2 ring-slate-900/20' : 'border-slate-200 hover:border-slate-400 opacity-80 hover:opacity-100'}`}
                                    >
                                      <img src={imgUrl} alt={`صورة ${idx + 1}`} className="w-full h-full object-cover" />
                                    </button>
                                    {draft.gallery.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const remaining = draft.gallery.filter((_, i) => i !== idx);
                                          setDraft({
                                            ...draft,
                                            gallery: remaining,
                                            image: draft.image === imgUrl ? remaining[0] : draft.image
                                          });
                                        }}
                                        className="absolute -top-1 -left-1 bg-white border border-slate-300 text-red-600 rounded-full p-0.5"
                                        title="إزالة الصورة"
                                      >
                                        <X className="w-2.5 h-2.5" />
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="space-y-1.5 pt-1 border-t border-slate-200">
                            <label className="block text-[10px] text-slate-600">إضافة صورة ثانية أو ثالثة لهذا المنتج:</label>
                            <div className="flex gap-1.5">
                              <label className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] py-1.5 px-2 rounded border border-slate-300 text-center cursor-pointer transition">
                                + رفع صور إضافية
                                <input
                                  type="file"
                                  accept="image/*"
                                  multiple
                                  className="hidden"
                                  onChange={e => {
                                    const files = Array.from(e.target.files || []);
                                    files.forEach(f => {
                                      const reader = new FileReader();
                                      reader.onload = () => {
                                        const resData = String(reader.result || '');
                                        if (resData) {
                                          setDraft(prev => prev ? {
                                            ...prev,
                                            gallery: prev.gallery.includes(resData) ? prev.gallery : [...prev.gallery, resData]
                                          } : prev);
                                        }
                                      };
                                      reader.readAsDataURL(f);
                                    });
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                disabled={analyzing}
                                onClick={() => handleReanalyzeDraftImage()}
                                className="flex-1 bg-slate-900 hover:bg-slate-800 text-white text-[10px] py-1.5 px-2 rounded transition disabled:opacity-50"
                              >
                                فحص الصور بالذكاء
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Title, Summary & Original Cost + Markup Calculator (7 columns) */}
                        <div className="sm:col-span-7 space-y-3">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-800 mb-1">اسم المنتج في متجرنا:</label>
                            <input
                              type="text"
                              required
                              value={draft.title}
                              onChange={e => setDraft({ ...draft, title: e.target.value })}
                              className="w-full bg-white border border-slate-300 rounded px-3 py-2 text-xs text-slate-900 font-medium focus:border-slate-900 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-800 mb-1">مواصفات وملخص المنتج:</label>
                            <textarea
                              rows={3}
                              required
                              value={draft.description}
                              onChange={e => setDraft({ ...draft, description: e.target.value })}
                              className="w-full bg-white border border-slate-300 rounded px-3 py-2 text-xs text-slate-900 leading-relaxed focus:border-slate-900 focus:outline-none"
                            />
                          </div>

                          {/* Original Price from AliExpress + Your Added Increase Calculator */}
                          <div className="bg-slate-50 border border-slate-300 rounded p-3.5 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-900">
                                تسعير المنتج: السعر الأصلي + زيادتك
                              </span>
                              <span className="text-[10px] bg-white border border-slate-300 text-slate-700 px-2 py-0.5 rounded">
                                {draft.priceSource === 'scraped' ? 'سعر مستخرج من علي إكسبريس' : 'السعر الأصلي المقدر بالذكاء الاصطناعي'}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 mb-1">
                                  1. السعر الأصلي (علي إكسبريس):
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="1"
                                  required
                                  value={draft.costPrice}
                                  onChange={e => updateDraftPricing('costPrice', e.target.value)}
                                  className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono font-bold text-slate-800 focus:border-slate-900 focus:outline-none"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-bold text-emerald-800 mb-1">
                                  2. الزيادة حقتك (+ ر.س):
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={draft.markupAmount}
                                  onChange={e => updateDraftPricing('markupAmount', e.target.value)}
                                  className="w-full bg-white border-2 border-emerald-600 rounded px-2.5 py-1.5 text-xs font-mono font-bold text-emerald-900 focus:outline-none"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-bold text-slate-900 mb-1">
                                  3. سعر البيع النهائي (ر.س):
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="1"
                                  required
                                  value={draft.price}
                                  onChange={e => updateDraftPricing('price', e.target.value)}
                                  className="w-full bg-white border-2 border-slate-900 rounded px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 focus:outline-none"
                                />
                              </div>
                            </div>

                            {/* Quick Markup Buttons */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <span className="text-[10px] text-slate-600 ml-1">زيادة سريعة:</span>
                              {[15, 25, 40, 60, 100].map(amt => (
                                <button
                                  key={amt}
                                  type="button"
                                  onClick={() => {
                                    const curr = parseFloat(draft.markupAmount || '0') || 0;
                                    updateDraftPricing('markupAmount', String(Math.round((curr + amt) * 100) / 100));
                                  }}
                                  className="bg-white hover:bg-slate-900 hover:text-white border border-slate-300 text-slate-800 px-2 py-0.5 rounded text-[10px] font-mono transition"
                                >
                                  +{amt} ر.س
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => {
                                  const cost = parseFloat(draft.costPrice || '0') || 0;
                                  updateDraftPricing('markupAmount', String(Math.round(cost * 0.5 * 100) / 100));
                                }}
                                className="bg-white hover:bg-slate-900 hover:text-white border border-slate-300 text-slate-800 px-2 py-0.5 rounded text-[10px] font-mono transition"
                              >
                                +50% ربح
                              </button>
                            </div>

                            <p className="text-[10px] text-slate-600 border-t border-slate-200 pt-2">
                              ملخص التسعير: الأصلي <strong className="font-mono">{draft.costPrice}</strong> ر.س + زيادتك{' '}
                              <strong className="font-mono text-emerald-700">{draft.markupAmount || '0'}</strong> ر.س = سعر المتجر{' '}
                              <strong className="font-mono text-slate-900">{draft.price}</strong> ر.س
                            </p>
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-700 mb-1">التصنيف في المتجر:</label>
                            <input
                              type="text"
                              required
                              value={draft.category}
                              onChange={e => setDraft({ ...draft, category: e.target.value })}
                              className="w-full bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={publishing}
                        className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium py-3 rounded transition flex items-center justify-center gap-2 text-xs shadow-xs disabled:opacity-50"
                      >
                        <CheckCircle className="w-4 h-4 text-emerald-400" />
                        {publishing ? 'جاري النشر في متجرنا...' : 'اعتماد ونشر المنتج وصوره في متجرنا الآن'}
                      </button>
                    </form>
                  )}
                </div>
              </div>

              {/* Existing Products List */}
              <div className="bg-white border border-slate-300 rounded p-5 space-y-4">
                <h3 className="font-bold text-xs text-slate-900">المنتجات المنشورة في متجرنا ({products.length})</h3>
                {products.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد منتجات منشورة حتى الآن.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {products.map(prod => (
                      <div key={prod.id} className="bg-white border border-slate-300 rounded overflow-hidden flex flex-col justify-between">
                        <div>
                          <div className="h-40 overflow-hidden relative border-b border-slate-200 bg-slate-50">
                            <img src={prod.image} alt={prod.title} className="w-full h-full object-cover" />
                            <span className="absolute top-2 right-2 bg-white border border-slate-300 text-slate-900 text-xs px-2 py-0.5 rounded font-mono font-bold">
                              {prod.price} ر.س
                            </span>
                            {Array.isArray(prod.images) && prod.images.length > 1 && (
                              <span className="absolute bottom-2 right-2 bg-slate-900/80 text-white text-[10px] px-2 py-0.5 rounded">
                                {prod.images.length} صور
                              </span>
                            )}
                          </div>
                          <div className="p-3 space-y-1">
                            <span className="text-[10px] bg-slate-100 border border-slate-200 text-slate-700 px-2 py-0.5 rounded">{prod.category}</span>
                            <h4 className="font-bold text-xs text-slate-900 line-clamp-1">{prod.title}</h4>
                            <p className="text-[11px] text-slate-600 line-clamp-2">{prod.description}</p>
                            <p className="text-[10px] text-slate-500 pt-1">
                              الأصلي: {prod.costPrice} ر.س | الربح: {(prod.price - prod.costPrice).toFixed(2)} ر.س
                            </p>
                          </div>
                        </div>
                        <div className="p-3 pt-0 flex items-center justify-between border-t border-slate-200 mt-2">
                          <span className="text-[11px] text-slate-500">المورد: علي إكسبريس</span>
                          <button
                            onClick={() => handleDeleteProduct(prod.id)}
                            className="text-red-600 hover:text-red-700 text-xs flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> حذف
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==========================================
              TAB 2: ADMIN AI (MARKET PRICING + DIRECT PRODUCT PUBLISHING)
              ========================================== */}
          {adminTab === 'ai' && (
            <div
              onPaste={e => {
                const items = e.clipboardData?.items;
                if (!items) return;
                for (let i = 0; i < items.length; i++) {
                  if (items[i].type.startsWith('image/')) {
                    const file = items[i].getAsFile();
                    if (file) {
                      e.preventDefault();
                      readAdminAiImageFile(file);
                    }
                  }
                }
              }}
              className="bg-white border border-slate-300 rounded p-5 space-y-4 max-w-4xl mx-auto shadow-xs"
            >
              <div className="border-b border-slate-200 pb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                    <Bot className="w-4 h-4 text-slate-800" /> الذكاء الاصطناعي للإدارة وتسعير السوق
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    يفحص أسعار السوق مباشرة، يناقشك في السعر المناسب، وينشر أو يعدّل المنتجات في متجرنا بالصور الأصلية فوراً.
                  </p>
                </div>
                <span className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] px-2.5 py-1 rounded font-medium">
                  بحث السوق + نشر مباشر
                </span>
              </div>

              <div className="h-80 overflow-y-auto bg-slate-50 border border-slate-200 rounded p-4 space-y-3">
                {adminAiMessages.map((msg, idx) => (
                  <div key={idx} className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                    <div className={`max-w-[88%] rounded p-3 text-xs leading-relaxed whitespace-pre-wrap ${msg.sender === 'user' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-800'}`}>
                      {msg.images && msg.images.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-2">
                          {msg.images.map((src, imIdx) => (
                            <img key={imIdx} src={src} alt="مرفق" className="w-16 h-16 object-cover rounded border border-white/20" />
                          ))}
                        </div>
                      )}
                      {msg.text}
                      {msg.actions && msg.actions.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-200 flex flex-wrap gap-1.5">
                          {msg.actions.map((act, aIdx) => (
                            <span key={aIdx} className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] px-2 py-0.5 rounded font-medium">
                              ✓ {act}
                            </span>
                          ))}
                        </div>
                      )}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-200 space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 block">مصادر أسعار السوق:</span>
                          <div className="flex flex-wrap gap-1.5">
                            {msg.sources.map((src, sIdx) => (
                              <a
                                key={sIdx}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-[10px] px-2 py-0.5 rounded underline"
                              >
                                {src.title}
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1">{msg.time}</span>
                  </div>
                ))}
                {adminAiLoading && (
                  <div className="flex items-center gap-2 text-xs text-slate-600 bg-white p-2.5 rounded border border-slate-200 w-fit">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" /> جاري فحص سعر السوق والرد وتحديث المتجر...
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {[
                  'شوف أسعار السوق لمنتجات المتجر واقترح السعر المناسب للبيع',
                  'أضف منتج سماعات بلوتوث أنيقة بسعر السوق التنافسي للمتجر',
                  'افحص صحة الخادم وأرباح المتجر وبوابات الدفع الآن'
                ].map((prompt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendAdminAi(prompt)}
                    className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 px-3 py-1.5 rounded text-[11px] transition"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {adminAiImages.length > 0 && (
                <div className="flex flex-wrap gap-2 bg-slate-50 border border-slate-200 rounded p-2">
                  {adminAiImages.map(im => (
                    <div key={im.id} className="relative w-14 h-14 rounded overflow-hidden border border-slate-300">
                      <img src={im.preview} alt="صورة مرفقة" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setAdminAiImages(prev => prev.filter(x => x.id !== im.id))}
                        className="absolute top-0.5 left-0.5 bg-white text-red-600 rounded-full p-0.5"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={e => {
                  e.preventDefault();
                  handleSendAdminAi();
                }}
                className="flex items-center gap-2"
              >
                <label
                  title="إرفاق صورة منتج ليضيفه الذكاء بسعر السوق"
                  className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 p-2 rounded cursor-pointer transition shrink-0"
                >
                  <ImageIcon className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={e => {
                      const files = Array.from(e.target.files || []);
                      files.forEach(f => readAdminAiImageFile(f));
                      e.target.value = '';
                    }}
                  />
                </label>
                <input
                  type="text"
                  value={adminAiInput}
                  onChange={e => setAdminAiInput(e.target.value)}
                  placeholder="اطلب من الذكاء إضافة منتج بسعر السوق، فحص الأسعار، أو تعديل منتج (يمكنك لصق صورة Ctrl+V)..."
                  className="flex-1 bg-white border border-slate-300 rounded px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
                />
                <button
                  type="submit"
                  disabled={adminAiLoading}
                  className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded text-xs font-medium transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" /> إرسال
                </button>
              </form>
            </div>
          )}

          {/* TAB 3: ULTRA-FAST PER-SECOND SSE DAEMONS, FULL 6-SUBSYSTEM CHECK & COPILOT */}
          {adminTab === 'daemons' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-300 rounded p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                      <Activity className="w-4 h-4 text-slate-800" /> خوادم التشغيل المباشرة بالثانية والفحص الشامل
                    </h2>
                    <span className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] px-2 py-0.5 rounded font-medium flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
                      بث فوري بالثانية {liveHealth?.serverClock ? `(${liveHealth.serverClock})` : ''}
                    </span>
                    <span className="bg-slate-100 border border-slate-300 text-slate-700 text-[10px] px-2 py-0.5 rounded font-medium">
                      استجابة الحلقة: {liveHealth?.eventLoopLagMs ?? 0.1}ms
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1">
                    اتصال دفع فوري كل ثانية بدون تأخير لمتابعة الخوادم، الذاكرة، القرص، الصور، بوابات الدفع، والذكاء الاصطناعي.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => runServerHealthCheck(true)}
                    disabled={checkingHealth}
                    className="bg-white hover:bg-slate-100 border border-slate-300 text-slate-900 px-3.5 py-2 rounded text-xs transition flex items-center gap-1.5 disabled:opacity-50 font-medium"
                  >
                    <Cpu className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
                    {checkingHealth ? 'جاري الفحص الشامل...' : 'فحص شامل لجميع الخوادم'}
                  </button>
                  <button
                    onClick={runSelfHealing}
                    disabled={healing}
                    className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded text-xs transition flex items-center gap-1.5 disabled:opacity-50 font-medium"
                  >
                    {healing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Shield className="w-3.5 h-3.5" />}
                    {healing ? 'جاري الفحص والإصلاح...' : 'فحص وإصلاح شامل (صفر أخطاء)'}
                  </button>
                </div>
              </div>

              {/* Live Per-Second Server Telemetry Cards */}
              {liveHealth && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                  <div className="bg-white border border-slate-300 rounded p-3">
                    <span className="text-[10px] text-slate-500 block">نبض الخادم بالثانية</span>
                    <span className="font-bold text-slate-900 font-mono text-sm block mt-0.5">
                      {formatUptime(liveHealth.uptimeSeconds || 0)}
                    </span>
                    <span className="text-[10px] text-emerald-700 font-mono">
                      نبضات: #{liveHealth.tickCount || 0} | سرعة {liveHealth.eventLoopLagMs ?? 0.1}ms
                    </span>
                  </div>
                  <div className="bg-white border border-slate-300 rounded p-3">
                    <span className="text-[10px] text-slate-500 block">استهلاك ذاكرة الخادم</span>
                    <span className="font-bold text-slate-900 font-mono text-sm block mt-0.5">
                      {liveHealth.memoryRssMb || 0} MB
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">Heap: {liveHealth.memoryHeapMb || 0} MB</span>
                  </div>
                  <div className="bg-white border border-slate-300 rounded p-3">
                    <span className="text-[10px] text-slate-500 block">محرك الذكاء الاصطناعي</span>
                    <span className="font-bold text-slate-900 text-[11px] block mt-0.5">
                      {liveHealth.aiStatus || (liveHealth.aiConfigured ? 'متصل وجاهز' : 'تحقق من المفتاح')}
                    </span>
                    <span className="text-[10px] text-emerald-700 font-mono">
                      {liveHealth.aiLatencyMs != null ? `الاستجابة: ${liveHealth.aiLatencyMs}ms` : `إصلاحات تلقائية: ${liveHealth.autoHealFixesTotal || 0}`}
                    </span>
                  </div>
                  <div className="bg-white border border-slate-300 rounded p-3">
                    <span className="text-[10px] text-slate-500 block">فحص المنتجات والصور والمخزون</span>
                    <span className="font-bold text-slate-900 text-sm font-mono block mt-0.5">
                      {products.length} منتج | {orders.length} طلب
                    </span>
                    <span className="text-[10px] text-slate-600">
                      صور ناقصة: {liveHealth.missingImageCount || 0} • مخزون منخفض: {liveHealth.lowStockCount || 0}
                    </span>
                  </div>
                </div>
              )}

              {/* 6-Subsystem Comprehensive Audit Matrix */}
              {subsystemChecks.length > 0 && (
                <div className="bg-white border border-slate-300 rounded p-4 space-y-2.5">
                  <span className="text-xs font-bold text-slate-900 block">
                    نتائج الفحص الشامل لجميع مكونات الخادم ({subsystemChecks.filter(c => c.ok).length}/{subsystemChecks.length} سليمة):
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {subsystemChecks.map(chk => (
                      <div key={chk.id} className={`border rounded p-2.5 text-[11px] flex items-start justify-between gap-2 ${chk.ok ? 'bg-emerald-50/60 border-emerald-200' : 'bg-amber-50 border-amber-300'}`}>
                        <div>
                          <span className="font-bold text-slate-900 block">{chk.name}</span>
                          <span className="text-[10px] text-slate-700">{chk.detail}</span>
                        </div>
                        <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0 border ${chk.ok ? 'bg-white text-emerald-800 border-emerald-200' : 'bg-white text-amber-800 border-amber-200'}`}>
                          {chk.latencyMs}ms
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {healMessage && (
                <div className="bg-slate-50 border border-slate-300 text-slate-800 text-xs p-3 rounded flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-700 shrink-0" /> <span>{healMessage}</span>
                </div>
              )}

              {/* Embedded Operating Servers AI Engineer & Auto-Repair Panel */}
              <div className="bg-white border-2 border-slate-900 rounded p-5 space-y-4 shadow-xs">
                <div className="border-b border-slate-200 pb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                      <Bot className="w-4 h-4 text-slate-900" /> الذكاء الاصطناعي عند خوادم التشغيل (فحص وتعديل وإصلاح تلقائي)
                    </h3>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      اطلب منه فحص استهلاك المنتجات والمخزون، فحص صور المنتجات، تعديل أي سعر أو كمية، أو إصلاح أي خلل بالتطبيق فوراً.
                    </p>
                  </div>
                  <span className="bg-slate-900 text-white text-[10px] px-2.5 py-1 rounded font-medium">
                    تنفيذ مباشر على الخادم
                  </span>
                </div>

                <div className="h-64 overflow-y-auto bg-slate-50 border border-slate-200 rounded p-3.5 space-y-3">
                  {daemonAiMessages.map((msg, idx) => (
                    <div key={idx} className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                      <div className={`max-w-[90%] rounded p-3 text-xs leading-relaxed whitespace-pre-wrap ${msg.sender === 'user' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-800'}`}>
                        {msg.text}
                        {msg.actions && msg.actions.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-slate-200 flex flex-wrap gap-1.5">
                            {msg.actions.map((act, aIdx) => (
                              <span key={aIdx} className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] px-2 py-0.5 rounded font-medium">
                                ✓ {act}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <span className="text-[9px] text-slate-400 mt-0.5 font-mono">{msg.time}</span>
                    </div>
                  ))}
                  {daemonAiLoading && (
                    <div className="flex items-center gap-2 text-xs text-slate-700 bg-white p-2.5 rounded border border-slate-200 w-fit">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" /> جاري الفحص وتنفيذ الإصلاح على الخادم...
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    'افحص استهلاك المنتجات والمخزون والصور الآن',
                    'افحص صور جميع المنتجات وأصلح أي خلل فوراً',
                    'راجع الأسعار والأرباح وأصلح أي خلل بالتطبيق',
                    'افحص جميع الخوادم وخادم الأمان الساعي وأعد تنشيطها'
                  ].map((quickCmd, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSendDaemonAi(quickCmd)}
                      disabled={daemonAiLoading}
                      className="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 px-2.5 py-1 rounded text-[11px] transition disabled:opacity-50"
                    >
                      {quickCmd}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={e => {
                    e.preventDefault();
                    handleSendDaemonAi();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={daemonAiInput}
                    onChange={e => setDaemonAiInput(e.target.value)}
                    placeholder="اكتب أمرك للخادم الذكي (مثال: افحص استهلاك المنتج / أصلح الصور / عدّل سعر السماعة إلى 99)..."
                    className="flex-1 bg-white border border-slate-300 rounded px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={daemonAiLoading}
                    className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded text-xs font-medium transition flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> فحص وتنفيذ
                  </button>
                </form>

                {/* Live Product Consumption & Image Audit Summary */}
                {Array.isArray(storeData?.productAudit) && storeData.productAudit.length > 0 && (
                  <div className="border-t border-slate-200 pt-3 space-y-2">
                    <span className="text-[11px] font-bold text-slate-800 block">
                      مراقبة استهلاك المنتجات وسلامة الصور لحظياً ({storeData.productAudit.length} منتج):
                    </span>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {storeData.productAudit.map((item: any) => (
                        <div key={item.id} className="bg-slate-50 border border-slate-200 rounded p-2.5 flex items-center justify-between gap-2 text-[11px]">
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 block truncate">{item.title}</span>
                            <span className="text-[10px] text-slate-600 font-mono">
                              المبيعات: {item.salesCount} • المتبقي: {item.stock} • الصور: {item.imagesCount} • الربح: {item.profitPerUnit} ر.س
                            </span>
                          </div>
                          <span className={`text-[10px] px-2 py-0.5 rounded border shrink-0 font-medium ${
                            item.issues.length === 0
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}>
                            {item.issues.length === 0 ? 'سليم 100%' : item.issues[0]}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {backgroundDaemons.map((d: any) => {
                  const isBusy = daemonBusyId === d.id;
                  const isEnabled = d.enabled !== false;
                  return (
                    <div key={d.id} className="bg-white border border-slate-300 rounded p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-slate-900 flex items-center gap-2">
                          <Server className={`w-3.5 h-3.5 ${isEnabled ? 'text-emerald-700' : 'text-amber-600'}`} /> {d.name}
                        </span>
                        <span className={`border text-[10px] px-2 py-0.5 rounded font-medium ${isEnabled ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                          {d.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600">{d.lastDetail || d.description}</p>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 text-[11px]">
                        <div>
                          <span className="text-slate-500 block text-[10px]">آخر فحص بالثانية:</span>
                          <span className="text-slate-900 font-bold font-mono text-xs">{d.lastCheck || 'الآن'}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px]">الاستجابة:</span>
                          <span className="text-slate-700 font-mono">{d.latencyMs ?? 0.1}ms</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px]">النبضات/العمليات:</span>
                          <span className="text-slate-900 font-mono font-bold">{d.actionsCount}</span>
                        </div>
                      </div>

                      {/* Real Per-Daemon Control Buttons */}
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDaemonAction(d.id, 'test')}
                          className="flex-1 bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 py-1.5 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 disabled:opacity-50"
                        >
                          <Activity className="w-3 h-3" /> فحص الآن
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDaemonAction(d.id, 'restart')}
                          className="flex-1 bg-slate-900 hover:bg-slate-800 text-white py-1.5 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 disabled:opacity-50"
                        >
                          <Power className="w-3 h-3" /> إعادة تشغيل
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDaemonAction(d.id, isEnabled ? 'pause' : 'resume')}
                          className={`py-1.5 px-2.5 rounded text-[11px] font-medium border flex items-center justify-center gap-1 disabled:opacity-50 ${
                            isEnabled
                              ? 'bg-white hover:bg-amber-50 border-slate-300 text-slate-700'
                              : 'bg-emerald-700 hover:bg-emerald-800 border-emerald-700 text-white'
                          }`}
                        >
                          {isEnabled ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          {isEnabled ? 'إيقاف' : 'تشغيل'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="bg-white border border-slate-300 rounded p-5 space-y-3">
                <h3 className="font-bold text-xs text-slate-900">سجل عمل الخوادم المباشر</h3>
                <div className="space-y-2">
                  {securityLogs.map((log: any, lIdx: number) => (
                    <div key={`${log.id || 'LOG'}-${lIdx}`} className="bg-slate-50 border border-slate-200 rounded p-2.5 flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-600 font-mono font-semibold">[{log.daemon}]</span>
                        <span className="text-slate-800">{log.message}</span>
                      </div>
                      <span className="text-slate-500 font-mono text-[10px] shrink-0">{log.time}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: REAL PAYMENT METHODS SETUP (BANK TRANSFER, VISA, MASTERCARD, APPLE PAY, PAYPAL) */}
          {adminTab === 'payments' && (
            <div className="space-y-5 max-w-5xl mx-auto">
              <div className="bg-amber-50 border border-amber-300 rounded p-4 text-xs text-amber-950 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-amber-800 shrink-0" /> تنبيه أمان مهم: لا تضع رقم بطاقتك الشخصية أو رمز CVV أبداً
                </p>
                <p className="text-[11px] leading-relaxed">
                  استلام المدفوعات بالفيزا والماستر كارد وApple Pay وPayPal لا يتم بإدخال بطاقتك الشخصية، بل بربط حسابك التجاري في Stripe وPayPal عبر مفاتيح API السرية في إعدادات Secrets بالمنصة. أما التحويل البنكي فيُضبط أدناه بإدخال اسم البنك والآيبان لاستقبال التحويلات مباشرة.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* 1. Bank Transfer Config Form */}
                <form onSubmit={handleSavePaymentSettings} className="bg-white border border-slate-300 rounded p-5 space-y-3 text-xs">
                  <div className="border-b border-slate-200 pb-3 flex items-center justify-between">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Landmark className="w-4 h-4 text-slate-800" /> 1. التحويل البنكي (مباشر لحسابك)
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded border font-medium ${storeData?.paymentCapabilities?.bankTransferReady ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-300'}`}>
                      {storeData?.paymentCapabilities?.bankTransferReady ? 'مفعل وجاهز' : 'بحاجة لبيانات الآيبان'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-slate-700 mb-1 font-medium">اسم البنك (مثال: مصرف الراجحي / البنك الأهلي):</label>
                    <input
                      type="text"
                      required
                      value={bankForm.bankName}
                      onChange={e => setBankForm({ ...bankForm, bankName: e.target.value })}
                      placeholder="مصرف الراجحي"
                      className="w-full bg-slate-50 border border-slate-300 rounded px-3 py-2 text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 mb-1 font-medium">اسم صاحب الحساب (المستفيد):</label>
                    <input
                      type="text"
                      required
                      value={bankForm.accountHolder}
                      onChange={e => setBankForm({ ...bankForm, accountHolder: e.target.value })}
                      placeholder="الاسم الكامل المسجل بالبنك"
                      className="w-full bg-slate-50 border border-slate-300 rounded px-3 py-2 text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 mb-1 font-medium">رقم الآيبان (IBAN):</label>
                    <input
                      type="text"
                      required
                      value={bankForm.iban}
                      onChange={e => setBankForm({ ...bankForm, iban: e.target.value })}
                      placeholder="SA0000000000000000000000"
                      className="w-full bg-slate-50 border border-slate-300 rounded px-3 py-2 text-slate-900 font-mono text-left"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 mb-1 font-medium">رقم الحساب البنكي (اختياري):</label>
                    <input
                      type="text"
                      value={bankForm.accountNumber}
                      onChange={e => setBankForm({ ...bankForm, accountNumber: e.target.value })}
                      placeholder="اختياري"
                      className="w-full bg-slate-50 border border-slate-300 rounded px-3 py-2 text-slate-900 font-mono text-left"
                      dir="ltr"
                    />
                  </div>

                  {bankSaveMsg && (
                    <div className="bg-slate-50 border border-slate-300 text-slate-800 p-2.5 rounded text-[11px]">
                      {bankSaveMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingBank}
                    className="w-full bg-slate-900 hover:bg-slate-800 text-white py-2.5 rounded font-medium transition disabled:opacity-50"
                  >
                    {savingBank ? 'جاري الحفظ...' : 'حفظ وتفعيل التحويل البنكي'}
                  </button>
                </form>

                {/* 2-5. Visa, Mastercard, Apple Pay & PayPal Status */}
                <div className="space-y-4">
                  <div className="bg-white border border-slate-300 rounded p-5 space-y-3 text-xs">
                    <div className="border-b border-slate-200 pb-3 flex items-center justify-between">
                      <span className="font-bold text-slate-900 flex items-center gap-1.5">
                        <CreditCard className="w-4 h-4 text-slate-800" /> 2-4. فيزا + ماستر كارد + Apple Pay (للآيفون)
                      </span>
                      <span className={`text-[10px] px-2 py-0.5 rounded border font-medium ${storeData?.paymentCapabilities?.visaMasterReady ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                        {storeData?.paymentCapabilities?.visaMasterReady ? 'متصل عبر Stripe' : 'يتطلب STRIPE_SECRET_KEY'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      يدعم الدفع الفوري ببطاقات <strong>Visa</strong> و<strong>Mastercard</strong> وزر <strong>Apple Pay</strong> تلقائياً على أجهزة iPhone في متصفح Safari عبر بوابة Stripe الآمنة.
                    </p>
                    <div className="bg-slate-50 border border-slate-200 rounded p-2.5 text-[11px] space-y-1">
                      <span className="font-bold text-slate-800 block">متطلب التفعيل الحقيقي في Secrets:</span>
                      <code className="block font-mono text-[10px] text-slate-900">STRIPE_SECRET_KEY=sk_live_...</code>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-300 rounded p-5 space-y-3 text-xs">
                    <div className="border-b border-slate-200 pb-3 flex items-center justify-between">
                      <span className="font-bold text-slate-900 flex items-center gap-1.5">
                        <Wallet className="w-4 h-4 text-slate-800" /> 5. باي بال (PayPal Checkout)
                      </span>
                      <span className={`text-[10px] px-2 py-0.5 rounded border font-medium ${storeData?.paymentCapabilities?.paypalReady ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                        {storeData?.paymentCapabilities?.paypalReady ? 'متصل عبر PayPal' : 'يتطلب مفاتيح PayPal'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      يتيح للعملاء الدفع بحساب PayPal والتحصيل المؤكد مباشرة لحسابك التجاري في PayPal Business.
                    </p>
                    <div className="bg-slate-50 border border-slate-200 rounded p-2.5 text-[11px] space-y-1">
                      <span className="font-bold text-slate-800 block">متطلب التفعيل الحقيقي في Secrets:</span>
                      <code className="block font-mono text-[10px] text-slate-900">PAYPAL_CLIENT_ID=...</code>
                      <code className="block font-mono text-[10px] text-slate-900">PAYPAL_CLIENT_SECRET=...</code>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: ORDERS & DELIVERY RECORDS */}
          {adminTab === 'orders' && (
            <div className="bg-white border border-slate-300 rounded p-6 space-y-5 shadow-xs">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-200 pb-3 gap-2">
                <div>
                  <h2 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                    <Truck className="w-4 h-4 text-slate-800" /> سجلات التوصيل والشحن المباشر لعلي إكسبريس ({orders.length})
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    متابعة المدفوعات المؤكدة، الحوالات البنكية، وعناوين الشحن وأرقام التتبع.
                  </p>
                </div>
                <span className="bg-slate-100 text-slate-700 border border-slate-300 text-[10px] px-2.5 py-1 rounded font-medium">
                  تحديث تلقائي وفوري
                </span>
              </div>

              {orders.length === 0 ? (
                <div className="text-center py-10 space-y-2">
                  <Truck className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-600 font-medium">لا توجد طلبات توصيل مسجلة حتى الآن.</p>
                  <p className="text-[11px] text-slate-400">ستظهر هنا أي طلبات جديدة بمجرد إتمام العميل للدفع أو تسجيل حوالة بنكية.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {orders.map(order => (
                    <div key={order.id} className="bg-white border border-slate-300 rounded-lg p-5 space-y-4 text-xs shadow-xs">
                      <div className="flex flex-wrap items-center justify-between pb-3 border-b border-slate-200 gap-2">
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-slate-900 text-sm font-mono">{order.id}</span>
                          <span className="text-[11px] text-slate-500">{new Date(order.createdAt).toLocaleString('ar-SA')}</span>
                          {order.paymentMethodLabel && (
                            <span className="text-[10px] bg-slate-100 border border-slate-200 px-2 py-0.5 rounded font-medium text-slate-700">
                              {order.paymentMethodLabel}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`border px-2.5 py-0.5 rounded font-medium ${order.paymentVerified ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                            {order.paymentStatus}
                          </span>
                          <span className="bg-slate-900 text-white px-3 py-0.5 rounded font-mono font-bold">
                            {order.totalAmount} ر.س
                          </span>
                        </div>
                      </div>

                      {/* Pending Bank Transfer Verification Banner for Admin */}
                      {order.paymentMethod === 'bank_transfer' && !order.paymentVerified && (
                        <div className="bg-amber-50 border border-amber-300 rounded p-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1">
                            <span className="font-bold text-amber-950 block">حوالة بنكية بانتظار المراجعة والتأكيد:</span>
                            <p className="text-[11px] text-amber-900">
                              رقم المرجع / المحوّل: <strong className="font-mono">{order.transferReference || 'غير مذكور'}</strong>
                            </p>
                            {order.receiptImage && order.receiptImage.startsWith('data:image/') && (
                              <img src={order.receiptImage} alt="إيصال التحويل البنكي" className="w-28 h-20 object-cover rounded border border-amber-300 mt-1" />
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleConfirmBankOrder(order.id)}
                            className="bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 rounded text-xs font-medium transition"
                          >
                            تأكيد استلام الحوالة وتحويله للشحن
                          </button>
                        </div>
                      )}

                      <div className="bg-slate-50 border border-slate-200 rounded p-3">
                        <span className="text-[10px] text-slate-500 block mb-2 font-bold">مراحل مسار الشحن والتوصيل:</span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-[10px]">
                          <div className="bg-white border border-slate-200 p-2 rounded">
                            <span className={`font-bold block mb-0.5 ${order.paymentVerified ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {order.paymentVerified ? '✓' : '⏳'} 1. التحقق من الدفع
                            </span>
                            <span className="text-slate-400 text-[9px]">{order.paymentVerified ? 'تم التأكيد' : 'بانتظار المطابقة'}</span>
                          </div>
                          <div className="bg-white border border-slate-200 p-2 rounded">
                            <span className={`font-bold block mb-0.5 ${order.paymentVerified ? 'text-emerald-700' : 'text-slate-500'}`}>
                              {order.paymentVerified ? '✓' : '•'} 2. توجيه العنوان
                            </span>
                            <span className="text-slate-400 text-[9px]">مورد علي إكسبريس</span>
                          </div>
                          <div className="bg-white border border-slate-200 p-2 rounded">
                            <span className="text-slate-800 font-bold block mb-0.5">✈️ 3. الشحن الدولي</span>
                            <span className="text-slate-500 text-[9px]">{order.paymentVerified ? 'قيد التجهيز' : 'بانتظار التأكيد'}</span>
                          </div>
                          <div className="bg-white border border-slate-200 p-2 rounded">
                            <span className="text-slate-800 font-bold block mb-0.5">📦 4. التوصيل للعميل</span>
                            <span className="text-slate-500 text-[9px]">متابعة مباشرة</span>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="bg-slate-50 p-3 rounded border border-slate-200 space-y-1">
                          <span className="text-slate-700 font-bold block text-[11px]">📍 عنوان التوصيل للعميل:</span>
                          <p className="text-slate-900 font-medium">{order.customerName}</p>
                          <p className="text-slate-600 font-mono text-[11px]">{order.customerPhone}</p>
                          <p className="text-slate-800 leading-relaxed text-[11px] mt-1 bg-white p-2 rounded border border-slate-200">
                            {order.address}
                          </p>
                        </div>

                        <div className="bg-slate-50 p-3 rounded border border-slate-200 space-y-1">
                          <span className="text-slate-700 font-bold block text-[11px]">المنتجات المطلوبة:</span>
                          <div className="space-y-1 mt-1">
                            {order.items.map((item: any, idx: number) => (
                              <div key={idx} className="text-slate-800 bg-white p-1.5 rounded border border-slate-200 flex items-center justify-between text-[11px]">
                                <span className="line-clamp-1">{item.title}</span>
                                <span className="text-slate-500 shrink-0 font-mono">x{item.quantity}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="bg-slate-50 p-3 rounded border border-slate-200 space-y-2 flex flex-col justify-between">
                          <div>
                            <span className="text-slate-700 font-bold block text-[11px]">بوليصة شحن علي إكسبريس:</span>
                            <div className="flex items-center gap-1.5 mt-1">
                              <span className="text-slate-900 font-mono font-bold bg-white px-2 py-1 rounded border border-slate-200 text-[11px] flex-1">
                                {order.trackingNumber}
                              </span>
                              <button
                                onClick={() => navigator.clipboard.writeText(order.trackingNumber)}
                                className="bg-slate-200 hover:bg-slate-300 text-slate-800 px-2 py-1 rounded text-[10px] shrink-0 font-medium transition"
                              >
                                نسخ
                              </button>
                            </div>
                            <p className="text-slate-500 text-[10px] mt-1">{order.aiShippingLog || 'العنوان سليم ومكتمل.'}</p>
                          </div>

                          <button
                            onClick={() => inspectOrderAI(order.id, order.address, order.customerName)}
                            className="w-full bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 rounded text-[11px] transition font-medium flex items-center justify-center gap-1"
                          >
                            <Sparkles className="w-3.5 h-3.5" /> فحص وتدقيق العنوان بالذكاء الاصطناعي
                          </button>
                        </div>
                      </div>

                      {inspectingOrderId === order.id && inspectionResult && (
                        <div className="bg-slate-50 border border-slate-300 p-3 rounded text-[11px] text-slate-800 space-y-1">
                          <span className="font-bold text-slate-900 flex items-center gap-1">
                            <Sparkles className="w-3.5 h-3.5 text-slate-800" /> تقرير فحص العنوان بالذكاء الاصطناعي:
                          </span>
                          <p className="leading-relaxed">{inspectionResult}</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {/* ==========================================
          MODAL: DIRECT CART & REAL 5 PAYMENT METHODS
          ========================================== */}
      {isCartOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 font-sans" dir="rtl">
          <div className="bg-white border border-slate-300 rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 text-xs shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-slate-800" /> سلة الشراء والدفع الآمن الحقيقي
              </h3>
              <button onClick={() => setIsCartOpen(false)} className="text-slate-500 hover:text-slate-900 p-1">✕</button>
            </div>

            {cart.length === 0 ? (
              <div className="text-center py-8 space-y-3">
                <ShoppingBag className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-slate-600 font-medium">سلة الشراء فارغة حالياً.</p>
                <button
                  onClick={() => setIsCartOpen(false)}
                  className="bg-slate-900 text-white px-4 py-1.5 rounded text-xs"
                >
                  تصفح المنتجات
                </button>
              </div>
            ) : (
              <form onSubmit={handleDirectCheckout} className="space-y-4">
                <div className="space-y-2 border-b border-slate-200 pb-4">
                  <span className="font-bold text-slate-800 block mb-2">المنتجات المختارة:</span>
                  {cart.map(item => (
                    <div key={item.productId} className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 p-2.5 rounded">
                      <div className="flex items-center gap-3">
                        <img src={item.image} alt={item.title} className="w-12 h-12 object-cover rounded border border-slate-300 shrink-0" />
                        <div>
                          <h4 className="font-bold text-xs text-slate-900 line-clamp-1">{item.title}</h4>
                          <span className="text-[11px] text-slate-600 font-mono">{item.price} ر.س</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-600 font-medium">الكمية: {item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => setCart(prev => prev.filter(p => p.productId !== item.productId))}
                          className="text-red-500 hover:text-red-700 text-xs px-1"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-3">
                  <span className="font-bold text-slate-800 block">عنوان التوصيل المباشر وبيانات العميل:</span>
                  <div>
                    <label className="block text-slate-600 mb-1">الاسم الكامل:</label>
                    <input
                      type="text"
                      required
                      value={checkoutForm.customerName}
                      onChange={e => setCheckoutForm({ ...checkoutForm, customerName: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded px-3 py-2 text-slate-900"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-600 mb-1">رقم الجوال:</label>
                      <input
                        type="text"
                        required
                        value={checkoutForm.customerPhone}
                        onChange={e => setCheckoutForm({ ...checkoutForm, customerPhone: e.target.value })}
                        className="w-full bg-white border border-slate-300 rounded px-3 py-2 text-slate-900 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">البريد الإلكتروني:</label>
                      <input
                        type="email"
                        required
                        value={checkoutForm.customerEmail}
                        onChange={e => setCheckoutForm({ ...checkoutForm, customerEmail: e.target.value })}
                        className="w-full bg-white border border-slate-300 rounded px-3 py-2 text-slate-900 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-600 mb-1">عنوان التوصيل بالتفصيل (المدينة، الحي، الشارع، المنزل):</label>
                    <textarea
                      required
                      rows={2}
                      value={checkoutForm.address}
                      onChange={e => setCheckoutForm({ ...checkoutForm, address: e.target.value })}
                      placeholder="مثال: الرياض، حي النرجس، شارع عثمان بن عفان، فيلا 22"
                      className="w-full bg-white border border-slate-300 rounded px-3 py-2 text-slate-900"
                    />
                  </div>

                  {/* 5 Payment Methods */}
                  <div className="space-y-2">
                    <label className="block font-bold text-slate-800">اختر طريقة الدفع المعتمدة:</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {[
                        { id: 'bank_transfer', label: 'تحويل بنكي', icon: Landmark, ready: Boolean(storeData?.paymentCapabilities?.bankTransferReady) },
                        { id: 'visa', label: 'فيزا (Visa)', icon: CreditCard, ready: Boolean(storeData?.paymentCapabilities?.visaMasterReady) },
                        { id: 'mastercard', label: 'ماستر كارد', icon: CreditCard, ready: Boolean(storeData?.paymentCapabilities?.visaMasterReady) },
                        { id: 'apple_pay', label: 'Apple Pay (آيفون)', icon: Smartphone, ready: Boolean(storeData?.paymentCapabilities?.applePayReady) },
                        { id: 'paypal', label: 'باي بال (PayPal)', icon: Wallet, ready: Boolean(storeData?.paymentCapabilities?.paypalReady) }
                      ].map(opt => {
                        const Icon = opt.icon;
                        const active = checkoutForm.paymentMethod === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setCheckoutForm({ ...checkoutForm, paymentMethod: opt.id as any });
                              setCheckoutError('');
                              setGatewayRedirectUrl('');
                            }}
                            className={`p-2 rounded border text-right transition flex flex-col justify-between gap-1 ${
                              active
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <span className="flex items-center gap-1.5 font-bold text-[11px]">
                              <Icon className="w-3.5 h-3.5 shrink-0" /> {opt.label}
                            </span>
                            <span className={`text-[9px] ${active ? (opt.ready ? 'text-emerald-300' : 'text-amber-300') : (opt.ready ? 'text-emerald-700' : 'text-amber-700')}`}>
                              {opt.ready ? 'مفعلة' : 'غير مربوطة بعد'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Bank Transfer Details & Reference Input */}
                  {checkoutForm.paymentMethod === 'bank_transfer' && (
                    <div className="bg-slate-50 border border-slate-300 rounded p-3 space-y-2.5">
                      {storeData?.bankTransferInfo ? (
                        <>
                          <span className="font-bold text-slate-900 block">بيانات الحساب البنكي للتحويل المباشر:</span>
                          <div className="bg-white border border-slate-200 rounded p-2.5 space-y-1 text-[11px]">
                            <p>البنك: <strong>{storeData.bankTransferInfo.bankName}</strong></p>
                            <p>اسم المستفيد: <strong>{storeData.bankTransferInfo.accountHolder}</strong></p>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] break-all" dir="ltr">IBAN: {storeData.bankTransferInfo.iban}</span>
                              <button
                                type="button"
                                onClick={() => navigator.clipboard.writeText(storeData.bankTransferInfo!.iban)}
                                className="bg-slate-100 hover:bg-slate-200 border border-slate-300 px-2 py-0.5 rounded text-[10px] shrink-0 flex items-center gap-1"
                              >
                                <Copy className="w-3 h-3" /> نسخ الآيبان
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="block text-slate-700 mb-1 font-medium">رقم مرجع الحوالة أو اسم الحساب المحوّل منه:</label>
                            <input
                              type="text"
                              required
                              value={checkoutForm.transferReference}
                              onChange={e => setCheckoutForm({ ...checkoutForm, transferReference: e.target.value })}
                              placeholder="مثال: رقم العملية 982341 - حساب خالد العتيبي"
                              className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-700 mb-1 font-medium">صورة إيصال التحويل (اختياري):</label>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={e => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                const reader = new FileReader();
                                reader.onload = () => {
                                  const res = String(reader.result || '');
                                  if (res.startsWith('data:image/')) {
                                    setCheckoutForm(prev => ({ ...prev, receiptImage: res }));
                                  }
                                };
                                reader.readAsDataURL(f);
                              }}
                              className="w-full text-[10px] text-slate-600"
                            />
                          </div>
                        </>
                      ) : (
                        <p className="text-[11px] text-amber-800">
                          حساب التحويل البنكي غير مضاف بعد من الإدارة. يمكن للإدارة إضافته من تبويب "بوابات وطرق الدفع".
                        </p>
                      )}
                    </div>
                  )}

                  {checkoutError && (
                    <div className="bg-red-50 border border-red-200 text-red-700 p-2.5 rounded text-[11px] flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{checkoutError}</span>
                    </div>
                  )}

                  {gatewayRedirectUrl && (
                    <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 p-3 rounded space-y-2 text-[11px]">
                      <p className="font-bold">تم تجهيز صفحة الدفع الآمنة الحقيقية بنجاح!</p>
                      <a
                        href={gatewayRedirectUrl}
                        target="_top"
                        rel="noopener noreferrer"
                        className="inline-block bg-slate-900 text-white px-4 py-2 rounded font-medium text-xs"
                      >
                        الانتقال الآن لإتمام الدفع الآمن
                      </a>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-slate-500 block text-[11px]">المبلغ الإجمالي:</span>
                    <span className="text-sm font-bold text-slate-900 font-mono">
                      {cartTotal.toFixed(2)} ر.س
                    </span>
                  </div>
                  <button
                    type="submit"
                    disabled={checkoutLoading}
                    className="bg-slate-900 hover:bg-slate-800 text-white px-5 py-2.5 rounded font-medium transition text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {checkoutLoading
                      ? 'جاري تجهيز بوابة الدفع...'
                      : checkoutForm.paymentMethod === 'bank_transfer'
                        ? 'إرسال بيانات التحويل البنكي'
                        : 'الانتقال للدفع الحقيقي الآمن'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==========================================
          MODAL: USER LOGIN
          ========================================== */}
      {loginModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 font-sans" dir="rtl">
          <div className="bg-white border border-slate-300 rounded-lg max-w-sm w-full p-6 space-y-4 shadow-xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                <User className="w-4 h-4 text-slate-700" /> تسجيل الدخول
              </h3>
              <button onClick={() => setLoginModalOpen(false)} className="text-slate-500 hover:text-slate-900">✕</button>
            </div>

            <p className="text-slate-600 leading-relaxed text-[11px]">
              أدخل بريدك الإلكتروني لتسجيل الدخول إلى حسابك.
            </p>

            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="block text-slate-700 mb-1 font-medium">البريد الإلكتروني:</label>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={e => setEmailInput(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded px-3 py-2 text-slate-900 font-mono"
                  placeholder="name@example.com"
                />
              </div>

              {loginError && (
                <div className="bg-red-50 border border-red-200 text-red-700 p-2.5 rounded text-[11px]">
                  {loginError}
                </div>
              )}

              <button
                type="submit"
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium py-2 rounded transition"
              >
                تسجيل الدخول
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ==========================================
          CUSTOMER SUPPORT AI CHATBOT (FAST RESPONSE)
          ========================================== */}
      <div className="fixed bottom-5 left-5 z-40 font-sans" dir="rtl">
        {!isSupportChatOpen ? (
          <button
            onClick={() => setIsSupportChatOpen(true)}
            className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2.5 rounded-full shadow-lg flex items-center gap-2 text-xs font-medium transition"
          >
            <MessageSquare className="w-4 h-4" /> خدمة العملاء والمساعدة الذكية
          </button>
        ) : (
          <div className="bg-white border border-slate-300 rounded-lg shadow-2xl w-80 sm:w-96 flex flex-col h-[440px] overflow-hidden text-xs">
            <div className="bg-slate-900 text-white p-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></div>
                <div>
                  <h4 className="font-bold text-xs">خدمة العملاء الذكية (متجرنا)</h4>
                  <p className="text-[10px] text-slate-300">رد فوري وسريع 24/7 لأي مشكلة</p>
                </div>
              </div>
              <button onClick={() => setIsSupportChatOpen(false)} className="text-slate-300 hover:text-white">✕</button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-slate-50">
              {supportMessages.map((msg, idx) => (
                <div key={idx} className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                  <div className={`max-w-[85%] rounded p-2.5 text-[11px] leading-relaxed ${msg.sender === 'user' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-800'}`}>
                    {msg.text}
                  </div>
                  <span className="text-[9px] text-slate-400 mt-0.5">{msg.time}</span>
                </div>
              ))}
              {supportLoading && (
                <div className="flex items-center gap-2 text-[10px] text-slate-600 bg-white p-2 rounded border border-slate-200 w-fit">
                  <RefreshCw className="w-3 h-3 animate-spin text-slate-800" /> جاري الرد الفوري...
                </div>
              )}
            </div>

            <div className="px-2 pt-2 bg-white border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto text-[10px] pb-1">
              {[
                '🚚 مدة الشحن والتوصيل؟',
                '💳 ما هي وسائل الدفع؟',
                '📦 كيف أتتبع شحنتي؟'
              ].map((chip, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendSupportMessage(chip)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-1 rounded shrink-0 border border-slate-200 transition"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                handleSendSupportMessage();
              }}
              className="p-2 border-t border-slate-200 bg-white flex items-center gap-2"
            >
              <input
                type="text"
                value={supportInput}
                onChange={e => setSupportInput(e.target.value)}
                placeholder="اكتب استفسارك للرد الفوري..."
                className="flex-1 bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-slate-800"
              />
              <button
                type="submit"
                disabled={supportLoading}
                className="bg-slate-900 hover:bg-slate-800 text-white p-2 rounded transition disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>

      <footer className="max-w-7xl mx-auto px-6 py-6 mt-12 border-t border-slate-200 text-center text-xs text-slate-500">
        جميع الحقوق محفوظة © متجرنا
      </footer>
    </div>
  );
}
