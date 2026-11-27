import type { TranslationKey } from './en';

/**
 * Indonesian (id) translation catalog — default UI locale for LARAS.
 *
 * Typed strictly against `Record<TranslationKey, string>` so any missing or
 * misspelled key fails `npm run lint` (`tsc --noEmit`).
 */
export const id: Record<TranslationKey, string> = {
  // Common primitives
  'common.save': 'Simpan',
  'common.saving': 'Menyimpan...',
  'common.cancel': 'Batal',
  'common.close': 'Tutup',
  'common.confirm': 'Konfirmasi',
  'common.continue': 'Ya, lanjutkan',
  'common.retry': 'Coba lagi',
  'common.retrying': 'Mencoba ulang...',
  'common.loading': 'Memuat...',
  'common.processing': 'Memproses...',
  'common.backToHome': 'Kembali ke Beranda',
  'common.selected': 'Dipilih',
  'common.emptyValue': '(Kosong)',
  'common.you': 'Anda',

  // Language switcher & settings
  'language.switcher.label': 'Bahasa antarmuka',
  'language.switcher.title': 'Ubah bahasa antarmuka',
  'language.settings.title': 'Bahasa antarmuka',
  'language.settings.description':
    'Pilih bahasa untuk menu, tombol, dan label di perangkat ini. Pengaturan ini terpisah dari bahasa pengantar materi.',

  // Theme toggle
  'theme.switchToLight': 'Beralih ke mode terang',
  'theme.switchToDark': 'Beralih ke mode gelap',
  'theme.lightMode': 'Mode Terang',
  'theme.darkMode': 'Mode Gelap',
  'theme.lightShort': 'Terang',
  'theme.darkShort': 'Gelap',

  // Toast
  'toast.dismiss': 'Tutup notifikasi',
  'toast.saved': 'Tersimpan',

  // Shared state components (src/components/states/)
  'states.loading.default': 'Memuat konten...',

  'states.forbidden.title': 'Akses tidak diizinkan',
  'states.forbidden.description':
    'Halaman atau fitur ini hanya tersedia untuk peran yang memiliki izin. Kembali ke halaman sebelumnya atau buka Beranda.',

  'states.notFound.title': 'Halaman atau data tidak ditemukan',
  'states.notFound.description':
    'Konten yang Anda buka mungkin telah dihapus, dipindahkan, atau tautannya sudah kedaluwarsa.',

  'states.offline.title': 'Koneksi terputus',
  'states.offline.waitingBadge': '{count} menunggu',
  'states.offline.summaryEmpty':
    'Anda sedang offline. Pekerjaan yang sudah diketik tetap tersimpan di perangkat ini.',
  'states.offline.summaryQueued_one':
    'Anda sedang offline. {count} perubahan tersimpan di perangkat dan menunggu dikirim.',
  'states.offline.summaryQueued_other':
    'Anda sedang offline. {count} perubahan tersimpan di perangkat dan menunggu dikirim.',
  'states.offline.retrying': 'Mengirim ulang...',
  'states.offline.retryNow': 'Coba kirim sekarang',

  'states.sessionExpired.title': 'Sesi masuk Anda sudah berakhir',
  'states.sessionExpired.withDraft':
    'Draf dan jawaban yang sudah Anda ketik tetap tersimpan aman di perangkat ini. Masuk kembali untuk memulihkan dan mengirim perubahan.',
  'states.sessionExpired.withoutDraft':
    'Masuk kembali untuk melanjutkan aktivitas Anda tanpa kehilangan halaman ini.',
  'states.sessionExpired.draftSavedLocal': 'Draf tersimpan lokal',
  'states.sessionExpired.reauthenticating': 'Membuka halaman masuk...',
  'states.sessionExpired.signInAgain': 'Masuk kembali',

  'states.conflict.title': 'Perubahan berkonflik ditemukan',
  'states.conflict.description':
    'Item ini diperbarui di sesi atau perangkat lain saat Anda mengedit. Pilih versi yang ingin dipertahankan untuk setiap bagian.',
  'states.conflict.closeAria': 'Tutup dialog konflik',
  'states.conflict.autoMergeable_one':
    '{count} bagian tidak saling bertabrakan dan akan digabungkan otomatis.',
  'states.conflict.autoMergeable_other':
    '{count} bagian tidak saling bertabrakan dan akan digabungkan otomatis.',
  'states.conflict.quickChoiceLabel': 'Pilihan cepat untuk sisanya:',
  'states.conflict.pickAllYours': 'Pilih semua versi Anda',
  'states.conflict.pickAllTheirs': 'Pilih semua versi terbaru',
  'states.conflict.noManualConflicts':
    'Semua perubahan dapat digabungkan otomatis tanpa konflik manual.',
  'states.conflict.yourVersion': 'Versi Anda',
  'states.conflict.serverVersion': 'Versi terbaru di server',
  'states.conflict.mergeAndSave': 'Gabungkan dan simpan',

  'states.retryAfter.moments': 'beberapa saat',
  'states.retryAfter.seconds_one': '{count} detik',
  'states.retryAfter.seconds_other': '{count} detik',
  'states.retryAfter.minutes_one': '{count} menit',
  'states.retryAfter.minutes_other': '{count} menit',

  'states.error.waitButton': 'Tunggu {duration}',
  'states.error.waitHint': 'Anda dapat mencoba lagi dalam {duration}.',
  'states.error.offline.title': 'Koneksi internet terputus',
  'states.error.offline.description':
    'Periksa jaringan Wi-Fi atau seluler Anda, lalu coba lagi. Perubahan yang belum terkirim tetap aman.',
  'states.error.expired.title': 'Sesi Anda telah berakhir',
  'states.error.expired.description':
    'Silakan masuk kembali untuk melanjutkan. Pekerjaan yang sudah Anda ketik tetap tersimpan di perangkat.',
  'states.error.forbidden.title': 'Anda tidak memiliki akses ke halaman ini',
  'states.error.forbidden.description':
    'Fitur atau data ini hanya dapat dibuka oleh akun dengan peran yang sesuai. Kembali ke beranda atau hubungi dosen pengampu.',
  'states.error.notFound.title': 'Data tidak ditemukan',
  'states.error.notFound.titleWithSubject': '{subject} tidak ditemukan',
  'states.error.notFound.description':
    'Konten yang Anda cari mungkin telah dihapus, dipindahkan, atau tautannya sudah tidak berlaku.',
  'states.error.rateLimited.title': 'Terlalu banyak permintaan dalam waktu singkat',
  'states.error.rateLimited.description':
    'Tunggu {duration} sebelum mencoba lagi agar layanan tetap responsif.',
  'states.error.conflict.title': 'Perubahan berkonflik dengan versi terbaru',
  'states.error.conflict.description':
    'Data ini baru saja diperbarui dari perangkat atau tab lain. Bandingkan kedua versi sebelum menyimpan.',
  'states.error.conflict.action': 'Tinjau perbedaan',
  'states.error.validation.title': 'Periksa kembali isian Anda',
  'states.error.validation.description':
    'Masih ada data yang belum sesuai atau melewati batas panjang yang diperbolehkan. Perbaiki isian yang ditandai lalu simpan ulang.',
  'states.error.validation.action': 'Perbaiki isian',
  'states.error.server.title': 'Terjadi kendala saat memuat data',
  'states.error.server.titleWithSubject': 'Gagal memuat {subject}',
  'states.error.server.description':
    'Layanan sedang mengalami gangguan sementara. Tunggu sejenak lalu tekan tombol di bawah untuk mencoba lagi.',

  'states.saveStatus.saving.label': 'Menyimpan...',
  'states.saveStatus.saving.aria': 'Sedang menyimpan perubahan',
  'states.saveStatus.offline.label': 'Menunggu koneksi',
  'states.saveStatus.offline.labelWithCount': 'Menunggu koneksi ({count})',
  'states.saveStatus.offline.aria': 'Menunggu koneksi internet',
  'states.saveStatus.offline.ariaWithCount_one':
    'Menunggu koneksi internet, {count} perubahan dalam antrean',
  'states.saveStatus.offline.ariaWithCount_other':
    'Menunggu koneksi internet, {count} perubahan dalam antrean',
  'states.saveStatus.unsaved.label': 'Belum tersimpan',
  'states.saveStatus.unsaved.aria': 'Perubahan belum tersimpan',
  'states.saveStatus.error.label': 'Belum tersimpan',
  'states.saveStatus.error.aria': 'Gagal menyimpan perubahan, coba lagi',
  'states.saveStatus.saved.label': 'Tersimpan',
  'states.saveStatus.saved.aria': 'Semua perubahan tersimpan',

  // Auth & LoginPage
  'auth.role.lecturer': 'Dosen',
  'auth.role.student': 'Mahasiswa',

  'auth.demo.firstLogin': 'Login Pertama',
  'auth.demo.mustChangePassword': 'Akun Wajib Ganti Sandi',
  'auth.demo.toggle': 'Akun uji coba',
  'auth.demo.selected': 'Terpilih',
  'auth.demo.fill': 'Isi',

  'auth.backToSignIn': 'Kembali ke masuk',

  'auth.bootstrap.title': 'Atur Ruang Kerja LARAS',
  'auth.bootstrap.subtitle':
    'Buat kata sandi awal untuk mengaktifkan akun Dosen dan Mahasiswa.',
  'auth.bootstrap.initialRoleLabel': 'Masuk pertama sebagai',
  'auth.bootstrap.initialRoleAria': 'Peran awal',
  'auth.bootstrap.passwordLabel': 'Kata sandi ruang kerja (min. 8 karakter)',
  'auth.bootstrap.passwordPlaceholder': 'Minimal 8 karakter',
  'auth.bootstrap.submit': 'Simpan & Masuk',
  'auth.bootstrap.submitting': 'Menyiapkan…',
  'auth.bootstrap.hint':
    'Kata sandi ini dienkripsi di server dan mengaktifkan akun {email} serta NIM {nim}.',
  'auth.bootstrap.errorFallback': 'Pengaturan awal gagal. Silakan coba lagi.',

  'auth.login.title': 'Masuk ke LARAS',
  'auth.login.subtitle': 'Gunakan email kampus atau NIM Anda.',
  'auth.login.identifierLabel': 'Email atau NIM',
  'auth.login.identifierPlaceholder': 'nama@laraslernen.com atau 230610042',
  'auth.login.passwordLabel': 'Kata sandi',
  'auth.login.passwordPlaceholder': 'Masukkan kata sandi',
  'auth.login.showPassword': 'Tampilkan kata sandi',
  'auth.login.hidePassword': 'Sembunyikan kata sandi',
  'auth.login.submit': 'Masuk',
  'auth.login.submitting': 'Memproses…',
  'auth.login.forgotLink': 'Lupa kata sandi?',
  'auth.login.haveTokenLink': 'Punya token reset?',
  'auth.login.errorFallback':
    'Gagal masuk. Periksa kembali email/NIM dan kata sandi Anda.',

  'auth.forgot.title': 'Lupa Kata Sandi',
  'auth.forgot.subtitle': 'Masukkan email kampus atau pemulihan yang terverifikasi.',
  'auth.forgot.emailLabel': 'Alamat email terverifikasi',
  'auth.forgot.emailPlaceholder': 'nama@laraslernen.com',
  'auth.forgot.submit': 'Kirim Tautan Reset',
  'auth.forgot.submitting': 'Mengirim…',
  'auth.forgot.errorFallback': 'Tidak dapat mengirim tautan reset saat ini.',

  'auth.reset.title': 'Atur Ulang Kata Sandi',
  'auth.reset.subtitle': 'Masukkan token reset 30 menit dan kata sandi baru Anda.',
  'auth.reset.tokenLabel': 'Token reset (berlaku 30 menit)',
  'auth.reset.tokenPlaceholder': 'Tempel token reset di sini',
  'auth.reset.newPasswordLabel': 'Kata sandi baru (min. 8 karakter)',
  'auth.reset.submit': 'Perbarui Kata Sandi',
  'auth.reset.submitting': 'Memperbarui…',
  'auth.reset.successToast':
    'Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda.',
  'auth.reset.errorFallback':
    'Gagal memperbarui kata sandi. Periksa token Anda.',

  'auth.footer.crossTabSession': 'Sesi aktif lintas tab',

  'auth.support.promptBubble': 'Ada kendala masuk? Hubungi bantuan.',
  'auth.support.dismissPromptAria': 'Tutup pesan bantuan',
  'auth.support.openAria': 'Buka bantuan',
  'auth.support.openUnreadAria_one': 'Buka bantuan ({count} belum dibaca)',
  'auth.support.openUnreadAria_other': 'Buka bantuan ({count} belum dibaca)',
  'auth.support.dialogAria': 'Bantuan Tamu LARAS',
  'auth.support.title': 'Bantuan',
  'auth.support.subtitle': 'Hubungi tim dukungan tanpa masuk akun',
  'auth.support.closeAria': 'Tutup chat Bantuan',
  'auth.support.nimAria': 'Nomor Induk Mahasiswa (NIM)',
  'auth.support.nimPlaceholder': 'Masukkan NIM Anda (mis. 230610042)',
  'auth.support.nimLockedAria': 'NIM terkunci untuk sesi ini',
  'auth.support.unreadReplies_one': '{count} balasan baru dari tim dukungan',
  'auth.support.unreadReplies_other': '{count} balasan baru dari tim dukungan',
  'auth.support.emptyTitleReady': 'Percakapan bantuan siap',
  'auth.support.emptyTitleStart': 'Mulai percakapan bantuan',
  'auth.support.emptyDescReady':
    'Balasan dari tim dukungan akan muncul di sini secara otomatis.',
  'auth.support.emptyDescStart':
    'Masukkan NIM dan tulis kendala Anda. Jika akun terdaftar, tim dukungan dapat membalas langsung di sini.',
  'auth.support.staffBadge': 'Dukungan',
  'auth.support.messageReceivedNotice':
    'Pesan diterima. Dosen akan membalas di sini jika akun terdaftar.',
  'auth.support.pollContext': 'memeriksa balasan dukungan',
  'auth.support.messageContext': 'pesan dukungan',
  'auth.support.pollRetrying':
    'Koneksi terganggu (percobaan ke-{attempt}). Memeriksa ulang dalam {duration}.',
  'auth.support.pollReconnecting': 'Mencoba menghubungkan ulang (percobaan ke-{attempt})…',
  'auth.support.rateLimitHint':
    'Batas pengiriman tercapai. Tunggu {duration} sebelum mengirim lagi. Pesan Anda tetap aman.',
  'auth.support.composerResolvedPlaceholder': 'Percakapan telah diselesaikan',
  'auth.support.composerPlaceholder': 'Tulis pesan bantuan…',
  'auth.support.sendAria': 'Kirim pesan bantuan',
};

export default id;
