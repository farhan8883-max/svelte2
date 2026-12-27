<script lang="ts">
  import { onMount, tick } from "svelte";
  import { registerPlugin } from "@capacitor/core";
  import { supabase } from "$lib/supabaseClient";
  import { goto } from "$app/navigation";

  // Native Android plugin untuk Bluetooth Classic (SPP) RONGTA RP326.
  // Plugin Android-nya disertakan terpisah pada paket integrasi.
  interface RongtaBluetoothPlugin {
    print(options: { data: string; deviceName?: string }): Promise<{ message?: string }>;
  }
  const RongtaBluetooth = registerPlugin<RongtaBluetoothPlugin>("RongtaBluetooth");

  interface Product {
    id: number;
    name: string;
    price: number;
    stock: number;
    image: string | null;
    category: "Jajanan" | "Barang" | "Minuman";
    created_at?: string;
  }

  interface User {
    id: string;
    username: string;
    email: string;
    role: "admin" | "santri" | "ustad" | "kasir";
    full_name?: string | null;
    nama_lengkap?: string | null;
    avatar_url?: string | null;
    photo_url?: string | null;
    foto?: string | null;
    [key: string]: unknown;
  }

  interface ReceiptData {
    santri: User;
    items: CartItem[];
    total: number;
    balanceBefore: number;
    balanceAfter: number;
    timestamp: string;
  }

  interface DetectedCode { rawValue?: string }
  interface QRDetector { detect(source: HTMLVideoElement): Promise<DetectedCode[]> }
  interface QRDetectorConstructor { new(options?: { formats?: string[] }): QRDetector }

  interface Entry {
    id?: number;
    name: string;
    amount: number;
    kind: "pemasukan" | "pengeluaran";
    user_id: string;
    date: string;
  }

  interface CartItem {
    product: Product;
    qty: number;
  }

  interface PurchaseHistory {
    id?: number;
    name: string;
    amount: number;
    user_id: string;
    date: string;
    username?: string;
  }

  type Section = "market" | "products" | "history" | "expenses" | "finance";
  type Category = "Semua" | "Jajanan" | "Barang" | "Minuman";

  const APP_TIME_ZONE = "Asia/Jakarta";

  let activeSection: Section = "market";
  let sidebarOpen = false;
  let products: Product[] = [];
  let users: User[] = [];
  let cart: CartItem[] = [];
  let history: PurchaseHistory[] = [];
  let financeEntries: Entry[] = [];

  let currentUser: User | null = null;
  let currentDate = "";
  let message = "";
  let loading = false;
  let productLoading = false;
  let historyLoading = false;
  let financeLoading = false;
  let savingExpense = false;

  const expenseOptions = [
    "Denda",
    "Operasional",
    "Perlengkapan",
    "Transportasi",
    "Listrik / Air",
    "Kebersihan",
    "Perbaikan",
    "Lainnya"
  ];

  let expenseForm = {
    santriId: "",
    category: "Denda",
    customName: "",
    amount: "",
    date: "",
    note: ""
  };

  let categoryFilter: Category = "Semua";
  let productSearch = "";
  let historyDate = "";
  let financeDate = "";

  let showCart = false;
  let showCheckout = false;
  let selectedUser = "";
  let selectedUserBalance = 0;
  let balanceLoading = false;
  let userSearch = "";

  let showProductModal = false;
  let showDeleteModal = false;
  let editingProductId: number | null = null;
  let deletingProduct: Product | null = null;

  let productForm = {
    name: "",
    price: "",
    stock: "",
    image: "",
    category: "Jajanan" as "Jajanan" | "Barang" | "Minuman"
  };

  let balanceCache = new Map<string, number>();
  let balanceRequestId = 0;

  // Scanner QR memakai BarcodeDetector bawaan browser Chromium (tanpa QR baru).
  let showScanner = false;
  let scannerVideo: HTMLVideoElement | undefined;
  let scannerStream: MediaStream | null = null;
  let scannerTimer: number | null = null;
  let scannerBusy = false;
  let scannerMessage = "Arahkan kamera ke QR Code santri.";
  let manualQrInput = "";
  let scanOrigin: "market" | "checkout" = "checkout";
  let scannedSantri: User | null = null;
  let receipt: ReceiptData | null = null;
  let transactionBusy = false;
  let lastCheckoutKey = "";

  function getJakartaDate(): string {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: APP_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date());

    const year = parts.find((p) => p.type === "year")?.value ?? "";
    const month = parts.find((p) => p.type === "month")?.value ?? "";
    const day = parts.find((p) => p.type === "day")?.value ?? "";
    return `${year}-${month}-${day}`;
  }

  function todayDate() {
    return getJakartaDate();
  }

  function updateCurrentDate() {
    currentDate = getJakartaDate();
  }

  function formatRupiah(value: number) {
    return new Intl.NumberFormat("id-ID").format(Number(value) || 0);
  }

  function formatDate(date: string) {
    if (!date) return "-";
    const [year, month, day] = date.split("-").map(Number);
    if (!year || !month || !day) return "-";
    const value = new Date(`${date}T00:00:00+07:00`);
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: APP_TIME_ZONE,
      weekday: "long",
      day: "2-digit",
      month: "long",
      year: "numeric"
    }).format(value);
  }

  function formatDateShort(date: string) {
    if (!date) return "-";
    const value = new Date(`${date}T00:00:00+07:00`);
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: APP_TIME_ZONE,
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    }).format(value);
  }

  function productCategory(product: Product): Exclude<Category, "Semua"> {
    if (product.category === "Jajanan" || product.category === "Barang" || product.category === "Minuman") {
      return product.category;
    }
    return "Barang";
  }

  $: productKeyword = productSearch.toLowerCase().trim();
  $: availableProducts = products.filter((p) => Number(p.stock) > 0);

  $: filteredProducts = availableProducts.filter((product) => {
    const matchesSearch = !productKeyword ||
      product.name.toLowerCase().includes(productKeyword);
    const matchesCategory =
      categoryFilter === "Semua" ||
      productCategory(product) === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  $: filteredHistory = history.filter((item) =>
    !historyDate || item.date === historyDate
  );

  // Rekap total jajan per santri (mengikuti filter tanggal).
  $: groupedHistory = (() => {
    const grouped = new Map<string, {
      user_id: string;
      username: string;
      total: number;
      transactions: number;
    }>();

    for (const item of filteredHistory) {
      const key = String(item.user_id);
      const current = grouped.get(key) || {
        user_id: key,
        username: item.username || "Santri",
        total: 0,
        transactions: 0
      };
      current.total += Number(item.amount) || 0;
      current.transactions += 1;
      grouped.set(key, current);
    }

    return [...grouped.values()].sort((a, b) => b.total - a.total);
  })();

  $: historyGrandTotal = groupedHistory.reduce((sum, item) => sum + item.total, 0);
  $: historyTransactionCount = filteredHistory.length;

  $: cartTotal = cart.reduce(
    (sum, item) => sum + Number(item.product.price) * item.qty,
    0
  );

  $: cartCount = cart.reduce((sum, item) => sum + item.qty, 0);

  $: filteredFinanceEntries = financeDate
    ? financeEntries.filter((entry) => entry.date === financeDate)
    : financeEntries;

  function isSaleEntry(entry: Entry) {
    return (
      entry.kind === "pengeluaran" &&
      entry.name.trim().toLowerCase().startsWith("beli ")
    );
  }

  $: financeSales = filteredFinanceEntries
    .filter(isSaleEntry)
    .reduce((sum, entry) => sum + Number(entry.amount), 0);

  $: financeExpenses = filteredFinanceEntries
    .filter((entry) => entry.kind === "pengeluaran" && !isSaleEntry(entry))
    .reduce((sum, entry) => sum + Number(entry.amount), 0);

  $: financeIncome = filteredFinanceEntries
    .filter((entry) => entry.kind === "pemasukan")
    .reduce((sum, entry) => sum + Number(entry.amount), 0);

  $: financeNet = financeSales + financeIncome - financeExpenses;
  $: financeChartPoints = (() => {
    const grouped = new Map<string, { sales: number; income: number; expense: number }>();
    for (const entry of filteredFinanceEntries) {
      const point = grouped.get(entry.date) || { sales: 0, income: 0, expense: 0 };
      if (isSaleEntry(entry)) point.sales += Number(entry.amount) || 0;
      else if (entry.kind === "pemasukan") point.income += Number(entry.amount) || 0;
      else point.expense += Number(entry.amount) || 0;
      grouped.set(entry.date, point);
    }
    return [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-14).map(([date, value]) => ({
      ...value,
      label: date.slice(5).replace("-", "/")
    }));
  })();
  $: financeChartMax = Math.max(1, ...financeChartPoints.flatMap((p) => [p.sales, p.income, p.expense]));

  $: filteredUsers = users.filter((user) =>
    user.username.toLowerCase().includes(userSearch.toLowerCase().trim())
  );

  $: selectedSantri = users.find(
    (user) => String(user.id) === String(selectedUser)
  ) || null;

  function changeSection(section: Section) {
    // Admin dan kasir memiliki akses penuh ke seluruh fitur Market.
    activeSection = section;
    sidebarOpen = false;
    showCart = false;

    if (section === "history") void loadHistory();
    if (section === "expenses") {
      if (!expenseForm.date) expenseForm.date = todayDate();
      void loadFinanceEntries();
    }
    if (section === "finance") {
      if (!expenseForm.date) expenseForm.date = todayDate();
      void loadFinanceEntries();
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function toggleSidebar() {
    sidebarOpen = !sidebarOpen;
  }

  function closeSidebar() {
    sidebarOpen = false;
  }

  function openCart() {
    showCart = true;
  }

  function closeCart() {
    showCart = false;
  }

  function addToCart(product: Product) {
    if (Number(product.stock) <= 0) {
      alert("Stock habis");
      return;
    }

    const existing = cart.find((item) => item.product.id === product.id);

    if (existing) {
      if (existing.qty >= Number(product.stock)) {
        alert("Stock tidak cukup");
        return;
      }

      cart = cart.map((item) =>
        item.product.id === product.id
          ? { ...item, qty: item.qty + 1 }
          : item
      );
      return;
    }

    cart = [...cart, { product, qty: 1 }];
  }

  function increaseCart(productId: number) {
    const item = cart.find((i) => i.product.id === productId);
    const latest = products.find((p) => p.id === productId);
    if (!item || !latest) return;

    if (item.qty >= Number(latest.stock)) {
      alert("Stock tidak cukup");
      return;
    }

    cart = cart.map((i) =>
      i.product.id === productId ? { ...i, qty: i.qty + 1 } : i
    );
  }

  function decreaseCart(productId: number) {
    const item = cart.find((i) => i.product.id === productId);
    if (!item) return;

    if (item.qty <= 1) {
      removeFromCart(productId);
      return;
    }

    cart = cart.map((i) =>
      i.product.id === productId ? { ...i, qty: i.qty - 1 } : i
    );
  }

  function removeFromCart(productId: number) {
    cart = cart.filter((i) => i.product.id !== productId);
  }

  async function loadProducts() {
    const { data, error } = await supabase
      .from("products")
      .select("id,name,price,stock,image,category,created_at")
      .order("id", { ascending: false });

    if (error) {
      message = error.message;
      return;
    }

    products = (data || []).map((item: any) => ({ ...item, category: item.category || "Barang" })) as Product[];
  }

  async function loadUsers() {
    // Coba kolom foto profil umum; bila belum ada di skema lama, gunakan kolom dasar.
    let result = await supabase
      .from("users")
      .select("id,username,email,role,full_name,avatar_url")
      .eq("role", "santri")
      .order("username");

    if (result.error) {
      result = await supabase
        .from("users")
        .select("id,username,email,role,full_name")
        .eq("role", "santri")
        .order("username");
    }

    if (result.error) {
      console.error(result.error.message);
      return;
    }

    users = (result.data || []) as User[];
  }

  async function loadUserBalance(
    userId: string,
    forceRefresh = false
  ): Promise<number | null> {
    if (!userId) return 0;

    if (!forceRefresh && balanceCache.has(userId)) {
      return balanceCache.get(userId) ?? 0;
    }

    const requestId = ++balanceRequestId;
    balanceLoading = true;

    try {
      const { data: entries, error } = await supabase
        .from("entries")
        .select("amount,kind")
        .eq("user_id", userId);

      if (error) {
        console.error(error.message);
        return null;
      }

      const balance = (entries || []).reduce((total, entry) => {
        const amount = Number(entry.amount) || 0;
        return entry.kind === "pemasukan"
          ? total + amount
          : total - amount;
      }, 0);

      balanceCache = new Map(balanceCache).set(userId, balance);

      if (requestId === balanceRequestId && selectedUser === userId) {
        selectedUserBalance = balance;
      }

      return balance;
    } finally {
      if (requestId === balanceRequestId) balanceLoading = false;
    }
  }

  async function handleSelectUser(userId: string) {
    selectedUser = userId;

    if (!userId) {
      selectedUserBalance = 0;
      balanceLoading = false;
      balanceRequestId += 1;
      return;
    }

    const cached = balanceCache.get(userId);
    if (cached !== undefined) {
      balanceRequestId += 1;
      balanceLoading = false;
      selectedUserBalance = cached;
      return;
    }

    selectedUserBalance = 0;
    await loadUserBalance(userId);
  }

  function normalizeQrUserId(raw: string): string {
    // QR asli dari halaman Barcode Daarulhikam dibuat dengan:
    // QRCode.toDataURL(`SANTRI:${userId}`), contoh SANTRI:243.
    const value = String(raw ?? "").replace(/[\r\n\t]/g, "").trim();
    if (!value) return "";

    // Kompatibel jika suatu saat payload berupa JSON.
    try {
      const parsed = JSON.parse(value) as Record<string, unknown>;
      const candidate = parsed.user_id ?? parsed.userId ?? parsed.id ?? parsed.santri_id;
      if (candidate !== undefined && candidate !== null) return String(candidate).trim();
    } catch { /* Format QR Daarulhikam adalah teks biasa. */ }

    // Jangan mengubah ID; ambil angka sesudah prefix SANTRI:.
    const match = value.match(/^(?:SANTRI|QR|ID)\s*[:\-_ ]\s*(.+)$/i);
    return (match ? match[1] : value).trim();
  }

  async function stopScanner() {
    if (scannerTimer !== null) {
      window.clearTimeout(scannerTimer);
      scannerTimer = null;
    }
    scannerStream?.getTracks().forEach((track) => track.stop());
    scannerStream = null;
    if (scannerVideo) scannerVideo.srcObject = null;
    scannerBusy = false;
  }

  async function closeScanner() {
    showScanner = false;
    await stopScanner();
  }

  async function openScanner(origin: "market" | "checkout") {
    scanOrigin = origin;
    manualQrInput = "";
    scannerMessage = "Meminta izin kamera...";
    showScanner = true;
    await tick();

    const Detector = (window as unknown as { BarcodeDetector?: QRDetectorConstructor }).BarcodeDetector;
    if (!Detector) {
      scannerMessage = "Pemindai otomatis belum didukung browser ini. Coba Chrome terbaru atau masukkan ID santri dari QR secara manual di bawah.";
      return;
    }

    try {
      scannerStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      if (!showScanner) {
        await stopScanner();
        return;
      }
      if (!scannerVideo) throw new Error("Elemen kamera tidak tersedia.");
      scannerVideo.srcObject = scannerStream;
      await scannerVideo.play();
      const detector = new Detector({ formats: ["qr_code"] });
      scannerMessage = "Arahkan QR santri ke dalam bingkai.";

      const scanFrame = async () => {
        if (!showScanner || !scannerVideo || scannerBusy) return;
        try {
          const codes = await detector.detect(scannerVideo);
          const raw = codes.find((code) => code.rawValue)?.rawValue;
          if (raw) {
            scannerBusy = true;
            await stopScanner();
            await findSantriFromQr(raw);
            return;
          }
        } catch (error) {
          console.warn("Pemindaian QR:", error);
        }
        if (showScanner) scannerTimer = window.setTimeout(scanFrame, 180);
      };
      scannerTimer = window.setTimeout(scanFrame, 180);
    } catch (error) {
      console.error(error);
      scannerMessage = "Kamera tidak dapat dibuka. Izinkan akses kamera dan pastikan situs menggunakan HTTPS.";
      await stopScanner();
    }
  }

  async function findSantriFromQr(raw: string) {
    const userId = normalizeQrUserId(raw);
    const numericId = Number(userId);

    // Barcode Daarulhikam memakai users.id numerik (SANTRI:<id>).
    if (!userId || !Number.isSafeInteger(numericId) || numericId <= 0) {
      scannerMessage = `QR terbaca (${raw}), tetapi format ID tidak valid.`;
      alert(`QR terbaca, tetapi ID santri tidak valid. Isi QR: ${raw}`);
      return;
    }

    try {
      // Cari berdasarkan ID terlebih dahulu. Jangan memfilter role di query,
      // karena perbedaan kapitalisasi/role lama dapat membuat santri valid gagal ditemukan.
      let lookup: { data: any; error: any } = await supabase
        .from("users")
        .select("id,username,role,full_name,email")
        .eq("id", numericId)
        .maybeSingle();

      // Kompatibilitas untuk skema lama yang belum mempunyai email/full_name.
      if (lookup.error) {
        lookup = await supabase
          .from("users")
          .select("id,username,role")
          .eq("id", numericId)
          .maybeSingle();
      }

      if (lookup.error) {
        console.error("Gagal mencari ID QR di tabel users:", lookup.error);
        alert(`Gagal mencari santri di Supabase: ${lookup.error.message}`);
        return;
      }

      if (!lookup.data) {
        console.warn("QR terbaca tetapi users.id tidak ditemukan", { raw, userId, numericId });
        alert(`Barcode terbaca (${raw}), tetapi users.id ${numericId} tidak ditemukan. Pastikan QR dan Market memakai proyek Supabase yang sama.`);
        return;
      }

      const found = lookup.data as Partial<User>;
      if (String(found.role ?? "").trim().toLowerCase() !== "santri") {
        alert(`ID ${numericId} ditemukan, tetapi akun ini bukan role santri.`);
        return;
      }

      const santri = {
        ...found,
        id: String(found.id),
        username: String(found.username ?? ""),
        email: String(found.email ?? ""),
        role: "santri"
      } as User;

      scannedSantri = santri;
      selectedUser = String(santri.id);
      userSearch = santri.username || "";
      const latestBalance = await loadUserBalance(String(santri.id), true);
      if (latestBalance === null) {
        alert("Santri ditemukan, tetapi saldo gagal dimuat. Periksa tabel entries dan izin Supabase.");
        return;
      }

      showScanner = false;
      await stopScanner();
      scannerMessage = "Santri berhasil ditemukan.";

      if (scanOrigin === "market") {
        if (cart.length) showCheckout = true;
        else alert(`QR berhasil dibaca: ${santri.full_name || santri.nama_lengkap || santri.username}. Tambahkan barang ke keranjang untuk memulai pembayaran.`);
      }
    } catch (error) {
      console.error("Kesalahan saat mencari QR santri:", error);
      const detail = error instanceof Error ? error.message : String(error);
      alert(`Gagal mencari data santri: ${detail}`);
    }
  }

  function openCheckout() {
    if (!cart.length) {
      alert("Keranjang masih kosong");
      return;
    }

    if (!scannedSantri) {
      selectedUser = "";
      selectedUserBalance = 0;
      userSearch = "";
    }
    balanceRequestId += 1;
    showCheckout = true;
  }

  function closeCheckout() {
    if (loading) return;
    showCheckout = false;
    selectedUser = "";
    selectedUserBalance = 0;
    userSearch = "";
    scannedSantri = null;
    balanceRequestId += 1;
  }

  // Bunyi sukses dibuat langsung dari Web Audio API, tanpa file MP3 eksternal.
  // Dipanggil hanya setelah transaksi berhasil disimpan ke Supabase.
  function playPaymentSuccessSound() {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const audio = new AudioContextClass();
      const notes = [
        { frequency: 659.25, start: 0, duration: 0.13 },
        { frequency: 783.99, start: 0.14, duration: 0.13 },
        { frequency: 987.77, start: 0.28, duration: 0.24 }
      ];
      for (const note of notes) {
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = note.frequency;
        gain.gain.setValueAtTime(0.0001, audio.currentTime + note.start);
        gain.gain.exponentialRampToValueAtTime(0.16, audio.currentTime + note.start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + note.start + note.duration);
        oscillator.connect(gain);
        gain.connect(audio.destination);
        oscillator.start(audio.currentTime + note.start);
        oscillator.stop(audio.currentTime + note.start + note.duration + 0.02);
      }
      window.setTimeout(() => { void audio.close().catch(() => undefined); }, 900);
    } catch (error) {
      // Audio diblokir browser? Pembayaran tetap sukses dan struk tetap tampil.
      console.warn("Efek suara tidak dapat diputar:", error);
    }
  }

  async function checkout() {
    if (loading || transactionBusy) return;
    if (!selectedUser) return alert("Scan QR atau pilih santri terlebih dahulu.");
    if (!cart.length) return alert("Keranjang kosong.");

    const santri = users.find((user) => String(user.id) === String(selectedUser)) || scannedSantri;
    if (!santri) return alert("Data santri tidak ditemukan.");

    const checkoutKey = `${santri.id}:${cart.map((item) => `${item.product.id}x${item.qty}`).sort().join(",")}:${cartTotal}`;
    if (lastCheckoutKey === checkoutKey) return alert("Transaksi ini sudah diproses. Gunakan Transaksi Baru untuk pembayaran berikutnya.");

    loading = true;
    transactionBusy = true;
    const itemsSnapshot = cart.map((item) => ({ product: { ...item.product }, qty: item.qty }));
    const total = itemsSnapshot.reduce((sum, item) => sum + Number(item.product.price) * item.qty, 0);
    const updatedStocks: Array<{ id: number; oldStock: number; newStock: number }> = [];

    try {
      // Selalu baca saldo langsung dari database sebelum pembayaran.
      const saldo = await loadUserBalance(String(santri.id), true);
      if (saldo === null) throw new Error("Gagal mengambil saldo santri.");
      // Pembayaran boleh membuat saldo negatif. Selisihnya tercatat sebagai utang santri.

      const productIds = itemsSnapshot.map((item) => item.product.id);
      const { data: latestProducts, error: stockReadError } = await supabase
        .from("products")
        .select("id,name,price,stock,image,category")
        .in("id", productIds);
      if (stockReadError) throw stockReadError;

      const latestById = new Map((latestProducts || []).map((product) => [Number(product.id), product as Product]));
      for (const item of itemsSnapshot) {
        const latest = latestById.get(item.product.id);
        if (!latest) throw new Error(`Produk ${item.product.name} tidak ditemukan.`);
        if (!Number.isFinite(Number(latest.stock)) || Number(latest.stock) < item.qty) {
          throw new Error(`Stok ${latest.name} tidak mencukupi. Silakan perbarui keranjang.`);
        }
        if (Number(latest.price) !== Number(item.product.price)) {
          throw new Error(`Harga ${latest.name} berubah. Muat ulang produk sebelum membayar.`);
        }
      }

      // Kurangi stok secara bersyarat (compare-and-set) agar stok yang berubah tidak tertimpa.
      for (const item of itemsSnapshot) {
        const latest = latestById.get(item.product.id)!;
        const oldStock = Number(latest.stock);
        const newStock = oldStock - item.qty;
        const { data: updated, error } = await supabase
          .from("products")
          .update({ stock: newStock })
          .eq("id", item.product.id)
          .eq("stock", oldStock)
          .select("id,stock")
          .maybeSingle();
        if (error) throw error;
        if (!updated) throw new Error(`Stok ${latest.name} baru saja berubah. Silakan ulangi pembayaran.`);
        updatedStocks.push({ id: item.product.id, oldStock, newStock });
      }

      const purchaseDate = todayDate();
      const entryRows = itemsSnapshot.map((item) => ({
        name: `Beli ${item.product.name} x${item.qty}`,
        amount: Number(item.product.price) * item.qty,
        kind: "pengeluaran" as const,
        user_id: santri.id,
        date: purchaseDate
      }));
      const { error: entryError } = await supabase.from("entries").insert(entryRows);
      if (entryError) throw entryError;

      const balanceAfter = saldo - total;
      balanceCache = new Map(balanceCache).set(String(santri.id), balanceAfter);
      lastCheckoutKey = checkoutKey;
      receipt = {
        santri,
        items: itemsSnapshot,
        total,
        balanceBefore: saldo,
        balanceAfter,
        timestamp: new Date().toISOString()
      };

      cart = [];
      selectedUser = "";
      selectedUserBalance = 0;
      scannedSantri = null;
      showCheckout = false;
      showCart = false;
      showReceipt = true;
      playPaymentSuccessSound();
      await Promise.all([loadProducts(), loadHistory(), loadFinanceEntries()]);
    } catch (error) {
      console.error("Checkout gagal:", error);
      // Kompensasi jika salah satu langkah gagal. Untuk transaksi multi-perangkat,
      // RPC database tetap disarankan agar stok dan entries benar-benar atomik.
      for (const item of [...updatedStocks].reverse()) {
        await supabase.from("products").update({ stock: item.oldStock })
          .eq("id", item.id).eq("stock", item.newStock);
      }
      balanceCache.delete(String(santri.id));
      await loadProducts();
      alert(error instanceof Error ? error.message : "Terjadi kesalahan saat checkout.");
    } finally {
      loading = false;
      transactionBusy = false;
    }
  }

  let showReceipt = false;

  function startNewTransaction() {
    receipt = null;
    showReceipt = false;
    lastCheckoutKey = "";
    cart = [];
    selectedUser = "";
    selectedUserBalance = 0;
    scannedSantri = null;
    activeSection = "market";
  }

  let printingReceipt = false;

  function receiptText(value: unknown): string {
    // Printer ESC/POS memakai code page; ubah karakter non-ASCII agar tidak
    // menghasilkan simbol acak pada printer thermal.
    return String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "?");
  }

  function receiptLine(left: string, right = "", width = 48): string {
    const a = receiptText(left).slice(0, width);
    const b = receiptText(right).slice(0, width);
    return a.slice(0, Math.max(0, width - b.length)).padEnd(Math.max(0, width - b.length), " ") + b;
  }

  function makeEscPosReceipt(): string {
    if (!receipt) return "";
    const ESC = 0x1b;
    const GS = 0x1d;
    const bytes: number[] = [ESC, 0x40, ESC, 0x61, 0x01]; // initialize + center
    const add = (value: string) => bytes.push(...new TextEncoder().encode(receiptText(value)), 0x0a);
    const command = (...values: number[]) => bytes.push(...values);

    command(ESC, 0x45, 1); add("DAARULHIKAM"); command(ESC, 0x45, 0);
    add("MARKET SANTRI"); add("STRUK PEMBAYARAN");
    add("----------------------------------------------");
    command(ESC, 0x61, 0);
    add(`Santri : ${receiptText(receipt.santri.full_name || receipt.santri.nama_lengkap || receipt.santri.username)}`);
    add(`ID     : ${receiptText(receipt.santri.id)}`);
    add(`Waktu  : ${new Date(receipt.timestamp).toLocaleString("id-ID", { timeZone: APP_TIME_ZONE })}`);
    add("----------------------------------------------");
    for (const item of receipt.items) {
      const label = `${receiptText(item.product.name)} x${item.qty}`;
      add(label.slice(0, 48));
      add(receiptLine("", `Rp ${formatRupiah(item.product.price * item.qty)}`));
    }
    add("----------------------------------------------");
    command(ESC, 0x45, 1); add(receiptLine("TOTAL", `Rp ${formatRupiah(receipt.total)}`)); command(ESC, 0x45, 0);
    add(receiptLine("Saldo sebelum", `Rp ${formatRupiah(receipt.balanceBefore)}`));
    add(receiptLine("Saldo sesudah", `Rp ${formatRupiah(receipt.balanceAfter)}`));
    add("----------------------------------------------");
    command(ESC, 0x61, 1, ESC, 0x45, 1); add("PEMBAYARAN BERHASIL");
    command(ESC, 0x45, 0); add("Terima kasih"); add("");
    command(0x0a, 0x0a, 0x0a, GS, 0x56, 0x00); // feed + cut
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.slice(i, i + 0x8000));
    return btoa(binary);
  }

  async function printReceipt() {
    if (!receipt || printingReceipt) return;
    printingReceipt = true;
    try {
      const data = makeEscPosReceipt();
      const result = await RongtaBluetooth.print({ data, deviceName: "RP326" });
      alert(result?.message || "Struk berhasil dikirim ke printer RONGTA.");
    } catch (error) {
      console.error("Cetak Bluetooth RONGTA gagal:", error);
      const detail = error instanceof Error ? error.message : String(error);
      alert(`Tidak dapat mencetak melalui Bluetooth. Pastikan Market Santri dibuka dari APK Android Capacitor, printer sudah dipasangkan di pengaturan Bluetooth HP, dan plugin native RongtaBluetooth sudah dipasang.\n\nDetail: ${detail}`);
    } finally {
      printingReceipt = false;
    }
  }

  async function loadHistory() {
    historyLoading = true;

    try {
      const { data, error } = await supabase
        .from("entries")
        .select("id,name,amount,user_id,date")
        .eq("kind", "pengeluaran")
        .ilike("name", "Beli %")
        .order("date", { ascending: false })
        .order("id", { ascending: false });

      if (error) {
        history = [];
        return;
      }

      const userMap = new Map(
        users.map((user) => [String(user.id), user.username])
      );

      history = (data || []).map((item) => ({
        id: item.id,
        name: item.name,
        amount: Number(item.amount),
        user_id: item.user_id,
        date: item.date,
        username: userMap.get(String(item.user_id)) || "Santri"
      }));
    } finally {
      historyLoading = false;
    }
  }

  async function loadFinanceEntries() {
    financeLoading = true;

    try {
      const { data, error } = await supabase
        .from("entries")
        .select("id,name,amount,kind,user_id,date")
        .order("date", { ascending: false })
        .order("id", { ascending: false });

      if (error) {
        financeEntries = [];
        console.error(error.message);
        return;
      }

      financeEntries = (data || []).map((item) => ({
        id: item.id,
        name: item.name,
        amount: Number(item.amount) || 0,
        kind: item.kind,
        user_id: item.user_id,
        date: item.date
      })) as Entry[];
    } finally {
      financeLoading = false;
    }
  }

  function resetExpenseForm() {
    expenseForm = {
      santriId: "",
      category: "Denda",
      customName: "",
      amount: "",
      date: todayDate(),
      note: ""
    };
  }

  async function saveExpense() {
    if (savingExpense) return;

    const santri = users.find((user) => String(user.id) === String(expenseForm.santriId));
    const amount = Number(expenseForm.amount);
    const category = expenseForm.category === "Lainnya"
      ? expenseForm.customName.trim()
      : expenseForm.category;
    const date = expenseForm.date || todayDate();

    if (!santri) {
      alert("Pilih santri yang akan dicatat pengeluarannya.");
      return;
    }
    if (!category) {
      alert("Isi nama pengeluaran terlebih dahulu.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      alert("Nominal pengeluaran harus lebih dari 0.");
      return;
    }

    if (!currentUser?.id) {
      alert("Akun kasir/admin tidak ditemukan. Silakan login ulang.");
      return;
    }

    const detail = expenseForm.note.trim();
    const entryName = detail ? `${category} - ${detail}` : category;
    const cashierEntryName = `Penerimaan ${category} dari ${santri.username}`;

    savingExpense = true;
    try {
      // Satu pencatatan menghasilkan dua sisi transaksi:
      // 1) saldo santri berkurang (pengeluaran), 2) saldo kasir bertambah (pemasukan).
      // Kedua baris dikirim dalam satu operasi insert agar tidak tercatat sebelah saja.
      const { error } = await supabase.from("entries").insert([
        {
          name: entryName,
          amount,
          kind: "pengeluaran",
          user_id: santri.id,
          date
        },
        {
          name: cashierEntryName + (detail ? ` - ${detail}` : ""),
          amount,
          kind: "pemasukan",
          user_id: currentUser.id,
          date
        }
      ]);

      if (error) {
        console.error("Gagal menyimpan transaksi santri dan kasir:", error);
        alert(`Gagal menyimpan transaksi: ${error.message}`);
        return;
      }

      // Segarkan saldo kedua akun agar perubahan langsung terlihat.
      balanceCache.delete(String(santri.id));
      balanceCache.delete(String(currentUser.id));
      const santriId = String(santri.id);
      const cashierId = String(currentUser.id);
      resetExpenseForm();
      await Promise.all([
        loadFinanceEntries(),
        loadUserBalance(santriId, true),
        loadUserBalance(cashierId, true)
      ]);
      alert(`Berhasil! Rp ${formatRupiah(amount)} menjadi pengeluaran ${santri.username} dan pemasukan kasir.`);
    } catch (error) {
      console.error(error);
      alert("Terjadi kesalahan saat menyimpan pengeluaran santri.");
    } finally {
      savingExpense = false;
    }
  }

  function csvCell(value: string | number) {
    return `"${String(value).replace(/"/g, '""')}"`;
  }

  // Export rekap per santri dalam format Excel yang dapat dibuka langsung.
  function exportHistoryExcel() {
    const rows = [
      ["REKAP JAJAN SANTRI"],
      [`Tanggal: ${historyDate ? formatDate(historyDate) : "Semua tanggal"}`],
      [],
      ["No", "Nama Santri", "Jumlah Transaksi", "Total Jajan (Rp)"],
      ...groupedHistory.map((item, index) => [
        index + 1, item.username, item.transactions, item.total
      ]),
      [],
      ["", "TOTAL KESELURUHAN", historyTransactionCount, historyGrandTotal]
    ];

    const table = rows.map((row) =>
      `<tr>${row.map((value) => `<td>${String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</td>`).join("")}</tr>`
    ).join("");

    const html = `<html><head><meta charset="UTF-8"></head><body><table border="1">${table}</table></body></html>`;
    const blob = new Blob(["\\ufeff", html], {
      type: "application/vnd.ms-excel;charset=utf-8;"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `rekap-jajan-santri-${historyDate || "semua-tanggal"}.xls`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  // Membuka tampilan cetak browser; pilih "Save as PDF" pada dialog printer.
  function exportHistoryPDF() {
    const rows = groupedHistory.map((item, index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${escapeHtml(item.username)}</td>
        <td style="text-align:center">${item.transactions}</td>
        <td style="text-align:right">Rp ${formatRupiah(item.total)}</td>
      </tr>
    `).join("");

    const printWindow = window.open("", "_blank", "width=900,height=700");
    if (!printWindow) {
      alert("Popup diblokir browser. Izinkan popup untuk mengunduh PDF.");
      return;
    }

    printWindow.onload = () => printWindow.print();
    printWindow.document.write(`
      <!doctype html>
      <html lang="id">
      <head>
        <meta charset="UTF-8">
        <title>Rekap Jajan Santri</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 28px; color: #172b3a; }
          h1 { margin: 0 0 6px; font-size: 22px; }
          p { margin: 0 0 22px; color: #526575; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid #cbd5df; padding: 10px; font-size: 12px; }
          th { background: #eaf2f8; text-align: left; }
          tfoot td { font-weight: bold; background: #f2f7fb; }
        
  .history-actions {
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 10px;
  }
  .history-summary-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
    margin: 0 0 18px;
  }
  .history-summary-card {
    padding: 19px 21px;
    border: 1px solid #d8e7f1;
    border-radius: 17px;
    background: rgba(255,255,255,.92);
    box-shadow: 0 8px 22px rgba(43, 105, 145, .06);
  }
  .history-summary-card span {
    display: block;
    color: #7891a4;
    font-size: 12px;
    font-weight: 650;
  }
  .history-summary-card strong {
    display: block;
    margin-top: 8px;
    color: #0e3f66;
    font-size: clamp(18px, 2vw, 25px);
    overflow-wrap: anywhere;
  }
  .history-group-card { margin-bottom: 18px; }
  .history-group-card tfoot td {
    padding: 14px 12px;
    background: #f1f7fb;
    color: #0e3f66;
  }

  @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <h1>Rekap Jajan Santri</h1>
        <p>Periode: ${historyDate ? escapeHtml(formatDate(historyDate)) : "Semua tanggal"}</p>
        <table>
          <thead><tr><th>No</th><th>Nama Santri</th><th>Jumlah Transaksi</th><th>Total Jajan</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="4">Belum ada transaksi.</td></tr>'}</tbody>
          <tfoot><tr><td colspan="2">Total Keseluruhan</td><td>${historyTransactionCount}</td><td style="text-align:right">Rp ${formatRupiah(historyGrandTotal)}</td></tr></tfoot>
        </table>
      </body>
      </html>
    `);
    printWindow.document.close();
  }

  function escapeHtml(value: string) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  }

  function exportFinanceCSV() {
    const rows = [
      ["Tanggal", "Jenis", "Keterangan", "Jumlah"],
      ...filteredFinanceEntries.map((entry) => [
        entry.date,
        isSaleEntry(entry)
          ? "Pemasukan / Penjualan"
          : entry.kind === "pemasukan"
            ? "Pemasukan"
            : "Pengeluaran",
        entry.name,
        entry.amount
      ]),
      [],
      ["", "", "Total Penjualan", financeSales],
      ["", "", "Pemasukan Lain", financeIncome],
      ["", "", "Total Pengeluaran", financeExpenses],
      ["", "", financeNet >= 0 ? "Untung Bersih" : "Rugi Bersih", financeNet]
    ];

    const csv = rows
      .map((row) => row.map((value) => csvCell(value ?? "")).join(","))
      .join("\n");

    const blob = new Blob(["\ufeff" + csv], {
      type: "text/csv;charset=utf-8;"
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `rekap-keuangan-${financeDate || "semua-tanggal"}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function openAddProduct() {
    editingProductId = null;
    productForm = { name: "", price: "", stock: "", image: "", category: "Jajanan" };
    showProductModal = true;
  }

  function openEditProduct(product: Product) {
    editingProductId = product.id;
    productForm = {
      name: product.name,
      price: String(product.price),
      stock: String(product.stock),
      image: product.image || "",
      category: product.category || "Barang"
    };
    showProductModal = true;
  }

  function closeProductModal() {
    if (productLoading) return;
    showProductModal = false;
    editingProductId = null;
  }

  async function saveProduct() {
    const name = productForm.name.trim();
    const price = Number(productForm.price);
    const stock = Number(productForm.stock);
    const image = productForm.image.trim();

    if (!name) return alert("Nama produk wajib diisi");
    if (!Number.isInteger(price) || price < 0) {
      return alert("Harga harus berupa angka bulat 0 atau lebih");
    }
    if (!Number.isInteger(stock) || stock < 0) {
      return alert("Stock harus berupa angka bulat 0 atau lebih");
    }

    productLoading = true;

    try {
      const payload = {
        name,
        price,
        stock,
        image: image || null,
        category: productForm.category
      };

      if (editingProductId === null) {
        const { error } = await supabase.from("products").insert([payload]);
        if (error) return alert(error.message);
      } else {
        const { error } = await supabase
          .from("products")
          .update(payload)
          .eq("id", editingProductId);

        if (error) return alert(error.message);
      }

      showProductModal = false;
      editingProductId = null;
      await loadProducts();
    } finally {
      productLoading = false;
    }
  }

  function askDeleteProduct(product: Product) {
    deletingProduct = product;
    showDeleteModal = true;
  }

  async function deleteProduct() {
    if (!deletingProduct) return;

    productLoading = true;

    try {
      const { error } = await supabase
        .from("products")
        .delete()
        .eq("id", deletingProduct.id);

      if (error) return alert(error.message);

      cart = cart.filter((item) => item.product.id !== deletingProduct?.id);
      showDeleteModal = false;
      deletingProduct = null;
      await loadProducts();
    } finally {
      productLoading = false;
    }
  }

  function logout() {
    localStorage.removeItem("user");
    goto("/login");
  }

  onMount(async () => {
    updateCurrentDate();
    const timer = window.setInterval(updateCurrentDate, 30000);

    const storedUser = localStorage.getItem("user");

    if (!storedUser) {
      goto("/login");
      return;
    }

    try {
      currentUser = JSON.parse(storedUser);
    } catch {
      localStorage.removeItem("user");
      goto("/login");
      return;
    }

    // Halaman market dapat digunakan admin dan kasir.
    // Role lain tidak boleh masuk ke halaman ini.
    if (!currentUser || !["admin", "kasir"].includes(currentUser.role)) {
      alert("Akses ditolak. Halaman Market hanya untuk admin dan kasir.");
      goto(currentUser?.role === "santri" ? "/santri" : currentUser?.role === "ustad" ? "/ustad" : "/login");
      return;
    }

    // Admin dan kasir memuat seluruh data Market dan fitur administrasi Market.
    await Promise.all([
      loadUsers(),
      loadProducts(),
      loadHistory(),
      loadFinanceEntries()
    ]);

    return () => {
      window.clearInterval(timer);
      void stopScanner();
    };
  });
</script>

<svelte:head>
  <title>Market Santri</title>
  <meta name="description" content="Market Santri - Belanja kebutuhan harian santri" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
  <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,400,0,0" rel="stylesheet" />
</svelte:head>

<div class="app-shell">
  <!-- Burger SELALU di kiri -->
  <button
    class="burger-button"
    class:active={sidebarOpen}
    type="button"
    aria-label={sidebarOpen ? "Tutup menu" : "Buka menu"}
    aria-expanded={sidebarOpen}
    on:click={toggleSidebar}
  >
    <span></span>
    <span></span>
    <span></span>
  </button>

  {#if sidebarOpen}
    <button
      class="sidebar-backdrop"
      type="button"
      aria-label="Tutup menu"
      on:click={closeSidebar}
    ></button>
  {/if}

  <aside class="sidebar" class:open={sidebarOpen}>
    <div class="brand">
      <img src="logo.png" alt="Market Santri" />
      <div>
        <strong>Market Santri</strong>
        <small>Belanja santri</small>
      </div>
    </div>

    <nav class="nav-menu">
      <button class:active={activeSection === "market"} on:click={() => changeSection("market")}>
        <span class="material-symbols-rounded nav-icon">storefront</span>
        <span>Belanja</span>
      </button>

      <button class:active={activeSection === "products"} on:click={() => changeSection("products")}>
          <span class="material-symbols-rounded nav-icon">inventory_2</span>
          <span>Produk</span>
        </button>

        <button class:active={activeSection === "history"} on:click={() => changeSection("history")}>
          <span class="material-symbols-rounded nav-icon">history</span>
          <span>History</span>
        </button>

        <button class:active={activeSection === "expenses"} on:click={() => changeSection("expenses")}>
          <span class="material-symbols-rounded nav-icon">receipt_long</span>
          <span>Pengeluaran Santri</span>
        </button>

        <button class:active={activeSection === "finance"} on:click={() => changeSection("finance")}>
          <span class="material-symbols-rounded nav-icon">account_balance_wallet</span>
          <span>Keuangan</span>
        </button>

      <button class="cart-nav" on:click={openCart}>
        <span class="material-symbols-rounded nav-icon">shopping_bag</span>
        <span>Keranjang</span>
        {#if cartCount > 0}<b>{cartCount}</b>{/if}
      </button>
    </nav>

    <div class="sidebar-bottom">
      <div class="user-box">
        <span class="user-avatar">A</span>
        <div>
          <strong>{currentUser?.username || "Pengguna"}</strong>
          <small>{currentUser?.role === "kasir" ? "Kasir Market" : "Administrator"}</small>
        </div>
      </div>

      <button class="logout-button" on:click={logout}>↪ Keluar</button>
    </div>
  </aside>

  <main class="main-content">
    <header class="topbar">
      <div class="topbar-title">
        <span class="mobile-brand">Market Santri</span>
        <span class="date-label"><span class="material-symbols-rounded">calendar_month</span> {formatDate(currentDate)}</span>
      </div>
      <div class="online-pill"><span></span> Online</div>
    </header>

    {#if message}
      <div class="alert-message">{message}</div>
    {/if}

    {#if activeSection === "market"}
      <section class="page">
        <div class="hero">
          <div class="hero-overlay">
            <p class="hero-kicker">MARKET SANTRI</p>
            <h1>Belanja kebutuhan harian santri</h1>
            <p>Praktis, mudah, dan harga terjangkau.</p>
          </div>
        </div>

        <div class="section-heading">
          <div>
            <span class="eyebrow">KATALOG</span>
            <h2>Pilih kebutuhanmu</h2>
          </div>

          <div class="market-actions">
            <button class="scan-action-button" type="button" on:click={() => openScanner("market")}>▦ Scan QR Santri</button>
            <button class="cart-top-button" on:click={openCart}>
              <span class="material-symbols-rounded">shopping_cart</span> Keranjang
              {#if cartCount > 0}<span>{cartCount}</span>{/if}
            </button>
          </div>
        </div>

        <div class="toolbar">
          <div class="category-tabs">
            {#each ["Semua", "Jajanan", "Barang", "Minuman"] as category}
              <button
                class:active={categoryFilter === category}
                on:click={() => categoryFilter = category as Category}
              >
                {category}
              </button>
            {/each}
          </div>

          <label class="search-box">
            <span>⌕</span>
            <input bind:value={productSearch} placeholder="Cari produk..." />
          </label>
        </div>

        {#if filteredProducts.length === 0}
          <div class="empty-state">
            <div><span class="material-symbols-rounded">inventory_2</span></div>
            <h3>Produk tidak ditemukan</h3>
            <p>Coba ubah kategori atau kata pencarian.</p>
          </div>
        {:else}
          <div class="product-grid">
            {#each filteredProducts as product}
              <article class="product-card">
                <div class="product-image-wrap">
                  {#if product.image}
                    <img src={product.image} alt={product.name} class="product-image" />
                  {:else}
                    <div class="image-placeholder"><span class="material-symbols-rounded">inventory_2</span></div>
                  {/if}
                </div>

                <div class="product-info">
                  <span class="product-category">{productCategory(product)}</span>
                  <h3>{product.name}</h3>
                  <div class="product-price">Rp {formatRupiah(product.price)}</div>
                  <div class="stock-text">Stock {product.stock}</div>

                  <div class="quantity-row">
                    <span>Jumlah</span>
                    <span class="qty-preview">1</span>
                  </div>

                  <button class="primary-button full" on:click={() => addToCart(product)}>
                    <span class="material-symbols-rounded">add_shopping_cart</span> Tambah
                  </button>
                </div>
              </article>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    {#if activeSection === "products"}
      <section class="page">
        <div class="page-header">
          <div>
            <span class="eyebrow">MANAJEMEN</span>
            <h1>Produk</h1>
            <p>Kelola nama, harga, stock, dan gambar produk.</p>
          </div>
          <button class="primary-button" on:click={openAddProduct}>＋ Tambah Produk</button>
        </div>

        <div class="admin-table-card">
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Produk</th>
                  <th>Kategori</th>
                  <th>Harga</th>
                  <th>Stock</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {#each products as product}
                  <tr>
                    <td>
                      <div class="table-product">
                        {#if product.image}
                          <img src={product.image} alt={product.name} />
                        {:else}<div class="mini-placeholder"><span class="material-symbols-rounded">inventory_2</span></div>{/if}
                        <strong>{product.name}</strong>
                      </div>
                    </td>
                    <td><span class="category-badge">{productCategory(product)}</span></td>
                    <td>Rp {formatRupiah(product.price)}</td>
                    <td>{product.stock}</td>
                    <td>
                      <div class="action-row">
                        <button class="small-button edit" on:click={() => openEditProduct(product)}>Edit</button>
                        <button class="small-button danger" on:click={() => askDeleteProduct(product)}>Hapus</button>
                      </div>
                    </td>
                  </tr>
                {:else}
                  <tr><td colspan="5" class="table-empty">Belum ada produk.</td></tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    {/if}

    {#if activeSection === "history"}
      <section class="page">
        <div class="page-header">
          <div>
            <span class="eyebrow">TRANSAKSI</span>
            <h1>History Pembelian</h1>
            <p>Daftar pembelian yang dilakukan untuk santri.</p>
          </div>
          <div class="history-actions">
            <div class="date-filter">
              <label>Tanggal</label>
              <input type="date" bind:value={historyDate} />
              {#if historyDate}<button on:click={() => historyDate = ""}>Reset</button>{/if}
            </div>
            <button class="secondary-button" on:click={exportHistoryExcel}>↓ Export Excel</button>
            <button class="primary-button" on:click={exportHistoryPDF}>↓ Export PDF</button>
          </div>
        </div>

        <div class="history-summary-grid">
          <div class="history-summary-card">
            <span>Total Jajan Semua Santri</span>
            <strong>Rp {formatRupiah(historyGrandTotal)}</strong>
          </div>
          <div class="history-summary-card">
            <span>Jumlah Santri yang Jajan</span>
            <strong>{groupedHistory.length} santri</strong>
          </div>
          <div class="history-summary-card">
            <span>Total Transaksi</span>
            <strong>{historyTransactionCount} transaksi</strong>
          </div>
        </div>

        <div class="admin-table-card history-group-card">
          <div class="card-heading">
            <div>
              <h3>Jumlah Jajan per Santri</h3>
              <span>Nama yang sama digabung menjadi satu total</span>
            </div>
          </div>
          {#if historyLoading}
            <div class="loading-state">Memuat rekap jajan...</div>
          {:else}
            <div class="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>No</th>
                    <th>Nama Santri</th>
                    <th>Jumlah Transaksi</th>
                    <th>Total Jajan</th>
                  </tr>
                </thead>
                <tbody>
                  {#each groupedHistory as item, index}
                    <tr>
                      <td>{index + 1}</td>
                      <td><strong>{item.username}</strong></td>
                      <td>{item.transactions} kali</td>
                      <td class="money">Rp {formatRupiah(item.total)}</td>
                    </tr>
                  {:else}
                    <tr><td colspan="4" class="table-empty">Belum ada data jajan.</td></tr>
                  {/each}
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="2"><strong>Total Keseluruhan</strong></td>
                    <td><strong>{historyTransactionCount} transaksi</strong></td>
                    <td class="money"><strong>Rp {formatRupiah(historyGrandTotal)}</strong></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          {/if}
        </div>

        <div class="admin-table-card">
          {#if historyLoading}
            <div class="loading-state">Memuat history...</div>
          {:else}
            <div class="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Santri</th>
                    <th>Transaksi</th>
                    <th>Jumlah</th>
                  </tr>
                </thead>
                <tbody>
                  {#each filteredHistory as item}
                    <tr>
                      <td>{formatDateShort(item.date)}</td>
                      <td><strong>{item.username}</strong></td>
                      <td>{item.name}</td>
                      <td class="money">Rp {formatRupiah(item.amount)}</td>
                    </tr>
                  {:else}
                    <tr><td colspan="4" class="table-empty">Belum ada transaksi.</td></tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      </section>
    {/if}

    {#if activeSection === "expenses"}
      <section class="page">
        <div class="page-header">
          <div>
            <span class="eyebrow">PEMBUKUAN SANTRI</span>
            <h1>Catatan Pengeluaran Santri</h1>
            <p>Catat pengeluaran setiap santri secara terpisah dari rekap keuangan market.</p>
          </div>
          <button class="secondary-button" on:click={() => loadFinanceEntries()}>↻ Perbarui Data</button>
        </div>

        <div class="admin-table-card expense-entry-card">
          <div class="card-heading">
            <div>
              <h3>Tambah Catatan Pengeluaran</h3>
              <span>Saldo santri berkurang dan pemasukan kasir bertambah sesuai nominal.</span>
            </div>
            <span class="expense-heading-icon">＋</span>
          </div>
          <div class="expense-form-body">
            <div class="expense-form-grid">
              <label class="form-label">Pilih santri
                <select class="form-input" bind:value={expenseForm.santriId}>
                  <option value="">-- Pilih nama santri --</option>
                  {#each users as santri}
                    <option value={santri.id}>{santri.username}</option>
                  {/each}
                </select>
              </label>
              <label class="form-label">Jenis pengeluaran
                <select class="form-input" bind:value={expenseForm.category}>
                  {#each expenseOptions as option}
                    <option value={option}>{option}</option>
                  {/each}
                </select>
              </label>
              {#if expenseForm.category === "Lainnya"}
                <label class="form-label">Nama pengeluaran custom
                  <input class="form-input" bind:value={expenseForm.customName} placeholder="Nama pengeluaran" />
                </label>
              {/if}
              <label class="form-label">Nominal (Rp)
                <input class="form-input" type="number" min="1" step="1" bind:value={expenseForm.amount} placeholder="Contoh: 25000" />
              </label>
              <label class="form-label">Tanggal
                <input class="form-input" type="date" bind:value={expenseForm.date} />
              </label>
              <label class="form-label expense-note-field">Keterangan (opsional)
                <input class="form-input" bind:value={expenseForm.note} placeholder="Keterangan pengeluaran" />
              </label>
            </div>
            <div class="expense-form-footer">
              <p>Pastikan nama santri, kategori, tanggal, dan nominal sudah benar sebelum menyimpan.</p>
              <button class="primary-button" disabled={savingExpense} on:click={saveExpense}>
                {savingExpense ? "Menyimpan..." : "＋ Simpan Catatan Pengeluaran"}
              </button>
            </div>
          </div>
        </div>

        <div class="admin-table-card">
          <div class="card-heading">
            <div><h3>Riwayat Pengeluaran Santri</h3><span>Daftar pengeluaran yang tercatat pada akun santri.</span></div>
            <label class="date-filter"><span>Filter tanggal</span><input type="date" bind:value={financeDate} /></label>
          </div>
          <div class="table-scroll">
            <table>
              <thead><tr><th>Tanggal</th><th>Santri</th><th>Keterangan</th><th>Nominal</th></tr></thead>
              <tbody>
                {#each filteredFinanceEntries.filter((entry) => entry.kind === "pengeluaran" && !isSaleEntry(entry)) as entry}
                  <tr>
                    <td>{formatDateShort(entry.date)}</td>
                    <td>{users.find((u) => String(u.id) === String(entry.user_id))?.username || "Santri"}</td>
                    <td>{entry.name}</td>
                    <td class="money">− Rp {formatRupiah(entry.amount)}</td>
                  </tr>
                {:else}
                  <tr><td colspan="4" class="table-empty">Belum ada catatan pengeluaran santri.</td></tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    {/if}

    {#if activeSection === "finance"}
      <section class="page">
        <div class="page-header">
          <div>
            <span class="eyebrow">LAPORAN</span>
            <h1>Rekap Keuangan</h1>
            <p>Ringkasan penjualan, pemasukan, pengeluaran, dan hasil bersih.</p>
          </div>

          <div class="finance-actions">
            <label class="date-filter">
              <span>Tanggal</span>
              <input type="date" bind:value={financeDate} />
            </label>
            {#if financeDate}
              <button class="secondary-button" on:click={() => financeDate = ""}>Semua Tanggal</button>
            {/if}
            <button class="primary-button" on:click={exportFinanceCSV}>↓ Export Rekap</button>
          </div>
        </div>

        <div class="finance-grid">
          <div class="finance-card blue">
            <span>Total Penjualan</span>
            <strong>Rp {formatRupiah(financeSales)}</strong>
            <small>Transaksi checkout</small>
          </div>
          <div class="finance-card cyan">
            <span>Pemasukan Lain</span>
            <strong>Rp {formatRupiah(financeIncome)}</strong>
            <small>Pemasukan tercatat</small>
          </div>
          <div class="finance-card orange">
            <span>Total Pengeluaran</span>
            <strong>Rp {formatRupiah(financeExpenses)}</strong>
            <small>Biaya usaha tercatat</small>
          </div>
          <div class:loss={financeNet < 0} class="finance-card green">
            <span>{financeNet >= 0 ? "Untung Bersih" : "Rugi Bersih"}</span>
            <strong>Rp {formatRupiah(Math.abs(financeNet))}</strong>
            <small>Penjualan + pemasukan − pengeluaran</small>
          </div>
        </div>

        <div class="admin-table-card finance-chart-card">
          <div class="card-heading">
            <div><h3>Grafik Rekap Keuangan</h3><span>Line chart pemasukan, penjualan, dan pengeluaran berdasarkan tanggal.</span></div>
          </div>
          <div class="finance-line-chart">
            <svg viewBox="0 0 900 300" role="img" aria-label="Grafik garis rekap keuangan">
              <defs>
                <linearGradient id="salesFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stop-color="#2c91d4" stop-opacity=".22" />
                  <stop offset="100%" stop-color="#2c91d4" stop-opacity="0" />
                </linearGradient>
              </defs>
              {#each [55, 105, 155, 205, 255] as y}
                <line x1="65" x2="875" y1={y} y2={y} stroke="#e4edf4" stroke-dasharray="4 5" />
              {/each}
              <line x1="65" x2="65" y1="25" y2="255" stroke="#b8cbd8" />
              <line x1="65" x2="875" y1="255" y2="255" stroke="#b8cbd8" />
              {#if financeChartPoints.length > 1}
                <polyline points={financeChartPoints.map((p, i) => `${65 + i * (810 / (financeChartPoints.length - 1))},${255 - (p.sales / financeChartMax) * 205}`).join(" ")} fill="none" stroke="#278bc8" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
                <polyline points={financeChartPoints.map((p, i) => `${65 + i * (810 / (financeChartPoints.length - 1))},${255 - (p.income / financeChartMax) * 205}`).join(" ")} fill="none" stroke="#20a78b" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
                <polyline points={financeChartPoints.map((p, i) => `${65 + i * (810 / (financeChartPoints.length - 1))},${255 - (p.expense / financeChartMax) * 205}`).join(" ")} fill="none" stroke="#e59a45" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
                {#each financeChartPoints as point, i}
                  <circle cx={65 + i * (810 / (financeChartPoints.length - 1))} cy={255 - (point.sales / financeChartMax) * 205} r="4" fill="#278bc8" />
                  <circle cx={65 + i * (810 / (financeChartPoints.length - 1))} cy={255 - (point.income / financeChartMax) * 205} r="4" fill="#20a78b" />
                  <circle cx={65 + i * (810 / (financeChartPoints.length - 1))} cy={255 - (point.expense / financeChartMax) * 205} r="4" fill="#e59a45" />
                  {#if i === 0 || i === financeChartPoints.length - 1 || i % Math.ceil(financeChartPoints.length / 6) === 0}
                    <text x={65 + i * (810 / (financeChartPoints.length - 1))} y="280" text-anchor="middle" font-size="11" fill="#7890a2">{point.label}</text>
                  {/if}
                {/each}
              {:else}
                <text x="470" y="145" text-anchor="middle" font-size="14" fill="#7890a2">Belum cukup data untuk menampilkan garis grafik.</text>
              {/if}
            </svg>
            <div class="chart-legend"><span><i class="legend-sales"></i> Penjualan</span><span><i class="legend-income"></i> Pemasukan lain</span><span><i class="legend-expense"></i> Pengeluaran</span></div>
          </div>
        </div>

        <div class="note-box">
          <strong>Catatan pembukuan</strong>
          <p>
            Checkout <b>Beli ...</b> dihitung sebagai penjualan. Karena tabel produk belum
            menyimpan harga modal/HPP, angka untung/rugi di sini adalah hasil bersih dari
            penjualan dan pengeluaran yang tercatat, bukan laba kotor berdasarkan HPP.
          </p>
        </div>

        <div class="admin-table-card">
          <div class="card-heading">
            <div>
              <h3>Detail Transaksi</h3>
              <span>{filteredFinanceEntries.length} transaksi</span>
            </div>
            <button class="icon-button" on:click={() => loadFinanceEntries()} aria-label="Refresh">↻</button>
          </div>

          {#if financeLoading}
            <div class="loading-state">Memuat rekap keuangan...</div>
          {:else}
            <div class="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Jenis</th>
                    <th>Keterangan</th>
                    <th>Jumlah</th>
                  </tr>
                </thead>
                <tbody>
                  {#each filteredFinanceEntries as entry}
                    <tr>
                      <td>{formatDateShort(entry.date)}</td>
                      <td>
                        <span class:income={isSaleEntry(entry) || entry.kind === "pemasukan"} class="type-badge">
                          {isSaleEntry(entry) || entry.kind === "pemasukan" ? "Pemasukan" : "Pengeluaran"}
                        </span>
                      </td>
                      <td>{entry.name}</td>
                      <td class:positive={isSaleEntry(entry) || entry.kind === "pemasukan"} class="money">
                        {isSaleEntry(entry) || entry.kind === "pemasukan" ? "+" : "-"} Rp {formatRupiah(entry.amount)}
                      </td>
                    </tr>
                  {:else}
                    <tr><td colspan="4" class="table-empty">Belum ada transaksi keuangan.</td></tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      </section>
    {/if}
  </main>

  <button
    class="floating-cart"
    class:has-items={cartCount > 0}
    type="button"
    aria-label="Buka keranjang"
    on:click={openCart}
  >
    <span class="material-symbols-rounded floating-cart-icon">shopping_cart</span>
    {#if cartCount > 0}
      <span class="floating-cart-count">{cartCount}</span>
    {/if}
  </button>

  {#if showCart}
    <div class="modal-layer" role="presentation" on:click={(event) => event.target === event.currentTarget && closeCart()}>
      <div class="cart-drawer" role="dialog" aria-modal="true">
        <div class="drawer-header">
          <div>
            <span class="eyebrow">BELANJA</span>
            <h2>Keranjang</h2>
          </div>
          <button class="close-button" on:click={closeCart}>×</button>
        </div>

        {#if cart.length === 0}
          <div class="drawer-empty">
            <div><span class="material-symbols-rounded">shopping_cart</span></div>
            <h3>Keranjang kosong</h3>
            <p>Tambahkan produk dari halaman belanja.</p>
          </div>
        {:else}
          <div class="cart-list">
            {#each cart as item}
              <div class="cart-item">
                {#if item.product.image}
                  <img src={item.product.image} alt={item.product.name} />
                {:else}<div class="cart-image-placeholder"><span class="material-symbols-rounded">inventory_2</span></div>{/if}
                <div class="cart-item-info">
                  <strong>{item.product.name}</strong>
                  <span>Rp {formatRupiah(item.product.price)}</span>
                  <div class="cart-controls">
                    <button on:click={() => decreaseCart(item.product.id)}>−</button>
                    <b>{item.qty}</b>
                    <button on:click={() => increaseCart(item.product.id)}>+</button>
                  </div>
                </div>
                <div class="cart-item-total">Rp {formatRupiah(item.product.price * item.qty)}</div>
                <button class="remove-button" on:click={() => removeFromCart(item.product.id)}>×</button>
              </div>
            {/each}
          </div>

          <div class="cart-summary">
            <span>Total</span>
            <strong>Rp {formatRupiah(cartTotal)}</strong>
          </div>

          <button class="primary-button full checkout-button" on:click={openCheckout}>Lanjut Checkout</button>
        {/if}
      </div>
    </div>
  {/if}

  {#if showCheckout}
    <div class="modal-layer checkout-layer" role="presentation">
      <div class="checkout-modal" role="dialog" aria-modal="true">
        <div class="drawer-header">
          <div>
            <span class="eyebrow">PEMBAYARAN</span>
            <h2>Checkout</h2>
          </div>
          <button class="close-button" on:click={closeCheckout}>×</button>
        </div>

        <div class="checkout-total">
          <span>Total belanja</span>
          <strong>Rp {formatRupiah(cartTotal)}</strong>
        </div>

        <button class="scan-action-button scan-checkout" type="button" on:click={() => openScanner("checkout")}>▦ Scan QR Santri</button>

        <label class="form-label">
          Cari santri
          <input
            class="form-input"
            bind:value={userSearch}
            placeholder="Ketik nama santri..."
            autocomplete="off"
          />
        </label>

        <div class="santri-search-list">
          {#if filteredUsers.length === 0}
            <div class="santri-search-empty">Santri tidak ditemukan.</div>
          {:else}
            {#each filteredUsers.slice(0, 8) as user}
              <button
                type="button"
                class="santri-option"
                class:selected={String(selectedUser) === String(user.id)}
                on:click={() => handleSelectUser(user.id)}
              >
                <span class="santri-avatar">{user.username.charAt(0).toUpperCase()}</span>
                <span class="santri-option-text">
                  <strong>{user.username}</strong>
                  <small>{user.email}</small>
                </span>
                {#if String(selectedUser) === String(user.id)}
                  <span class="santri-check">✓</span>
                {/if}
              </button>
            {/each}
          {/if}
        </div>

        {#if selectedSantri || scannedSantri}
          {@const detailSantri = selectedSantri || scannedSantri}
          <div class="selected-santri profile-card">
            <div class="profile-avatar">
              {#if detailSantri?.avatar_url || detailSantri?.photo_url || detailSantri?.foto}
                <img src={String(detailSantri.avatar_url || detailSantri.photo_url || detailSantri.foto)} alt="Foto santri" />
              {:else}{(detailSantri?.full_name || detailSantri?.nama_lengkap || detailSantri?.username || "S").charAt(0).toUpperCase()}{/if}
            </div>
            <div class="profile-data"><span>DATA SANTRI</span><strong>{detailSantri?.full_name || detailSantri?.nama_lengkap || detailSantri?.username}</strong><small>@{detailSantri?.username} · ID {detailSantri?.id}</small></div>
            <span class="scan-verified">✓ Terverifikasi</span>
          </div>
        {/if}

        {#if selectedUser}
          <div class="balance-box">
            <span>Saldo santri</span>
            {#if balanceLoading}
              <strong>Memuat...</strong>
            {:else}
              <strong class:negative={selectedUserBalance < 0}>
                Rp {formatRupiah(selectedUserBalance)}
              </strong>
            {/if}
          </div>
        {/if}

        {#if selectedUser}
          <div class="payment-preview">
            <div><span>Saldo sebelum</span><strong>Rp {formatRupiah(selectedUserBalance)}</strong></div>
            <div><span>Total pembayaran</span><strong class="payment-total">Rp {formatRupiah(cartTotal)}</strong></div>
            <div><span>Sisa saldo</span><strong class:negative={selectedUserBalance < cartTotal}>Rp {formatRupiah(selectedUserBalance - cartTotal)}</strong></div>
            <small class:balance-insufficient={selectedUserBalance - cartTotal < 0}>{selectedUserBalance - cartTotal >= 0 ? "Saldo mencukupi untuk pembayaran." : `Pembayaran tetap dapat diproses. Sisa saldo akan menjadi utang sebesar Rp ${formatRupiah(Math.abs(selectedUserBalance - cartTotal))}.`}</small>
          </div>
        {/if}

        <button class="primary-button full checkout-confirm-button" disabled={loading || !selectedUser || balanceLoading || cart.length === 0} on:click={checkout}>
          {loading ? "Memproses..." : selectedUser && selectedUserBalance - cartTotal < 0 ? "Konfirmasi Pembayaran · Catat Utang" : "Konfirmasi Pembayaran"}
        </button>
      </div>
    </div>
  {/if}

  {#if showScanner}
    <div class="modal-layer scanner-layer" role="presentation">
      <div class="scanner-modal" role="dialog" aria-modal="true" aria-label="Scan QR Santri">
        <div class="drawer-header"><div><span class="eyebrow">PEMBAYARAN SANTRI</span><h2>Scan QR Santri</h2></div><button class="close-button" on:click={closeScanner}>×</button></div>
        <div class="camera-frame"><video bind:this={scannerVideo} autoplay muted playsinline></video><div class="scan-corners"></div><div class="scan-line"></div></div>
        <p class="scanner-message">{scannerMessage}</p>
        <div class="scanner-manual">
          <label class="form-label">Alternatif: masukkan isi QR / ID santri
            <input class="form-input" bind:value={manualQrInput} placeholder="Contoh: SANTRI:123" />
          </label>
          <button class="primary-button full" disabled={!manualQrInput.trim()} on:click={() => findSantriFromQr(manualQrInput)}>Cari Santri</button>
        </div>
        <button class="secondary-button full" on:click={closeScanner}>Tutup Scanner</button>
      </div>
    </div>
  {/if}

  {#if showReceipt && receipt}
    <div class="modal-layer receipt-layer" role="presentation">
      <div class="receipt-modal" role="dialog" aria-modal="true" aria-label="Struk pembayaran berhasil">
        <div class="receipt-success">✓</div><span class="eyebrow">TRANSAKSI SELESAI</span><h2>Pembayaran Berhasil</h2>
        <div class="receipt-brand"><img src="logo.png" alt="Logo Daarulhikam"><strong>Daarulhikam</strong><span>Market Santri</span></div>
        <div class="receipt-detail"><span>Nama santri</span><strong>{receipt.santri.full_name || receipt.santri.nama_lengkap || receipt.santri.username}</strong><span>Tanggal & waktu</span><strong>{new Date(receipt.timestamp).toLocaleString("id-ID", { timeZone: APP_TIME_ZONE })}</strong></div>
        <div class="receipt-items">{#each receipt.items as item}<div><span>{item.product.name} × {item.qty}</span><strong>Rp {formatRupiah(item.product.price * item.qty)}</strong></div>{/each}</div>
        <div class="receipt-total"><span>Total pembayaran</span><strong>Rp {formatRupiah(receipt.total)}</strong></div>
        <div class="receipt-balance"><div><span>Saldo sebelum</span><strong>Rp {formatRupiah(receipt.balanceBefore)}</strong></div><div><span>Saldo sesudah</span><strong>Rp {formatRupiah(receipt.balanceAfter)}</strong></div></div>
        <div class="receipt-status">PEMBAYARAN BERHASIL</div>
        <div class="receipt-actions"><button class="secondary-button" on:click={printReceipt} disabled={printingReceipt}>{printingReceipt ? "Mengirim ke Printer..." : "Cetak via Bluetooth"}</button><button class="primary-button" on:click={startNewTransaction}>Transaksi Baru</button></div>
      </div>
    </div>
  {/if}

  {#if showProductModal}
    <div class="modal-layer" role="presentation">
      <div class="form-modal" role="dialog" aria-modal="true">
        <div class="drawer-header">
          <div>
            <span class="eyebrow">PRODUK</span>
            <h2>{editingProductId === null ? "Tambah Produk" : "Edit Produk"}</h2>
          </div>
          <button class="close-button" on:click={closeProductModal}>×</button>
        </div>

        <label class="form-label">Nama produk
          <input class="form-input" bind:value={productForm.name} placeholder="Contoh: Kopi Susu" />
        </label>
        <label class="form-label">Harga
          <input class="form-input" type="number" min="0" bind:value={productForm.price} placeholder="20000" />
        </label>
        <label class="form-label">Stock
          <input class="form-input" type="number" min="0" bind:value={productForm.stock} placeholder="10" />
        </label>
        <label class="form-label">Kategori produk
          <select class="form-input" bind:value={productForm.category}>
            <option value="Jajanan">Jajanan</option>
            <option value="Barang">Barang</option>
            <option value="Minuman">Minuman</option>
          </select>
        </label>
        <label class="form-label">URL gambar
          <input class="form-input" bind:value={productForm.image} placeholder="https://..." />
        </label>

        <button class="primary-button full" disabled={productLoading} on:click={saveProduct}>
          {productLoading ? "Menyimpan..." : "Simpan Produk"}
        </button>
      </div>
    </div>
  {/if}

  {#if showDeleteModal && deletingProduct}
    <div class="modal-layer" role="presentation">
      <div class="confirm-modal" role="dialog" aria-modal="true">
        <div class="confirm-icon">!</div>
        <h2>Hapus produk?</h2>
        <p>Produk <strong>{deletingProduct.name}</strong> akan dihapus dari katalog.</p>
        <div class="confirm-actions">
          <button class="secondary-button" on:click={() => showDeleteModal = false}>Batal</button>
          <button class="danger-button" disabled={productLoading} on:click={deleteProduct}>Hapus</button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  :global(*) { box-sizing: border-box; }
  :global(html) { scroll-behavior: smooth; }
  :global(body) {
    margin: 0;
    min-width: 320px;
    background: #eef5fb;
    color: #294f69;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  :global(button), :global(input), :global(select) { font: inherit; }

  .app-shell {
    min-height: 100vh;
    background: linear-gradient(135deg, #f7fbff 0%, #eaf3fa 100%);
  }

  .sidebar {
    position: fixed;
    z-index: 100;
    left: 0;
    top: 0;
    bottom: 0;
    width: 270px;
    padding: 28px 18px 20px;
    display: flex;
    flex-direction: column;
    background: rgba(255,255,255,.96);
    border-right: 1px solid #d4e5f2;
    box-shadow: 8px 0 30px rgba(60,145,205,.08);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 4px 12px 26px 62px;
  }
  .brand img {
    width: 46px;
    height: 46px;
    object-fit: contain;
    border-radius: 14px;
  }
  .brand strong {
    display: block;
    color: #0e3f66;
    font-size: 20px;
    letter-spacing: -.4px;
  }
  .brand small {
    color: #7f9bb0;
    font-size: 11px;
  }

  .burger-button {
    position: fixed;
    z-index: 140;
    left: 16px;
    top: 18px;
    width: 44px;
    height: 44px;
    border: 1px solid #d3e5f1;
    border-radius: 13px;
    background: #e6f1f9;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    box-shadow: 0 8px 20px rgba(54,155,218,.12);
  }
  .burger-button span {
    width: 20px;
    height: 2.5px;
    border-radius: 5px;
    background: #0e3f66;
    transition: .2s;
  }
  .burger-button.active span:nth-child(1) { transform: translateY(7.5px) rotate(45deg); }
  .burger-button.active span:nth-child(2) { opacity: 0; }
  .burger-button.active span:nth-child(3) { transform: translateY(-7.5px) rotate(-45deg); }

  .nav-menu {
    display: grid;
    gap: 7px;
  }
  .nav-menu button {
    position: relative;
    width: 100%;
    border: 0;
    background: transparent;
    color: #365b72;
    border-radius: 15px;
    padding: 13px 15px;
    display: flex;
    align-items: center;
    gap: 13px;
    text-align: left;
    cursor: pointer;
    font-weight: 650;
    transition: .2s;
  }
  .nav-menu button:hover {
    background: #eaf3fa;
    color: #0e3f66;
  }
  .nav-menu button.active {
    background: #dcebf6;
    color: #0e3f66;
  }
  .material-symbols-rounded {
    font-family: 'Material Symbols Rounded';
    font-weight: normal;
    font-style: normal;
    font-size: 24px;
    line-height: 1;
    letter-spacing: normal;
    text-transform: none;
    display: inline-block;
    white-space: nowrap;
    word-wrap: normal;
    direction: ltr;
    -webkit-font-feature-settings: 'liga';
    -webkit-font-smoothing: antialiased;
    font-feature-settings: 'liga';
    font-variation-settings: 'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 24;
  }
  .nav-icon {
    width: 27px;
    text-align: center;
    font-size: 22px;
    flex: 0 0 27px;
  }
  .cart-nav b {
    margin-left: auto;
    min-width: 23px;
    padding: 3px 7px;
    border-radius: 20px;
    background: #0e3f66;
    color: white;
    text-align: center;
    font-size: 11px;
  }

  .sidebar-bottom {
    margin-top: auto;
    display: grid;
    gap: 10px;
  }
  .user-box {
    padding: 12px;
    display: flex;
    gap: 10px;
    align-items: center;
    background: #f2f7fb;
    border: 1px solid #d8e8f2;
    border-radius: 15px;
  }
  .user-avatar {
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border-radius: 11px;
    background: #0e3f66;
    color: white;
    font-weight: 800;
  }
  .user-box strong, .user-box small { display: block; }
  .user-box strong { font-size: 13px; color: #315d7d; }
  .user-box small { margin-top: 2px; color: #8099aa; font-size: 10px; }
  .logout-button {
    border: 0;
    padding: 11px;
    border-radius: 13px;
    background: #e6f1f9;
    color: #0e3f66;
    font-weight: 700;
    cursor: pointer;
  }

  .main-content {
    margin-left: 270px;
    min-height: 100vh;
  }

  .topbar {
    height: 80px;
    padding: 0 36px 0 32px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: rgba(255,255,255,.84);
    border-bottom: 1px solid #d8e7f1;
    backdrop-filter: blur(12px);
  }
  .topbar-title {
    display: flex;
    align-items: center;
    gap: 20px;
  }
  .mobile-brand { display: none; color: #0e3f66; font-size: 20px; font-weight: 800; }
  .date-label { color: #6d879b; font-size: 13px; }
  .online-pill {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 8px 13px;
    border: 1px solid #d4e4ee;
    border-radius: 999px;
    color: #4f7188;
    background: #f3f8fc;
    font-size: 12px;
    font-weight: 700;
  }
  .online-pill span {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #39b878;
  }

  .page {
    width: min(1480px, calc(100% - 64px));
    margin: 0 auto;
    padding: 32px 0 60px;
  }

  .hero {
    min-height: 270px;
    overflow: hidden;
    border-radius: 25px;
    background:
      linear-gradient(90deg, rgb(0, 37, 58), rgba(0, 5, 8, 0.908)),
      url("/logo.png") center/cover;
    box-shadow: 0 15px 35px rgba(43,139,194,.13);
  }
  .hero-overlay {
    min-height: 270px;
    max-width: 650px;
    padding: 48px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    color: white;
  }
  .hero-kicker {
    margin: 0 0 9px;
    font-size: 12px;
    letter-spacing: 2px;
    font-weight: 800;
    opacity: .9;
  }
  .hero h1 {
    margin: 0;
    font-size: clamp(28px, 4vw, 46px);
    line-height: 1.05;
    letter-spacing: -1.5px;
  }
  .hero p:last-child {
    margin: 14px 0 0;
    font-size: 16px;
    opacity: .94;
  }

  .section-heading, .page-header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 20px;
    margin: 28px 0 18px;
  }
  .eyebrow {
    display: block;
    color: #0e3f66;
    font-size: 10px;
    font-weight: 900;
    letter-spacing: 1.8px;
    margin-bottom: 5px;
  }
  h1, h2, h3, p { margin-top: 0; }
  .section-heading h2, .page-header h1 {
    margin-bottom: 0;
    color: #2b5675;
    letter-spacing: -.8px;
  }
  .page-header p { margin: 5px 0 0; color: #7b94a7; font-size: 13px; }

  .cart-top-button, .primary-button, .secondary-button, .small-button,
  .date-filter button, .icon-button {
    border: 0;
    cursor: pointer;
    font-weight: 750;
    transition: transform .15s, box-shadow .15s, background .15s;
  }
  .cart-top-button:hover, .primary-button:hover, .secondary-button:hover { transform: translateY(-1px); }

  .cart-top-button {
    padding: 11px 16px;
    border-radius: 12px;
    background: #dcebf6;
    color: #0e3f66;
  }
  .cart-top-button span {
    margin-left: 5px;
    padding: 2px 7px;
    border-radius: 999px;
    background: #0e3f66;
    color: white;
    font-size: 11px;
  }

  .toolbar {
    margin-bottom: 20px;
    display: flex;
    justify-content: space-between;
    gap: 15px;
    align-items: center;
  }
  .category-tabs { display: flex; gap: 8px; flex-wrap: wrap; }
  .category-tabs button {
    border: 1px solid #d2e3ee;
    padding: 10px 17px;
    border-radius: 999px;
    background: #e6f1f9;
    color: #526f84;
    cursor: pointer;
    font-weight: 750;
  }
  .category-tabs button.active {
    background: #0e3f66;
    border-color: #0e3f66;
    color: white;
    box-shadow: 0 8px 18px rgba(58,167,235,.2);
  }
  .floating-cart {
    position: fixed; z-index: 125; right: 22px; bottom: 22px;
    width: 58px; height: 58px; border: 0; border-radius: 50%;
    display: grid; place-items: center; background: #0e3f66; color: white;
    cursor: pointer; box-shadow: 0 12px 28px rgba(14,63,102,.28);
    transition: transform .2s ease, box-shadow .2s ease;
  }
  .floating-cart:hover { transform: translateY(-3px); box-shadow: 0 16px 32px rgba(14,63,102,.34); }
  .floating-cart-icon { font-size: 25px; line-height: 1; }
  .floating-cart-count {
    position: absolute; top: -4px; right: -2px; min-width: 22px; height: 22px;
    padding: 0 6px; display: grid; place-items: center; border-radius: 999px;
    background: #2d8ac0; color: white; border: 2px solid white; font-size: 10px; font-weight: 900;
  }

  .santri-search-list {
    display: grid; gap: 7px; max-height: 220px; overflow-y: auto; margin-top: -4px; padding: 2px;
  }
  .santri-option {
    width: 100%; border: 1px solid #d7e7f0; border-radius: 12px; padding: 9px 10px;
    display: flex; align-items: center; gap: 9px; background: white; color: #365b72;
    text-align: left; cursor: pointer; transition: .18s ease;
  }
  .santri-option:hover, .santri-option.selected { border-color: #0e3f66; background: #eef6fb; }
  .santri-avatar {
    width: 34px; height: 34px; flex: 0 0 34px; display: grid; place-items: center;
    border-radius: 10px; background: #0e3f66; color: white; font-size: 13px; font-weight: 900;
  }
  .santri-option-text { min-width: 0; display: grid; gap: 2px; flex: 1; }
  .santri-option-text strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #294f69; font-size: 12px; }
  .santri-option-text small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #8198a8; font-size: 9px; }
  .santri-check { color: #0e3f66; font-weight: 900; }
  .santri-search-empty { padding: 12px; border-radius: 10px; background: #f5f9fc; color: #879ba9; font-size: 11px; text-align: center; }
  .selected-santri {
    margin-top: 10px; padding: 10px 12px; border-radius: 11px; background: #eaf3f8;
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
  }
  .selected-santri span { color: #72899b; font-size: 10px; }
  .selected-santri strong { color: #0e3f66; font-size: 12px; }

  .search-box {
    width: min(280px, 100%);
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 13px;
    border: 1px solid #d5e5ef;
    border-radius: 13px;
    background: white;
  }
  .search-box span { color: #5c87a4; font-size: 20px; }
  .search-box input {
    width: 100%;
    border: 0;
    outline: 0;
    color: #294f69;
    background: transparent;
  }

  .product-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 17px;
  }
  .product-card {
    min-width: 0;
    overflow: hidden;
    border: 1px solid #d8e7f0;
    border-radius: 19px;
    background: rgba(255,255,255,.94);
    box-shadow: 0 9px 26px rgba(59,133,175,.10);
    transition: transform .2s, box-shadow .2s;
  }
  .product-card:hover {
    transform: translateY(-4px);
    box-shadow: 0 15px 32px rgba(59,133,175,.16);
  }
  .product-image-wrap {
    aspect-ratio: 1 / .83;
    margin: 10px;
    overflow: hidden;
    border-radius: 13px;
    background: #e5f0f7;
  }
  .product-image { width: 100%; height: 100%; object-fit: cover; display: block; }
  .image-placeholder, .cart-image-placeholder, .mini-placeholder {
    display: grid;
    place-items: center;
    background: #e3eff7;
    color: #5e88a3;
  }
  .image-placeholder { width: 100%; height: 100%; font-size: 36px; }
  .image-placeholder .material-symbols-rounded { font-size: 38px; }
  .mini-placeholder .material-symbols-rounded, .cart-image-placeholder .material-symbols-rounded { font-size: 25px; }
  .product-info { padding: 3px 14px 15px; }
  .product-category {
    display: inline-block;
    padding: 4px 8px;
    margin-bottom: 6px;
    border-radius: 999px;
    background: #edf4f9;
    color: #155784;
    font-size: 9px;
    font-weight: 850;
  }
  .product-info h3 {
    min-height: 38px;
    margin: 0;
    color: #294f69;
    font-size: 15px;
    line-height: 1.25;
  }
  .product-price {
    margin-top: 7px;
    color: #0e3f66;
    font-size: 15px;
    font-weight: 850;
  }
  .stock-text { margin-top: 4px; color: #8097a8; font-size: 10px; }
  .quantity-row {
    margin: 11px 0;
    display: flex;
    justify-content: space-between;
    align-items: center;
    color: #8196a5;
    font-size: 10px;
  }
  .qty-preview {
    min-width: 43px;
    padding: 5px 9px;
    border: 1px solid #d7e6ef;
    border-radius: 8px;
    background: #f6fafe;
    color: #365b72;
    text-align: center;
  }

  .primary-button {
    padding: 11px 16px;
    border-radius: 12px;
    background: #0e3f66;
    color: white;
    box-shadow: 0 8px 18px rgba(57,166,233,.18);
  }
  .primary-button.full { width: 100%; }
  .secondary-button {
    padding: 10px 14px;
    border-radius: 11px;
    background: #e4eff6;
    color: #155784;
  }
  .danger-button {
    padding: 10px 15px;
    border: 0;
    border-radius: 11px;
    background: #e26d79;
    color: white;
    font-weight: 800;
    cursor: pointer;
  }

  .admin-table-card {
    overflow: hidden;
    border: 1px solid #d7e7f0;
    border-radius: 18px;
    background: white;
    box-shadow: 0 9px 25px rgba(60,130,170,.08);
  }
  .table-scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; min-width: 680px; }
  th, td { padding: 14px 17px; border-bottom: 1px solid #e9f1f6; text-align: left; }
  th {
    background: #f3f8fc;
    color: #72899b;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: .6px;
  }
  td { color: #365b72; font-size: 13px; }
  tbody tr:hover { background: #fafdff; }
  .table-product { display: flex; align-items: center; gap: 10px; }
  .table-product img, .mini-placeholder {
    width: 42px; height: 42px; border-radius: 10px; object-fit: cover;
  }
  .mini-placeholder { font-size: 18px; }
  .category-badge, .type-badge {
    display: inline-block;
    padding: 5px 8px;
    border-radius: 999px;
    background: #e6f1f9;
    color: #155784;
    font-size: 10px;
    font-weight: 800;
  }
  .type-badge.income { background: #e3f7ed; color: #23805d; }
  .action-row { display: flex; gap: 7px; }
  .small-button { padding: 7px 10px; border-radius: 8px; }
  .small-button.edit { background: #e5f0f7; color: #155784; }
  .small-button.danger { background: #fff0f1; color: #d96370; }
  .table-empty, .loading-state { padding: 38px !important; text-align: center; color: #8a9eac; }

  .date-filter {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #72899b;
    font-size: 11px;
    font-weight: 700;
  }
  .date-filter input {
    padding: 9px 11px;
    border: 1px solid #d5e5ef;
    border-radius: 10px;
    outline: 0;
    color: #365b72;
    background: white;
  }
  .scanner-manual { display: grid; gap: 10px; margin: 14px 0; text-align: left; }
  .finance-chart-card { margin: 18px 0; }
  .finance-line-chart { padding: 8px 12px 16px; }
  .finance-line-chart svg { width: 100%; height: auto; min-height: 210px; overflow: visible; }
  .chart-legend { display: flex; flex-wrap: wrap; gap: 18px; justify-content: center; color: #6e8799; font-size: 12px; }
  .chart-legend span { display: inline-flex; align-items: center; gap: 7px; }
  .chart-legend i { width: 9px; height: 9px; display: inline-block; border-radius: 50%; }
  .legend-sales { background: #278bc8; } .legend-income { background: #20a78b; } .legend-expense { background: #e59a45; }
  .finance-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .expense-entry-card { margin-bottom: 17px; }
  .expense-heading-icon {
    width: 34px; height: 34px; flex: 0 0 34px;
    display: grid; place-items: center; border-radius: 10px;
    background: #e7f3fb; color: #176b9e; font-size: 20px; font-weight: 800;
  }
  .expense-form-body { padding: 17px 18px 18px; }
  .expense-form-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px 15px;
  }
  .expense-note-field { grid-column: span 2; }
  .expense-form-footer {
    display: flex; align-items: center; justify-content: space-between;
    gap: 14px; margin-top: 8px; padding-top: 13px;
    border-top: 1px solid #edf3f7;
  }
  .expense-form-footer p {
    margin: 0; color: #8a9eac; font-size: 11px; line-height: 1.5;
  }

  .finance-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 15px;
    margin-bottom: 17px;
  }
  .finance-card {
    min-height: 130px;
    padding: 20px;
    border-radius: 18px;
    border: 1px solid #d7e7f0;
    background: white;
    box-shadow: 0 8px 24px rgba(53,135,180,.08);
  }
  .finance-card span, .finance-card small { display: block; }
  .finance-card span { color: #7190a4; font-size: 12px; font-weight: 700; }
  .finance-card strong { display: block; margin: 9px 0 6px; color: #176b9e; font-size: 24px; }
  .finance-card small { color: #99adbb; font-size: 10px; }
  .finance-card.cyan strong { color: #32a9d3; }
  .finance-card.orange strong { color: #e99a52; }
  .finance-card.green strong { color: #23805d; }
  .finance-card.green.loss strong { color: #e16d7c; }

  .note-box {
    margin-bottom: 17px;
    padding: 15px 18px;
    border: 1px solid #cfeafb;
    border-radius: 15px;
    background: #e6f1f9;
    color: #54748a;
    font-size: 12px;
  }
  .note-box strong { color: #278ecb; }
  .note-box p { margin: 5px 0 0; line-height: 1.55; }

  .card-heading {
    padding: 16px 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid #e9f1f6;
  }
  .card-heading h3 { margin: 0; color: #345b75; font-size: 15px; }
  .card-heading span { color: #8a9eac; font-size: 10px; }
  .icon-button {
    width: 35px; height: 35px; border-radius: 9px;
    background: #e9f7ff; color: #176b9e; font-size: 18px;
  }
  .money { font-weight: 800; color: #e28a50; }
  .money.positive { color: #27a96d; }

  .empty-state {
    padding: 70px 20px;
    text-align: center;
    border: 1px dashed #cfe8f6;
    border-radius: 18px;
    background: rgba(255,255,255,.65);
  }
  .empty-state div { font-size: 40px; }
  .empty-state h3 { margin: 12px 0 5px; color: #365b72; }
  .empty-state p { color: #8aa3b3; font-size: 13px; }

  .modal-layer {
    position: fixed;
    z-index: 200;
    inset: 0;
    padding: 20px;
    display: flex;
    justify-content: flex-end;
    align-items: stretch;
    background: rgba(29,82,112,.25);
    backdrop-filter: blur(4px);
  }
  /* Checkout dapat digulir di HP maupun desktop; tombol konfirmasi tetap terlihat. */
  .checkout-layer {
    justify-content: center;
    align-items: center;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
  }
  .checkout-modal {
    max-height: min(90vh, 900px);
    max-height: min(90dvh, 900px);
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: thin;
    padding-bottom: 18px;
  }
  .checkout-confirm-button {
    position: sticky;
    bottom: 0;
    z-index: 4;
    margin-top: 12px;
    padding-top: 15px;
    padding-bottom: 15px;
    box-shadow: 0 -9px 18px rgba(255,255,255,.94);
  }

  .cart-drawer {
    width: min(520px, 100%);
    height: 100%;
    padding: 25px;
    overflow-y: auto;
    border-radius: 22px;
    background: white;
    box-shadow: -15px 0 50px rgba(37,102,140,.16);
  }
  .checkout-modal, .form-modal, .confirm-modal {
    width: min(500px, 100%);
    margin: auto;
    padding: 25px;
    border-radius: 22px;
    background: white;
    box-shadow: 0 25px 60px rgba(37,102,140,.2);
  }
  .confirm-modal { text-align: center; }
  .drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 15px;
    margin-bottom: 20px;
  }
  .drawer-header h2 { margin: 0; color: #294f69; }
  .close-button {
    width: 38px; height: 38px;
    border: 0; border-radius: 10px;
    background: #edf4f9; color: #3999d1;
    cursor: pointer; font-size: 24px;
  }
  .cart-list { display: grid; gap: 10px; }
  .cart-item {
    display: grid;
    grid-template-columns: 55px 1fr auto auto;
    gap: 10px;
    align-items: center;
    padding: 10px;
    border: 1px solid #e3f0f7;
    border-radius: 13px;
  }
  .cart-item > img, .cart-image-placeholder {
    width: 55px; height: 55px; border-radius: 10px; object-fit: cover;
  }
  .cart-item-info strong, .cart-item-info span { display: block; }
  .cart-item-info strong { color: #294f69; font-size: 12px; }
  .cart-item-info span { margin-top: 2px; color: #176b9e; font-size: 11px; font-weight: 700; }
  .cart-controls { margin-top: 7px; display: flex; align-items: center; gap: 7px; }
  .cart-controls button {
    width: 25px; height: 25px; border: 0; border-radius: 7px;
    background: #e8f6ff; color: #258dcb; cursor: pointer; font-weight: 800;
  }
  .cart-controls b { min-width: 18px; text-align: center; font-size: 11px; color: #365b72; }
  .cart-item-total { color: #294f69; font-size: 11px; font-weight: 800; white-space: nowrap; }
  .remove-button {
    border: 0; background: transparent; color: #d77d88; cursor: pointer; font-size: 20px;
  }
  .cart-summary {
    margin-top: 18px;
    padding: 16px 0;
    border-top: 1px solid #e8f2f7;
    display: flex;
    justify-content: space-between;
    color: #708da0;
  }
  .cart-summary strong { color: #176b9e; font-size: 20px; }
  .checkout-button { margin-top: 5px; }
  .drawer-empty { padding: 70px 20px; text-align: center; color: #88a0b0; }
  .drawer-empty div { font-size: 45px; }

  .checkout-total, .balance-box {
    padding: 15px;
    border-radius: 13px;
    background: #e6f1f9;
    margin-bottom: 15px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .checkout-total span, .balance-box span { color: #6f8ca0; font-size: 12px; }
  .checkout-total strong { color: #176b9e; font-size: 22px; }
  .balance-box strong { color: #23805d; }
  .balance-box strong.negative { color: #df6f7c; }
  .form-label {
    display: grid;
    gap: 7px;
    margin: 13px 0;
    color: #365b72;
    font-size: 12px;
    font-weight: 750;
  }
  .form-input {
    width: 100%;
    padding: 11px 12px;
    border: 1px solid #d7ebf7;
    border-radius: 10px;
    outline: 0;
    background: white;
    color: #3c627a;
  }
  .form-input:focus { border-color: #58afe5; box-shadow: 0 0 0 3px rgba(65,169,230,.12); }
  .checkout-note { margin: 14px 0; color: #8aa0af; font-size: 11px; line-height: 1.5; }

  .confirm-icon {
    width: 48px; height: 48px; margin: 0 auto 12px;
    display: grid; place-items: center; border-radius: 50%;
    background: #fff0f1; color: #dc6b78; font-size: 25px; font-weight: 900;
  }
  .confirm-modal h2 { margin-bottom: 7px; color: #294f69; }
  .confirm-modal p { color: #829baa; font-size: 13px; }
  .confirm-actions { display: flex; justify-content: center; gap: 8px; margin-top: 20px; }

  .sidebar-backdrop { display: none; }
  .alert-message {
    margin: 20px auto 0;
    width: min(1480px, calc(100% - 64px));
    padding: 12px 15px;
    border-radius: 12px;
    background: #fff0f1;
    color: #d36774;
    font-size: 12px;
  }

  @media (max-width: 1350px) {
    .product-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }

  @media (max-width: 1050px) {
    .sidebar {
      transform: translateX(-105%);
      transition: transform .25s ease;
      box-shadow: 12px 0 35px rgba(44,119,164,.16);
    }
    .sidebar.open { transform: translateX(0); }
    .sidebar-backdrop {
      display: block;
      position: fixed;
      z-index: 90;
      inset: 0;
      border: 0;
      background: rgba(24,76,105,.22);
    }
    .main-content { margin-left: 0; }
    .mobile-brand { display: inline; }
    .topbar { padding-left: 76px; }
    .product-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .finance-grid { grid-template-columns: repeat(2, 1fr); }
  }

  @media (max-width: 720px) {
    .topbar { height: 68px; padding-right: 15px; }
    .date-label { display: none; }
    .online-pill { padding: 7px 10px; }
    .page { width: calc(100% - 28px); padding-top: 18px; }
    .hero, .hero-overlay { min-height: 220px; }
    .hero-overlay { padding: 28px; }
    .hero h1 { font-size: 31px; }
    .section-heading, .page-header { align-items: flex-start; flex-direction: column; }
    .toolbar { flex-direction: column; align-items: stretch; }
    .search-box { width: 100%; }
    .product-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 11px; }
    .product-info { padding: 2px 10px 11px; }
    .product-info h3 { font-size: 13px; min-height: 33px; }
    .product-price { font-size: 13px; }
    .category-tabs { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 3px; }
    .category-tabs button { white-space: nowrap; padding: 9px 13px; }
    .finance-grid { grid-template-columns: 1fr; }
    .expense-form-grid { grid-template-columns: 1fr; gap: 0; }
    .expense-note-field { grid-column: auto; }
    .expense-form-footer { align-items: stretch; flex-direction: column; }
    .expense-form-footer .primary-button { width: 100%; }
    .scanner-manual { display: grid; gap: 10px; margin: 14px 0; text-align: left; }
  .finance-chart-card { margin: 18px 0; }
  .finance-line-chart { padding: 8px 12px 16px; }
  .finance-line-chart svg { width: 100%; height: auto; min-height: 210px; overflow: visible; }
  .chart-legend { display: flex; flex-wrap: wrap; gap: 18px; justify-content: center; color: #6e8799; font-size: 12px; }
  .chart-legend span { display: inline-flex; align-items: center; gap: 7px; }
  .chart-legend i { width: 9px; height: 9px; display: inline-block; border-radius: 50%; }
  .legend-sales { background: #278bc8; } .legend-income { background: #20a78b; } .legend-expense { background: #e59a45; }
  .finance-actions { width: 100%; }
    .finance-actions > * { flex: 1; }
    .date-filter { justify-content: space-between; }
    .date-filter input { min-width: 0; }
    .floating-cart { right: 15px; bottom: 15px; width: 54px; height: 54px; }
    .cart-drawer { padding: 19px; border-radius: 17px; }
    .cart-item { grid-template-columns: 48px 1fr auto; }
    .cart-item-total { grid-column: 2; }
    .remove-button { grid-column: 3; grid-row: 1; }
    .modal-layer { padding: 10px; }
    .checkout-layer { align-items: flex-start; padding: 10px; }
    .checkout-modal { width: 100%; max-height: calc(100dvh - 20px); margin: auto 0; padding: 17px; border-radius: 17px; }
    .checkout-confirm-button { position: sticky; bottom: 0; }
  }

  @media (max-width: 430px) {
    .product-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .product-image-wrap { margin: 7px; }
    .product-category { font-size: 8px; }
    .product-info h3 { font-size: 12px; }
    .primary-button { padding: 10px 11px; font-size: 12px; }
    .hero-overlay { padding: 22px; }
    .hero h1 { font-size: 27px; }
  }

  .market-actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
  .scan-action-button { border:0; border-radius:13px; padding:12px 17px; background:#0e3f66; color:#fff; font-weight:800; cursor:pointer; box-shadow:0 8px 20px rgba(14,63,102,.16); }
  .scan-action-button:hover { background:#155782; }
  .scan-checkout { width:100%; margin:0 0 14px; }
  .profile-card { display:flex; align-items:center; gap:12px; padding:14px; background:#f0f7fc; border:1px solid #d6e8f4; border-radius:15px; }
  .profile-avatar { width:48px; height:48px; flex:0 0 48px; border-radius:50%; display:grid; place-items:center; background:#dcecf8; color:#0e3f66; font-weight:900; overflow:hidden; }
  .profile-avatar img { width:100%; height:100%; object-fit:cover; }
  .profile-data { min-width:0; display:grid; gap:3px; }
  .profile-data span,.profile-data small { color:#7891a4; font-size:11px; }
  .profile-data strong { color:#123d5c; overflow-wrap:anywhere; }
  .scan-verified { margin-left:auto; color:#16814c; font-size:11px; font-weight:800; white-space:nowrap; }
  .payment-preview { display:grid; gap:11px; margin:14px 0; padding:16px; border:1px solid #d7e7f2; border-radius:15px; background:#f7fbfe; }
  .payment-preview div,.receipt-balance div { display:flex; justify-content:space-between; align-items:center; gap:10px; }
  .payment-preview span,.receipt-balance span { color:#6c879a; font-size:12px; }
  .payment-preview strong { color:#123d5c; font-size:15px; }
  .payment-preview .payment-total { color:#0e3f66; font-size:20px; }
  .payment-preview .negative { color:#c0392b; }
  .payment-preview small { color:#16814c; font-weight:700; }
  .payment-preview small.balance-insufficient { color:#c0392b; }
  .scanner-layer,.receipt-layer { z-index:500; }
  .scanner-modal,.receipt-modal { width:min(100%,520px); max-height:92vh; overflow:auto; padding:23px; border-radius:22px; background:#fff; box-shadow:0 24px 80px rgba(3,28,48,.3); }
  .camera-frame { position:relative; width:100%; aspect-ratio:4/3; margin:14px 0; overflow:hidden; border-radius:18px; background:#071b2b; }
  .camera-frame video { width:100%; height:100%; object-fit:cover; }
  .scan-corners { position:absolute; inset:15%; border:3px solid rgba(255,255,255,.9); border-radius:20px; box-shadow:0 0 0 999px rgba(0,0,0,.18); pointer-events:none; }
  .scan-line { position:absolute; left:17%; right:17%; top:50%; height:2px; background:#37d5ff; box-shadow:0 0 12px #37d5ff; animation:scanMove 2s ease-in-out infinite alternate; }
  @keyframes scanMove { from { transform:translateY(-90px); } to { transform:translateY(90px); } }
  .scanner-message { min-height:38px; text-align:center; color:#56748a; font-size:13px; }
  .receipt-modal { width:min(100%,470px); text-align:center; }
  .receipt-success { width:54px; height:54px; margin:0 auto 12px; display:grid; place-items:center; border-radius:50%; background:#e4f8ed; color:#16814c; font-size:30px; font-weight:900; }
  .receipt-modal h2 { margin:5px 0 16px; color:#123d5c; }
  .receipt-brand { display:grid; justify-items:center; gap:3px; padding:13px; background:#f5f9fc; border-radius:14px; }
  .receipt-brand img { width:48px; height:48px; object-fit:contain; }
  .receipt-brand strong { color:#0e3f66; }
  .receipt-brand span { color:#7a91a2; font-size:12px; }
  .receipt-detail { display:grid; grid-template-columns:1fr; gap:3px; text-align:left; padding:14px 2px; }
  .receipt-detail span { color:#7a91a2; font-size:11px; margin-top:6px; }
  .receipt-detail strong { color:#173d59; font-size:13px; }
  .receipt-items { border-top:1px dashed #cbdce7; border-bottom:1px dashed #cbdce7; padding:10px 0; }
  .receipt-items div { display:flex; justify-content:space-between; gap:12px; padding:6px 0; text-align:left; font-size:12px; }
  .receipt-items strong { white-space:nowrap; }
  .receipt-total { display:flex; justify-content:space-between; align-items:center; padding:14px 0; color:#123d5c; }
  .receipt-total strong { font-size:21px; }
  .receipt-balance { display:grid; gap:9px; padding:13px; background:#f4f8fb; border-radius:12px; }
  .receipt-balance strong { color:#123d5c; font-size:13px; }
  .receipt-status { margin:14px 0; padding:11px; border-radius:10px; background:#e6f8ee; color:#16814c; font-weight:900; letter-spacing:.7px; }
  .receipt-actions { display:flex; gap:9px; }
  .receipt-actions button { flex:1; }
  @media(max-width:600px) { .market-actions { width:100%; } .market-actions button { flex:1; } .scanner-modal,.receipt-modal { padding:17px; } .receipt-actions { flex-direction:column; } .scan-verified { display:none; } }
</style>
