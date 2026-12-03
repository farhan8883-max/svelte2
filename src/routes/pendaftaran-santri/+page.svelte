<script>
  import { onDestroy } from 'svelte';
  import { supabase } from '$lib/supabaseClient';

  // ==========================================
  // KONFIGURASI
  // ==========================================

  const BUCKET = 'bukti-pembayaran';
  const DOCUMENT_BUCKET = 'bukti-pembayaran';

  const BIAYA_PENDAFTARAN = 350000;

  const BANK_NAME = 'Bank BRI';
  const ACCOUNT_NUMBER = '551301029259535';
  const ACCOUNT_OWNER = 'Agus Yusuf';

  const THIS_YEAR = new Date().getFullYear();

  // Kolom yang WAJIB diisi (ubah sesuai kebutuhan)
  const REQUIRED = [
    'nama_santri',
    'tempat_lahir',
    'tanggal_lahir',
    'jenis_kelamin',
    'alamat',
    'hp_santri',
    'nama_ayah',
    'nama_ibu'
  ];

  const pendidikanOptions = [
    'Tidak Sekolah', 'SD/MI', 'SMP/MTs', 'SMA/MA/SMK',
    'D1', 'D2', 'D3', 'D4/S1', 'S2', 'S3'
  ];

  const jenisKelaminOptions = ['Laki-laki', 'Perempuan'];

  const formatRupiah = (value) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(value);

  // Aturan file
  const RULES = {
    kk: {
      label: 'Dokumen KK',
      types: ['image/png', 'image/jpeg', 'application/pdf'],
      formatText: 'PNG, JPG, JPEG, atau PDF',
      max: 5 * 1024 * 1024,
      maxText: '5 MB',
      folder: 'dokumen/kk'
    },
    ktp: {
      label: 'Dokumen KTP',
      types: ['image/png', 'image/jpeg', 'application/pdf'],
      formatText: 'PNG, JPG, JPEG, atau PDF',
      max: 5 * 1024 * 1024,
      maxText: '5 MB',
      folder: 'dokumen/ktp'
    },
    bukti: {
      label: 'Bukti pembayaran',
      types: ['image/png', 'image/jpeg'],
      formatText: 'PNG, JPG, atau JPEG',
      max: 2 * 1024 * 1024,
      maxText: '2 MB',
      folder: 'pendaftaran'
    }
  };

  const docCards = [
    { type: 'kk', icon: '📄', title: 'Kartu Keluarga (KK)', desc: 'Upload foto atau scan KK', button: 'Pilih File KK' },
    { type: 'ktp', icon: '🪪', title: 'KTP Orang Tua/Wali', desc: 'Upload foto atau scan KTP', button: 'Pilih File KTP' }
  ];

  // ==========================================
  // DEFINISI FIELD FORM
  // ==========================================

  function personFields(role, title, withPhone = true) {
    const fields = [
      { key: `nama_${role}`, label: `Nama ${title}`, type: 'text', max: 150 },
      { key: `tahun_${role}`, label: `Tahun lahir ${title}`, type: 'number' },
      {
        key: `pendidikan_${role}`,
        label: `Pendidikan ${title}`,
        type: 'select',
        options: pendidikanOptions,
        placeholder: 'Pilih pendidikan'
      },
      { key: `pekerjaan_${role}`, label: `Pekerjaan ${title}`, type: 'text', max: 100 },
      { key: `penghasilan_${role}`, label: `Penghasilan ${title}`, type: 'text', max: 50 }
    ];

    if (withPhone) {
      fields.push({ key: `hp_${role}`, label: `Nomor HP ${title}`, type: 'tel', max: 20 });
    }

    return fields;
  }

  const sections = [
    {
      icon: '👤',
      title: 'Data Santri',
      desc: 'Informasi pribadi calon santri',
      fields: [
        { key: 'nama_santri', label: 'Nama lengkap santri', type: 'text', max: 150, placeholder: 'Nama sesuai dokumen' },
        { key: 'tempat_lahir', label: 'Tempat lahir', type: 'text', max: 100 },
        { key: 'tanggal_lahir', label: 'Tanggal lahir', type: 'date' },
        {
          key: 'jenis_kelamin',
          label: 'Jenis kelamin',
          type: 'select',
          options: jenisKelaminOptions,
          placeholder: 'Pilih jenis kelamin'
        },
        { key: 'nik', label: 'NIK (16 digit)', type: 'text', max: 16, inputmode: 'numeric' },
        { key: 'nisn', label: 'NISN (10 digit)', type: 'text', max: 10, inputmode: 'numeric' },
        { key: 'alamat', label: 'Alamat lengkap', type: 'textarea', full: true },
        { key: 'rt', label: 'RT', type: 'text', max: 5 },
        { key: 'rw', label: 'RW', type: 'text', max: 5 },
        { key: 'nama_perumahan', label: 'Nama perumahan', type: 'text', max: 150 },
        { key: 'nama_kelurahan', label: 'Kelurahan / desa', type: 'text', max: 100 },
        { key: 'nama_kecamatan', label: 'Kecamatan', type: 'text', max: 100 },
        { key: 'hp_santri', label: 'Nomor HP santri', type: 'tel', max: 20 }
      ]
    },
    {
      icon: '👨',
      title: 'Data Ayah',
      desc: 'Informasi ayah calon santri',
      fields: personFields('ayah', 'ayah')
    },
    {
      icon: '👩',
      title: 'Data Ibu',
      desc: 'Informasi ibu calon santri',
      fields: personFields('ibu', 'ibu')
    },
    {
      icon: '👥',
      title: 'Data Wali',
      desc: 'Isi jika memiliki wali selain orang tua',
      fields: personFields('wali', 'wali', false)
    }
  ];

  const allFields = sections.flatMap((s) => s.fields);
  const fieldKeys = allFields.map((f) => f.key);

  const LABELS = {
    ...Object.fromEntries(allFields.map((f) => [f.key, f.label])),
    kk: 'Dokumen KK',
    ktp: 'Dokumen KTP',
    bukti: 'Bukti pembayaran'
  };

  // Urutan field di halaman (untuk scroll ke error pertama)
  const ORDERED_KEYS = [...fieldKeys, 'kk', 'ktp', 'bukti'];

  function initialForm() {
    return Object.fromEntries(fieldKeys.map((key) => [key, '']));
  }

  // ==========================================
  // STATE
  // ==========================================

  let form = initialForm();
  let errors = {};

  let docs = {
    kk: { file: null, preview: '' },
    ktp: { file: null, preview: '' },
    bukti: { file: null, preview: '' }
  };

  let loading = false;
  let progressText = '';
  let showGuide = true;
  let showSuccess = false;
  let submitError = '';

  let toasts = [];
  let toastId = 0;

  onDestroy(() => {
    for (const key of Object.keys(docs)) {
      if (docs[key].preview) URL.revokeObjectURL(docs[key].preview);
    }
  });

  // ==========================================
  // NOTIFIKASI (TOAST)
  // ==========================================

  const TOAST_ICONS = {
    success: '✓',
    error: '✕',
    warning: '!',
    info: 'i'
  };

  function notify(type, title, message = '', duration = 5500) {
    const id = ++toastId;

    toasts = [...toasts, { id, type, title, message }];

    if (duration) {
      setTimeout(() => dismissToast(id), duration);
    }
  }

  function dismissToast(id) {
    toasts = toasts.filter((t) => t.id !== id);
  }

  // ==========================================
  // PETUNJUK
  // ==========================================

  function openGuide() {
    showGuide = true;
  }

  function closeGuide() {
    showGuide = false;
  }

  function onKeydown(event) {
    if (event.key === 'Escape' && showGuide) closeGuide();
  }

  // ==========================================
  // ERROR PER FIELD
  // ==========================================

  function setError(key, message) {
    errors = { ...errors, [key]: message };
  }

  function clearError(key) {
    if (!errors[key]) return;

    const next = { ...errors };
    delete next[key];
    errors = next;
  }

  function scrollToField(key) {
    const el = document.getElementById(`f-${key}`);
    if (!el) return;

    el.scrollIntoView({ behavior: 'smooth', block: 'center' });

    setTimeout(() => {
      el.querySelector('input:not([type="file"]), select, textarea')
        ?.focus({ preventScroll: true });
    }, 350);
  }

  // ==========================================
  // FILE
  // ==========================================

  function setDoc(type, file) {
    if (docs[type].preview) URL.revokeObjectURL(docs[type].preview);

    const preview =
      file && file.type.startsWith('image/') ? URL.createObjectURL(file) : '';

    docs = { ...docs, [type]: { file, preview } };
  }

  function handleFile(event, type) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    const rule = RULES[type];

    setDoc(type, null);

    if (!file) return;

    if (!rule.types.includes(file.type)) {
      input.value = '';

      const message = `${rule.label} harus berformat ${rule.formatText}.`;
      setError(type, message);
      notify('error', 'Format file tidak sesuai', message);
      return;
    }

    if (file.size > rule.max) {
      input.value = '';

      const size = (file.size / 1024 / 1024).toFixed(1);
      const message = `${rule.label} berukuran ${size} MB. Maksimal ${rule.maxText}.`;
      setError(type, message);
      notify('error', 'Ukuran file terlalu besar', message);
      return;
    }

    clearError(type);
    setDoc(type, file);
  }

  function removeDoc(type) {
    setDoc(type, null);

    const input = document.getElementById(`input-${type}`);
    if (input) input.value = '';
  }

  // ==========================================
  // SALIN REKENING
  // ==========================================

  async function copyAccountNumber() {
    try {
      await navigator.clipboard.writeText(ACCOUNT_NUMBER);
      notify('success', 'Berhasil disalin', 'Nomor rekening sudah disalin.', 3000);
    } catch (error) {
      notify('error', 'Gagal menyalin', 'Salin nomor rekening secara manual.');
    }
  }

  // ==========================================
  // VALIDASI
  // ==========================================

  function validate() {
    const result = {};

    // Kolom wajib
    for (const key of REQUIRED) {
      if (!String(form[key] ?? '').trim()) {
        result[key] = `${LABELS[key]} wajib diisi.`;
      }
    }

    // Format: dilewati jika kosong, atau diisi "xxxx" pada kolom opsional
    const shouldCheck = (key) => {
      const value = String(form[key] ?? '').trim();

      if (!value) return false;
      if (!REQUIRED.includes(key) && /^x+$/i.test(value)) return false;

      return true;
    };

    if (shouldCheck('nik') && !/^\d{16}$/.test(form.nik.trim())) {
      result.nik = 'NIK harus 16 digit angka.';
    }

    if (shouldCheck('nisn') && !/^\d{10}$/.test(form.nisn.trim())) {
      result.nisn = 'NISN harus 10 digit angka.';
    }

    for (const key of ['hp_santri', 'hp_ayah', 'hp_ibu']) {
      if (!result[key] && shouldCheck(key)) {
        const phone = form[key].replace(/[\s-]/g, '');

        if (!/^(\+62|62|0)\d{8,13}$/.test(phone)) {
          result[key] = 'Nomor HP tidak valid. Contoh: 081234567890.';
        }
      }
    }

    for (const key of ['tahun_ayah', 'tahun_ibu', 'tahun_wali']) {
      const value = String(form[key] ?? '').trim();

      if (value) {
        const year = Number(value);

        if (!Number.isInteger(year) || year < 1900 || year > THIS_YEAR) {
          result[key] = `Tahun lahir harus antara 1900 dan ${THIS_YEAR}.`;
        }
      }
    }

    // File
    if (!docs.kk.file) result.kk = 'Dokumen KK wajib diupload.';
    if (!docs.ktp.file) result.ktp = 'Dokumen KTP wajib diupload.';
    if (!docs.bukti.file) {
      result.bukti = `Bukti pembayaran ${formatRupiah(BIAYA_PENDAFTARAN)} wajib diupload.`;
    }

    return result;
  }

  // ==========================================
  // PESAN ERROR YANG RAMAH
  // ==========================================

  function friendlyError(error) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 'Tidak ada koneksi internet. Periksa jaringan Anda lalu coba kirim lagi.';
    }

    const message = error?.message || '';

    if (/failed to fetch|networkerror|network request failed|load failed/i.test(message)) {
      return 'Koneksi ke server bermasalah. Periksa internet Anda lalu coba lagi.';
    }

    if (/row-level security|policy|permission|not authorized|unauthorized/i.test(message)) {
      return 'Server menolak data pendaftaran (izin database). Silakan hubungi admin pesantren.';
    }

    if (/bucket not found/i.test(message)) {
      return 'Penyimpanan file belum siap. Silakan hubungi admin pesantren.';
    }

    if (/exceeded|too large|payload/i.test(message)) {
      return 'Ukuran file terlalu besar untuk dikirim. Perkecil ukuran file lalu coba lagi.';
    }

    if (/duplicate|already exists|unique/i.test(message)) {
      return 'Data pendaftaran ini sepertinya sudah pernah dikirim.';
    }

    return message || 'Terjadi kesalahan saat mengirim pendaftaran. Silakan coba lagi.';
  }

  // ==========================================
  // UPLOAD
  // ==========================================

  async function uploadFile(file, type) {
    const rule = RULES[type];
    const extension = file.name.split('.').pop()?.toLowerCase() || 'bin';
    const filePath = `${rule.folder}/${crypto.randomUUID()}.${extension}`;
    const bucket = type === 'bukti' ? BUCKET : DOCUMENT_BUCKET;

    const { error } = await supabase.storage
      .from(bucket)
      .upload(filePath, file, {
        contentType: file.type,
        upsert: false
      });

    if (error) throw error;

    const { data } = supabase.storage.from(bucket).getPublicUrl(filePath);

    return { bucket, path: filePath, url: data.publicUrl };
  }

  // ==========================================
  // PAYLOAD DATABASE
  // ==========================================

  function cleanPayload(buktiUrl, kkPath, ktpPath) {
    const payload = {};

    for (const key of fieldKeys) {
      const value = String(form[key] ?? '').trim();
      payload[key] = value === '' ? null : value;
    }

    for (const key of ['tahun_ayah', 'tahun_ibu', 'tahun_wali']) {
      payload[key] = payload[key] === null ? null : Number(payload[key]);
    }

    payload.bukti_pembayaran = buktiUrl;
    payload.kk_path = kkPath;
    payload.ktp_path = ktpPath;

    return payload;
  }

  // ==========================================
  // RESET
  // ==========================================

  function resetForm() {
    form = initialForm();
    errors = {};
    submitError = '';

    for (const type of Object.keys(docs)) {
      setDoc(type, null);

      const input = document.getElementById(`input-${type}`);
      if (input) input.value = '';
    }
  }

  function closeSuccess() {
    showSuccess = false;
    resetForm();

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ==========================================
  // SUBMIT
  // ==========================================

  async function submitForm(event) {
    event.preventDefault();

    if (loading) return;

    submitError = '';

    if (!supabase) {
      submitError = 'Supabase client belum tersedia. Hubungi admin pesantren.';
      notify('error', 'Pendaftaran gagal dikirim', submitError);
      return;
    }

    // 1. Validasi
    errors = validate();

    const invalidKeys = ORDERED_KEYS.filter((key) => errors[key]);

    if (invalidKeys.length > 0) {
      const names = invalidKeys.map((key) => LABELS[key]);
      const shown = names.slice(0, 3).join(', ');
      const rest = names.length > 3 ? ` dan ${names.length - 3} lainnya` : '';

      notify(
        'warning',
        'Data belum lengkap',
        `${shown}${rest} belum benar. Periksa kolom yang bertanda merah.`,
        7000
      );

      scrollToField(invalidKeys[0]);
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      submitError = 'Tidak ada koneksi internet. Pendaftaran belum terkirim.';
      notify('error', 'Pendaftaran belum terkirim', submitError);
      return;
    }

    // 2. Kirim
    loading = true;

    const uploaded = [];

    try {
      progressText = 'Mengupload KK...';
      const kk = await uploadFile(docs.kk.file, 'kk');
      uploaded.push(kk);

      progressText = 'Mengupload KTP...';
      const ktp = await uploadFile(docs.ktp.file, 'ktp');
      uploaded.push(ktp);

      progressText = 'Mengupload bukti pembayaran...';
      const bukti = await uploadFile(docs.bukti.file, 'bukti');
      uploaded.push(bukti);

      progressText = 'Menyimpan data...';
      const payload = cleanPayload(bukti.url, kk.path, ktp.path);

      const { error: insertError } = await supabase
        .from('pendaftaran_santri')
        .insert([payload]);

      if (insertError) throw insertError;

      // 3. Berhasil: tampilkan popup, form BELUM direset
      showSuccess = true;
    } catch (error) {
      console.error('Kesalahan pendaftaran:', error);

      // Hapus file yang sudah terlanjur terupload
      for (const item of uploaded) {
        try {
          await supabase.storage.from(item.bucket).remove([item.path]);
        } catch (cleanupError) {
          console.error('Cleanup error:', cleanupError);
        }
      }

      submitError = friendlyError(error);

      notify(
        'error',
        'Pendaftaran gagal dikirim',
        `${submitError} Data Anda masih tersimpan di form, silakan kirim ulang.`,
        8000
      );

      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      loading = false;
      progressText = '';
    }
  }
</script>

<svelte:head>
  <title>Form Pendaftaran Santri | Daarulhikam</title>
  <meta
    name="description"
    content="Formulir Pendaftaran Santri Baru Daarulhikam Boarding School"
  />
</svelte:head>

<svelte:window on:keydown={onKeydown} />

<div class="page">

  <!-- NOTIFIKASI TOAST -->

  <div class="toast-stack" aria-live="polite">
    {#each toasts as toast (toast.id)}
      <div class="toast {toast.type}" role={toast.type === 'error' ? 'alert' : 'status'}>
        <div class="toast-icon">{TOAST_ICONS[toast.type]}</div>

        <div class="toast-body">
          <strong>{toast.title}</strong>
          {#if toast.message}
            <p>{toast.message}</p>
          {/if}
        </div>

        <button
          type="button"
          class="toast-close"
          on:click={() => dismissToast(toast.id)}
          aria-label="Tutup notifikasi"
        >
          ×
        </button>
      </div>
    {/each}
  </div>

  <!-- FLOATING PETUNJUK -->

  <button
    type="button"
    class="floating-guide"
    on:click={openGuide}
    aria-label="Buka petunjuk pendaftaran"
  >
    <span class="question-icon">?</span>
    <span>Petunjuk</span>
  </button>

  <!-- MODAL PETUNJUK -->

  {#if showGuide}
    <div class="modal-overlay">
      <div
        class="guide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
      >
        <div class="modal-header">
          <div class="guide-icon">📖</div>

          <div class="modal-heading">
            <h2 id="guide-title">Petunjuk Pendaftaran</h2>
            <p>Ikuti tiga langkah berikut dengan benar.</p>
          </div>

          <button
            type="button"
            class="close-modal"
            on:click={closeGuide}
            aria-label="Tutup"
          >
            ×
          </button>
        </div>

        <div class="guide-steps">

          <div class="guide-step">
            <div class="step-number">1</div>
            <div class="step-icon">📝</div>

            <div class="step-content">
              <h3>Isi Formulir Lengkap</h3>

              <p>
                Isi data calon santri dan orang tua dengan benar.
                Kolom bertanda <strong>*</strong> wajib diisi.
              </p>

              <div class="step-tip">
                Jika ada data teks opsional yang tidak dimiliki,
                isi dengan <strong>xxxx</strong>.
                Kolom angka, tanggal, dan pilihan opsional boleh dikosongkan.
              </div>
            </div>
          </div>

          <div class="guide-step">
            <div class="step-number">2</div>
            <div class="step-icon">🏦</div>

            <div class="step-content">
              <h3>Bayar Uang Pendaftaran</h3>

              <p>
                Salin nomor rekening dan transfer biaya
                pendaftaran sebesar:
              </p>

              <div class="step-tip">
                <strong>{formatRupiah(BIAYA_PENDAFTARAN)}</strong>
                <br />
                {BANK_NAME} - {ACCOUNT_OWNER}
              </div>
            </div>
          </div>

          <div class="guide-step">
            <div class="step-number">3</div>
            <div class="step-icon">📸</div>

            <div class="step-content">
              <h3>Upload Bukti & Dokumen</h3>

              <p>
                Screenshot bukti transfer setelah pembayaran berhasil.
                Kemudian upload bukti pembayaran, KK, dan KTP orang tua/wali.
              </p>

              <div class="step-tip warning-tip">
                Ketiga file wajib diupload. Tanpa bukti pembayaran,
                pendaftaran tidak bisa dikirim.
              </div>
            </div>
          </div>

        </div>

        <button
          type="button"
          class="understand-button"
          on:click={closeGuide}
        >
          ✓ Mengerti, Mulai Pendaftaran
        </button>
      </div>
    </div>
  {/if}

  <!-- POPUP BERHASIL -->

  {#if showSuccess}
    <div class="modal-overlay success-overlay">
      <div
        class="success-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="success-title"
      >
        <div class="success-check">
          <svg viewBox="0 0 52 52" aria-hidden="true">
            <circle class="check-circle" cx="26" cy="26" r="24" fill="none" />
            <path class="check-mark" fill="none" d="M14 27l8 8 16-17" />
          </svg>
        </div>

        <h2 id="success-title">Pendaftaran Berhasil!</h2>

        <p>
          Alhamdulillah, data pendaftaran santri beserta dokumen
          dan bukti pembayaran sudah berhasil dikirim.
          Mohon tunggu informasi selanjutnya dari pihak pesantren.
        </p>

        <button
          type="button"
          class="understand-button"
          on:click={closeSuccess}
        >
          ✓ Selesai
        </button>
      </div>
    </div>
  {/if}

  <!-- HERO -->

  <header class="hero">
    <div class="hero-content">
      <div class="hero-badge">PENERIMAAN SANTRI BARU</div>

      <h1>
        Form Pendaftaran
        <span>Santri</span>
      </h1>

      <p>
        Bergabunglah bersama kami untuk menjadi
        generasi Qur'ani yang berakhlak mulia.
      </p>
    </div>

    <div class="price-card">
      <div class="price-label">🏷️ Biaya Pendaftaran</div>
      <div class="price-value">{formatRupiah(BIAYA_PENDAFTARAN)}</div>
      <small>Biaya pendaftaran santri baru</small>
    </div>
  </header>

  <!-- FORM UTAMA -->

  <form class="form-card" on:submit={submitForm} novalidate>

    {#if submitError}
      <div class="alert error" role="alert">
        <strong>✕ Pendaftaran belum terkirim.</strong>
        <span>{submitError}</span>
      </div>
    {/if}

    <!-- DATA SANTRI, AYAH, IBU, WALI -->

    {#each sections as section}
      <section>
        <div class="section-heading">
          <div class="section-icon">{section.icon}</div>

          <div>
            <h2>{section.title}</h2>
            <p>{section.desc}</p>
          </div>
        </div>

        <div class="grid">
          {#each section.fields as f (f.key)}
            <div class="field" class:full={f.full} id="f-{f.key}">
              <label for="i-{f.key}">
                {f.label}
                {#if REQUIRED.includes(f.key)}<b>*</b>{/if}
              </label>

              {#if f.type === 'select'}
                <select
                  id="i-{f.key}"
                  bind:value={form[f.key]}
                  class:invalid={errors[f.key]}
                  aria-invalid={!!errors[f.key]}
                  on:change={() => clearError(f.key)}
                >
                  <option value="">{f.placeholder || 'Pilih'}</option>
                  {#each f.options as option}
                    <option value={option}>{option}</option>
                  {/each}
                </select>

              {:else if f.type === 'textarea'}
                <textarea
                  id="i-{f.key}"
                  bind:value={form[f.key]}
                  rows="3"
                  class:invalid={errors[f.key]}
                  aria-invalid={!!errors[f.key]}
                  on:input={() => clearError(f.key)}
                ></textarea>

              {:else if f.type === 'date'}
                <input
                  id="i-{f.key}"
                  type="date"
                  bind:value={form[f.key]}
                  class:invalid={errors[f.key]}
                  aria-invalid={!!errors[f.key]}
                  on:input={() => clearError(f.key)}
                />

              {:else if f.type === 'number'}
                <input
                  id="i-{f.key}"
                  type="number"
                  min="1900"
                  max={THIS_YEAR}
                  bind:value={form[f.key]}
                  class:invalid={errors[f.key]}
                  aria-invalid={!!errors[f.key]}
                  on:input={() => clearError(f.key)}
                />

              {:else if f.type === 'tel'}
                <input
                  id="i-{f.key}"
                  type="tel"
                  maxlength={f.max}
                  placeholder="08xxxxxxxxxx"
                  bind:value={form[f.key]}
                  class:invalid={errors[f.key]}
                  aria-invalid={!!errors[f.key]}
                  on:input={() => clearError(f.key)}
                />

              {:else}
                <input
                  id="i-{f.key}"
                  type="text"
                  maxlength={f.max}
                  inputmode={f.inputmode}
                  placeholder={f.placeholder || ''}
                  bind:value={form[f.key]}
                  class:invalid={errors[f.key]}
                  aria-invalid={!!errors[f.key]}
                  on:input={() => clearError(f.key)}
                />
              {/if}

              {#if errors[f.key]}
                <small class="field-error">⚠ {errors[f.key]}</small>
              {/if}
            </div>
          {/each}
        </div>
      </section>
    {/each}

    <!-- DOKUMEN IDENTITAS -->

    <section>
      <div class="section-heading">
        <div class="section-icon">📁</div>

        <div>
          <h2>Dokumen Identitas</h2>
          <p>Upload KK dan KTP orang tua/wali</p>
        </div>
      </div>

      <div class="info-box">
        <span>ℹ</span>
        Dokumen KK dan KTP wajib diupload.
        Format PNG, JPG, JPEG, atau PDF.
        Ukuran maksimal 5 MB setiap file.
      </div>

      <div class="upload-grid">
        {#each docCards as card (card.type)}
          <div
            class="upload-card"
            class:invalid={errors[card.type]}
            id="f-{card.type}"
          >
            <div class="upload-icon">{card.icon}</div>

            <h3>{card.title} <b>*</b></h3>
            <p>{card.desc}</p>

            <label class="upload-button">
              <input
                id="input-{card.type}"
                type="file"
                accept="image/png,image/jpeg,application/pdf"
                on:change={(event) => handleFile(event, card.type)}
              />

              <span>↑ {card.button}</span>
            </label>

            <small>Maksimal 5 MB</small>

            {#if docs[card.type].file}
              <div class="file-selected">
                <span>✓</span>
                <span class="file-name">{docs[card.type].file.name}</span>

                <button
                  type="button"
                  class="remove-file"
                  on:click={() => removeDoc(card.type)}
                >
                  Hapus
                </button>
              </div>

              {#if docs[card.type].preview}
                <img
                  src={docs[card.type].preview}
                  alt="Preview {card.title}"
                  class="preview-image"
                />
              {:else}
                <div class="pdf-preview">
                  📕 Dokumen PDF: {docs[card.type].file.name}
                </div>
              {/if}
            {:else}
              <div class="empty-file">Belum ada file {card.type.toUpperCase()}</div>
            {/if}

            {#if errors[card.type]}
              <small class="field-error center">⚠ {errors[card.type]}</small>
            {/if}
          </div>
        {/each}
      </div>
    </section>

    <!-- PEMBAYARAN -->

    <section>
      <div class="section-heading">
        <div class="section-icon">💳</div>

        <div>
          <h2>Pembayaran Pendaftaran</h2>
          <p>Informasi biaya dan rekening pembayaran</p>
        </div>
      </div>

      <div class="payment-price">
        <div>
          <span>Biaya Pendaftaran Santri Baru</span>
          <small>Wajib dibayarkan sebelum mengirim formulir</small>
        </div>

        <strong>{formatRupiah(BIAYA_PENDAFTARAN)}</strong>
      </div>

      <div class="payment-warning">
        <div class="warning-icon">!</div>

        <div>
          <strong>Perhatian! Bukti pembayaran wajib diupload.</strong>

          <p>
            Silakan transfer sebesar
            <strong>{formatRupiah(BIAYA_PENDAFTARAN)}</strong>.
            Setelah pembayaran berhasil, screenshot bukti transfer
            dan upload pada formulir ini. Jika bukti pembayaran
            tidak diupload, pendaftaran tidak dapat dikirim
            dan akan dinyatakan gagal.
          </p>
        </div>
      </div>

      <div class="bank-card">
        <div class="bank-header">
          <span>INFORMASI TRANSFER</span>
          <strong>BRI</strong>
        </div>

        <p class="bank-name">{BANK_NAME}</p>

        <p class="bank-label">Nomor rekening</p>

        <div class="rekening-row">
          <strong>{ACCOUNT_NUMBER}</strong>

          <button
            type="button"
            class="copy-button"
            on:click={copyAccountNumber}
          >
            ▢ Salin
          </button>
        </div>

        <p class="bank-label">Atas nama</p>

        <strong>{ACCOUNT_OWNER}</strong>

        <div class="bank-note">
          ℹ Silakan transfer sesuai nominal pendaftaran
          sebesar <strong>{formatRupiah(BIAYA_PENDAFTARAN)}</strong>.
          Pastikan nomor rekening dan nama penerima sudah benar.
        </div>
      </div>

      <div class="field" id="f-bukti">
        <span class="field-title">Upload Screenshot Bukti Pembayaran <b>*</b></span>

        <label class="payment-upload" class:invalid={errors.bukti}>
          <input
            id="input-bukti"
            type="file"
            accept="image/png,image/jpeg"
            on:change={(event) => handleFile(event, 'bukti')}
          />

          <span class="payment-upload-icon">☁</span>

          <strong>Pilih Foto Bukti Transfer</strong>

          <small>PNG, JPG, JPEG - Maksimal 2 MB</small>
        </label>

        {#if errors.bukti}
          <small class="field-error">⚠ {errors.bukti}</small>
        {/if}
      </div>

      {#if docs.bukti.preview}
        <div class="payment-preview">
          <div class="preview-heading">
            <strong>Preview Bukti Pembayaran</strong>

            <button
              type="button"
              class="remove-file"
              on:click={() => removeDoc('bukti')}
            >
              Hapus Foto
            </button>
          </div>

          <img
            src={docs.bukti.preview}
            alt="Preview bukti pembayaran"
            class="preview-image payment-image"
          />

          <p>{docs.bukti.file?.name}</p>
        </div>
      {/if}
    </section>

    <!-- CATATAN AKHIR -->

    <div class="final-note">
      <span>✓</span>

      Pastikan data santri, dokumen KK, KTP,
      dan bukti pembayaran sudah benar sebelum
      mengirim formulir pendaftaran.
    </div>

    <!-- FOOTER FORM -->

    <footer>
      <p class="required-note">
        <b>*</b> Wajib diisi
      </p>

      <button
        type="submit"
        class="submit-button"
        disabled={loading}
      >
        {#if loading}
          <span class="spinner"></span>
          {progressText || 'Mengirim...'}
        {:else}
          <span>➤</span>
          Kirim Pendaftaran
        {/if}
      </button>
    </footer>

  </form>

  <div class="page-footer">
    Daarulhikam Boarding School
    <span>•</span>
    Penerimaan Santri Baru
  </div>

</div>

<style>
  :global(*) {
    box-sizing: border-box;
  }

  :global(body) {
    margin: 0;
    background: #f3f7f4;
    color: #193d2c;
    font-family: Inter, Arial, sans-serif;
  }

  :global(button),
  :global(input),
  :global(select),
  :global(textarea) {
    font: inherit;
  }

  .page {
    min-height: 100vh;
    padding: 32px 18px;
    overflow: hidden;
  }

  /* ========== TOAST ========== */

  .toast-stack {
    position: fixed;
    z-index: 300;
    top: 16px;
    left: 50%;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(420px, calc(100% - 24px));
    transform: translateX(-50%);
    pointer-events: none;
  }

  .toast {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 13px 14px;
    border: 1px solid transparent;
    border-left-width: 5px;
    border-radius: 12px;
    background: white;
    box-shadow: 0 14px 40px rgba(10, 40, 25, 0.22);
    pointer-events: auto;
    animation: toastIn 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.2);
  }

  @keyframes toastIn {
    from {
      opacity: 0;
      transform: translateY(-18px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .toast-icon {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    color: white;
    font-size: 15px;
    font-weight: 900;
  }

  .toast-body {
    flex: 1;
    min-width: 0;
  }

  .toast-body strong {
    display: block;
    font-size: 13px;
  }

  .toast-body p {
    margin: 4px 0 0;
    font-size: 12px;
    line-height: 1.55;
    color: #5d6c63;
  }

  .toast-close {
    flex-shrink: 0;
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: #8a968e;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
  }

  .toast-close:hover {
    background: #f0f3f1;
  }

  .toast.success {
    border-color: #bfe6cd;
    border-left-color: #22a55b;
  }
  .toast.success .toast-icon {
    background: #22a55b;
  }
  .toast.success strong {
    color: #176b3d;
  }

  .toast.error {
    border-color: #f3c9c6;
    border-left-color: #d9433d;
  }
  .toast.error .toast-icon {
    background: #d9433d;
  }
  .toast.error strong {
    color: #b3322b;
  }

  .toast.warning {
    border-color: #f5d9b8;
    border-left-color: #e58b32;
  }
  .toast.warning .toast-icon {
    background: #e58b32;
  }
  .toast.warning strong {
    color: #9a4b16;
  }

  .toast.info {
    border-color: #c8def2;
    border-left-color: #3b82c4;
  }
  .toast.info .toast-icon {
    background: #3b82c4;
  }
  .toast.info strong {
    color: #2c618f;
  }

  /* ========== FLOATING GUIDE ========== */

  .floating-guide {
    position: fixed;
    z-index: 50;
    right: 18px;
    top: 45%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    padding: 9px;
    border: 1px solid #d5e8dc;
    border-radius: 18px;
    background: white;
    color: #176640;
    font-size: 11px;
    font-weight: 800;
    cursor: pointer;
    box-shadow: 0 8px 25px rgba(20, 70, 43, 0.18);
    animation: float 3s ease-in-out infinite;
  }

  .question-icon {
    display: grid;
    place-items: center;
    width: 43px;
    height: 43px;
    border-radius: 50%;
    background: #176c43;
    color: white;
    font-size: 25px;
  }

  @keyframes float {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-8px); }
  }

  /* ========== MODAL ========== */

  .modal-overlay {
    position: fixed;
    z-index: 100;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: rgba(9, 30, 19, 0.68);
    backdrop-filter: blur(6px);
    overflow-y: auto;
  }

  .success-overlay {
    z-index: 150;
  }

  .guide-modal {
    width: min(540px, 100%);
    max-height: calc(100dvh - 32px);
    overflow-y: auto;
    padding: 25px;
    border-radius: 22px;
    background: white;
    box-shadow: 0 25px 80px rgba(0, 0, 0, 0.22);
    animation: modalShow 0.3s ease;
  }

  @keyframes modalShow {
    from {
      opacity: 0;
      transform: translateY(20px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .modal-header {
    display: flex;
    align-items: center;
    gap: 13px;
    margin-bottom: 23px;
  }

  .guide-icon {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    flex-shrink: 0;
    border-radius: 14px;
    background: #eaf6ee;
    font-size: 30px;
  }

  .modal-heading {
    flex: 1;
    min-width: 0;
  }

  .modal-heading h2 {
    margin: 0 0 5px;
    color: #145d39;
    font-size: 20px;
  }

  .modal-heading p {
    margin: 0;
    color: #718078;
    font-size: 12px;
  }

  .close-modal {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: 50%;
    background: #f0f3f1;
    color: #5c6b61;
    font-size: 24px;
    cursor: pointer;
  }

  .guide-steps {
    display: flex;
    flex-direction: column;
    gap: 13px;
  }

  .guide-step {
    display: grid;
    grid-template-columns: 30px 55px minmax(0, 1fr);
    align-items: start;
    gap: 12px;
    padding: 15px 12px;
    border: 1px solid #e3eee5;
    border-radius: 14px;
    background: #f5faf6;
  }

  .step-number {
    display: grid;
    place-items: center;
    width: 29px;
    height: 29px;
    border-radius: 50%;
    background: #176c43;
    color: white;
    font-weight: 800;
  }

  .step-icon {
    display: grid;
    place-items: center;
    min-height: 55px;
    border-radius: 12px;
    background: #e4f3e8;
    font-size: 29px;
  }

  .step-content h3 {
    margin: 2px 0 7px;
    color: #193d2c;
    font-size: 14px;
  }

  .step-content p {
    margin: 0;
    color: #617168;
    font-size: 12px;
    line-height: 1.65;
  }

  .step-tip {
    margin-top: 9px;
    padding: 9px;
    border-radius: 8px;
    background: #e7f3e9;
    color: #35654a;
    font-size: 11px;
    line-height: 1.6;
  }

  .warning-tip {
    background: #fff2e7;
    color: #96521e;
  }

  .understand-button {
    width: 100%;
    min-height: 48px;
    margin-top: 20px;
    border: 0;
    border-radius: 12px;
    background: #176c43;
    color: white;
    font-weight: 800;
    cursor: pointer;
  }

  .understand-button:hover {
    background: #105332;
  }

  /* ========== POPUP BERHASIL ========== */

  .success-modal {
    width: min(400px, 100%);
    padding: 34px 26px 26px;
    border-radius: 22px;
    background: white;
    text-align: center;
    box-shadow: 0 25px 80px rgba(0, 0, 0, 0.25);
    animation: modalShow 0.3s ease;
  }

  .success-check {
    display: grid;
    place-items: center;
    width: 92px;
    height: 92px;
    margin: 0 auto 18px;
    border-radius: 50%;
    background: #e8f7ed;
    animation: pop 0.5s ease;
  }

  .success-check svg {
    width: 70px;
    height: 70px;
  }

  .check-circle {
    stroke: #22a55b;
    stroke-width: 3;
    stroke-dasharray: 151;
    stroke-dashoffset: 151;
    animation: draw 0.6s ease forwards;
  }

  .check-mark {
    stroke: #22a55b;
    stroke-width: 4;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-dasharray: 40;
    stroke-dashoffset: 40;
    animation: draw 0.4s 0.5s ease forwards;
  }

  @keyframes draw {
    to { stroke-dashoffset: 0; }
  }

  @keyframes pop {
    0% { transform: scale(0.5); opacity: 0; }
    70% { transform: scale(1.08); }
    100% { transform: scale(1); opacity: 1; }
  }

  .success-modal h2 {
    margin: 0 0 10px;
    color: #176b3d;
    font-size: 22px;
  }

  .success-modal p {
    margin: 0;
    color: #617168;
    font-size: 13px;
    line-height: 1.7;
  }

  /* ========== HERO ========== */

  .hero {
    position: relative;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 20px;
    width: min(1100px, 100%);
    min-height: 250px;
    margin: 0 auto 24px;
    padding: 38px;
    overflow: hidden;
    border-radius: 22px;
    background: linear-gradient(110deg, #e5f1e7, #d3e9d9 60%, #b8d8c1);
  }

  .hero::after {
    content: 'دار';
    position: absolute;
    right: 25%;
    bottom: -55px;
    color: rgba(23, 108, 67, 0.055);
    font-size: 200px;
    font-weight: 900;
    pointer-events: none;
  }

  .hero-content {
    position: relative;
    z-index: 1;
    max-width: 570px;
  }

  .hero-badge {
    display: inline-block;
    margin-bottom: 15px;
    padding: 8px 15px;
    border-radius: 30px;
    background: #176c43;
    color: white;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 1px;
  }

  .hero h1 {
    margin: 0;
    color: #173d2b;
    font-size: clamp(34px, 5vw, 55px);
    font-weight: 850;
    line-height: 1.08;
  }

  .hero h1 span {
    display: block;
  }

  .hero-content > p {
    max-width: 430px;
    margin: 13px 0 0;
    color: #50695a;
    font-size: 14px;
    line-height: 1.7;
  }

  .price-card {
    position: relative;
    z-index: 1;
    flex-shrink: 0;
    min-width: 240px;
    padding: 23px;
    border-radius: 18px;
    background: #145b39;
    color: white;
    box-shadow: 0 15px 30px rgba(15, 79, 46, 0.17);
  }

  .price-label {
    color: #d5eadb;
    font-size: 12px;
    font-weight: 700;
  }

  .price-value {
    margin: 13px 0 8px;
    font-size: clamp(23px, 3vw, 32px);
    font-weight: 900;
    white-space: nowrap;
  }

  .price-card small {
    color: #c4dfcd;
    font-size: 11px;
  }

  /* ========== FORM ========== */

  .form-card {
    width: min(1100px, 100%);
    margin: auto;
    padding: clamp(20px, 4vw, 38px);
    border: 1px solid #e3ece5;
    border-radius: 20px;
    background: white;
    box-shadow: 0 15px 50px rgba(24, 67, 42, 0.07);
  }

  section {
    padding: 27px 0;
    border-bottom: 1px solid #edf1ed;
  }

  .section-heading {
    display: flex;
    align-items: center;
    gap: 13px;
    margin-bottom: 22px;
  }

  .section-icon {
    display: grid;
    place-items: center;
    width: 43px;
    height: 43px;
    flex-shrink: 0;
    border-radius: 12px;
    background: #eaf5ec;
    font-size: 21px;
  }

  .section-heading h2 {
    margin: 0 0 4px;
    color: #194c32;
    font-size: 18px;
  }

  .section-heading p {
    margin: 0;
    color: #87938b;
    font-size: 12px;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 18px;
  }

  .field {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 8px;
  }

  .field > label,
  .field-title {
    color: #34483b;
    font-size: 13px;
    font-weight: 700;
  }

  .field b,
  .required-note b,
  .upload-card h3 b {
    color: #d23b36;
  }

  input:not([type='file']),
  select,
  textarea {
    width: 100%;
    min-height: 46px;
    padding: 11px 13px;
    border: 1px solid #dce6de;
    border-radius: 9px;
    background: white;
    color: #263b2e;
    outline: none;
    font-size: 13px;
    transition: 0.2s;
  }

  textarea {
    resize: vertical;
  }

  input:focus,
  select:focus,
  textarea:focus {
    border-color: #23804d;
    box-shadow: 0 0 0 3px rgba(35, 128, 77, 0.1);
  }

  .full {
    grid-column: 1 / -1;
  }

  /* ========== ERROR FIELD ========== */

  input.invalid,
  select.invalid,
  textarea.invalid {
    border-color: #d9433d;
    background: #fffafa;
    animation: shake 0.35s;
  }

  input.invalid:focus,
  select.invalid:focus,
  textarea.invalid:focus {
    border-color: #d9433d;
    box-shadow: 0 0 0 3px rgba(217, 67, 61, 0.12);
  }

  .field-error {
    color: #c0352f;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.5;
  }

  .field-error.center {
    margin-top: 10px;
    text-align: center;
  }

  .upload-card.invalid,
  .payment-upload.invalid {
    border-color: #d9433d;
    background: #fffafa;
    animation: shake 0.35s;
  }

  @keyframes shake {
    0%, 100% { transform: translateX(0); }
    25% { transform: translateX(-5px); }
    75% { transform: translateX(5px); }
  }

  /* ========== ALERT ========== */

  .alert {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 14px;
    margin-bottom: 15px;
    border-radius: 10px;
    font-size: 13px;
    line-height: 1.6;
  }

  .error {
    border: 1px solid #f3c9c6;
    background: #fff0ef;
    color: #b3322b;
  }

  /* ========== INFO ========== */

  .info-box {
    display: flex;
    gap: 10px;
    padding: 13px;
    margin-bottom: 19px;
    border-radius: 10px;
    background: #edf6ff;
    color: #3b658a;
    font-size: 12px;
    line-height: 1.6;
  }

  /* ========== UPLOAD ========== */

  .upload-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 18px;
  }

  .upload-card {
    display: flex;
    min-width: 0;
    flex-direction: column;
    align-items: center;
    padding: 23px 15px;
    border: 1px dashed #b8d5c0;
    border-radius: 14px;
    background: #f8fbf8;
    text-align: center;
  }

  .upload-icon {
    display: grid;
    place-items: center;
    width: 53px;
    height: 53px;
    margin-bottom: 12px;
    border-radius: 15px;
    background: #e4f2e7;
    font-size: 27px;
  }

  .upload-card h3 {
    margin: 0;
    color: #234a33;
    font-size: 14px;
  }

  .upload-card > p {
    margin: 7px 0 15px;
    color: #849188;
    font-size: 11px;
  }

  .upload-button {
    display: block;
    width: 100%;
    max-width: 190px;
    cursor: pointer;
  }

  .upload-button input,
  .payment-upload input {
    display: none;
  }

  .upload-button span {
    display: block;
    padding: 11px;
    border-radius: 9px;
    background: #176c43;
    color: white;
    font-size: 12px;
    font-weight: 800;
  }

  .upload-card > small:not(.field-error) {
    margin-top: 10px;
    color: #849188;
    font-size: 10px;
  }

  .empty-file {
    margin-top: 12px;
    color: #a1aaa3;
    font-size: 11px;
  }

  .file-selected {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    margin-top: 15px;
    padding: 8px;
    border-radius: 8px;
    background: #e7f5e9;
    color: #176c43;
    font-size: 11px;
  }

  .file-name {
    min-width: 0;
    flex: 1;
    overflow-wrap: anywhere;
    text-align: left;
  }

  .remove-file {
    padding: 6px 9px;
    border: 0;
    border-radius: 6px;
    background: #fff0ef;
    color: #b3322b;
    font-size: 10px;
    font-weight: 700;
    cursor: pointer;
  }

  .preview-image {
    display: block;
    width: 100%;
    max-width: 100%;
    max-height: 260px;
    margin-top: 13px;
    border-radius: 9px;
    object-fit: contain;
    background: #edf2ed;
  }

  .pdf-preview {
    width: 100%;
    margin-top: 12px;
    padding: 15px;
    border-radius: 8px;
    background: #f0f4f1;
    color: #526b59;
    font-size: 11px;
    overflow-wrap: anywhere;
  }

  /* ========== PEMBAYARAN ========== */

  .payment-price {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 15px;
    padding: 18px;
    margin-bottom: 18px;
    border: 1px solid #d8eadc;
    border-radius: 12px;
    background: #edf7ef;
  }

  .payment-price > div {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .payment-price span {
    color: #325b40;
    font-size: 13px;
    font-weight: 800;
  }

  .payment-price small {
    color: #809287;
    font-size: 11px;
  }

  .payment-price > strong {
    color: #176c43;
    font-size: clamp(17px, 3vw, 23px);
    font-weight: 900;
    white-space: nowrap;
  }

  .payment-warning {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 16px;
    margin-bottom: 18px;
    border: 1px solid #f2c6a1;
    border-radius: 12px;
    background: #fff7ed;
    color: #9a4b16;
  }

  .warning-icon {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: #e58b32;
    color: white;
    font-weight: 900;
  }

  .payment-warning strong {
    font-size: 13px;
  }

  .payment-warning p {
    margin: 7px 0 0;
    font-size: 12px;
    line-height: 1.7;
  }

  .bank-card {
    padding: 24px;
    margin-bottom: 23px;
    border: 1px solid #dce9df;
    border-radius: 15px;
    background: linear-gradient(135deg, #f2f8f3, #e5f2e8);
  }

  .bank-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: #34734a;
    font-size: 11px;
    font-weight: 900;
    letter-spacing: 1px;
  }

  .bank-header strong {
    padding: 8px 16px;
    border-radius: 7px;
    background: #176c43;
    color: white;
    font-size: 16px;
  }

  .bank-name {
    margin: 20px 0;
    color: #315740;
    font-weight: 800;
  }

  .bank-label {
    margin: 14px 0 6px;
    color: #809187;
    font-size: 11px;
  }

  .rekening-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .rekening-row > strong {
    color: #1e4730;
    font-size: clamp(16px, 3vw, 23px);
    letter-spacing: 1px;
    overflow-wrap: anywhere;
  }

  .copy-button {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    min-height: 37px;
    padding: 0 14px;
    border: 1px solid #176c43;
    border-radius: 8px;
    background: white;
    color: #176c43;
    font-size: 12px;
    font-weight: 800;
    cursor: pointer;
  }

  .copy-button:hover {
    background: #176c43;
    color: white;
  }

  .bank-note {
    display: flex;
    gap: 10px;
    margin-top: 20px;
    padding-top: 15px;
    border-top: 1px solid #d5e5d9;
    color: #667b6b;
    font-size: 12px;
    line-height: 1.7;
  }

  .payment-upload {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-height: 170px;
    padding: 20px;
    border: 2px dashed #b9d5c0;
    border-radius: 13px;
    background: #f8fbf8;
    cursor: pointer;
    text-align: center;
    transition: 0.2s;
  }

  .payment-upload:hover {
    border-color: #176c43;
    background: #eff7f0;
  }

  .payment-upload.invalid:hover {
    border-color: #d9433d;
  }

  .payment-upload-icon {
    color: #176c43;
    font-size: 36px;
  }

  .payment-upload strong {
    color: #28543a;
    font-size: 13px;
  }

  .payment-upload small {
    color: #829087;
    font-size: 11px;
  }

  .payment-preview {
    margin-top: 17px;
    padding: 15px;
    border: 1px solid #e0eae2;
    border-radius: 12px;
    background: #f8faf8;
  }

  .preview-heading {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    font-size: 13px;
  }

  .payment-image {
    max-height: 330px;
  }

  .payment-preview > p {
    color: #829087;
    font-size: 11px;
    overflow-wrap: anywhere;
  }

  /* ========== FOOTER ========== */

  .final-note {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 25px 0;
    padding: 14px;
    border: 1px solid #d9ebdc;
    border-radius: 10px;
    background: #eff8f0;
    color: #37664a;
    font-size: 12px;
    line-height: 1.6;
  }

  .final-note span {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 25px;
    height: 25px;
    border-radius: 50%;
    background: #176c43;
    color: white;
    font-weight: 900;
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 15px;
    padding-top: 23px;
    border-top: 1px solid #edf1ed;
  }

  .required-note {
    color: #718077;
    font-size: 12px;
  }

  .submit-button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-height: 49px;
    padding: 0 25px;
    border: 0;
    border-radius: 10px;
    background: #176c43;
    color: white;
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
    transition: 0.2s;
  }

  .submit-button:hover:not(:disabled) {
    background: #105332;
    transform: translateY(-2px);
  }

  .submit-button:disabled {
    cursor: wait;
    opacity: 0.65;
  }

  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid rgba(255, 255, 255, 0.4);
    border-top-color: white;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  .page-footer {
    padding: 28px 10px 10px;
    color: #829087;
    font-size: 11px;
    text-align: center;
  }

  .page-footer span {
    padding: 0 5px;
    color: #176c43;
  }

  /* ========== RESPONSIVE HP ========== */

  @media (max-width: 700px) {
    .page {
      padding: 13px 10px;
    }

    .hero {
      flex-direction: column;
      align-items: stretch;
      padding: 25px 20px;
      gap: 20px;
    }

    .hero h1 {
      font-size: 36px;
    }

    .price-card {
      min-width: 0;
      width: 100%;
    }

    .form-card {
      padding: 19px 15px;
      border-radius: 15px;
    }

    .grid,
    .upload-grid {
      grid-template-columns: 1fr;
    }

    .full {
      grid-column: auto;
    }

    .guide-modal {
      padding: 19px 14px;
      border-radius: 17px;
    }

    .guide-step {
      grid-template-columns: 27px 43px minmax(0, 1fr);
      gap: 8px;
      padding: 12px 8px;
    }

    .step-icon {
      min-height: 45px;
      font-size: 25px;
    }

    .step-content h3 {
      font-size: 12px;
    }

    .step-content p,
    .step-tip {
      font-size: 10px;
    }

    .modal-heading h2 {
      font-size: 17px;
    }

    .modal-heading p {
      font-size: 10px;
    }

    .floating-guide {
      right: 8px;
      top: auto;
      bottom: 20px;
    }

    .question-icon {
      width: 38px;
      height: 38px;
    }

    footer {
      flex-direction: column;
      align-items: stretch;
    }

    .submit-button {
      width: 100%;
    }

    .required-note {
      margin: 0;
    }

    .rekening-row > strong {
      font-size: 15px;
    }

    .bank-card {
      padding: 17px;
    }

    .payment-price {
      flex-wrap: wrap;
    }
  }

  @media (max-width: 380px) {
    .guide-step {
      grid-template-columns: 25px minmax(0, 1fr);
    }

    .step-icon {
      display: none;
    }

    .rekening-row {
      align-items: flex-start;
      flex-direction: column;
    }

    .copy-button {
      width: 100%;
      justify-content: center;
    }
  }
</style>