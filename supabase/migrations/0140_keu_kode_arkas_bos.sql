-- =====================================================================
-- KEUANGAN — KODE KEGIATAN ARKAS untuk rincian belanja BOS
--
-- Sumber: "Kode Referensi Pada ARKAS 4" Kemendikdasmen (dimutakhirkan
-- 10 Maret 2026, TA 2026, Permendikdasmen 8/2026), daftar BOS SD/SMP/SMA/SMK.
-- • Tabel referensi keu_arkas_kode (151 kode; 15 khusus SMK/SMALB ditandai).
-- • Kolom keu_anggaran_belanja.kode_keg (sudah ada sejak 0129) kini berisi
--   kode ARKAS; pemicu mengisi otomatis KOMPONEN (a–l), SNP, uraian kegiatan
--   resmi (kolom kegiatan) dan penanda buku.
-- • WAJIB untuk RKAS BOS/BOSK/BOSA: tidak dapat diajukan/disahkan bila ada
--   rincian tanpa kode (keu_anggaran_pelanggaran).
-- • Rincian lama: dicocokkan otomatis bila uraian sama dengan kegiatan ARKAS.
-- • Tarik dari DKA (RKAS BOS) memberi kode bawaan sesuai jenis barang.
-- Idempoten. Jalankan setelah 0139.
-- =====================================================================

create table if not exists public.keu_arkas_kode (
  kode text primary key,
  komp text not null,
  snp text,
  uraian text not null,
  smk boolean not null default false,
  akun text,
  buku boolean not null default false,
  snp2 text
);
insert into public.keu_arkas_kode (kode, komp, snp, uraian, smk, akun, buku) values
  ('02.02.01', 'b', 'Isi', 'Kegiatan pemberdayaan perpustakaan terutama untuk pengembangan minat baca peserta didik', false, null, false),
  ('02.03.01', 'c', 'Isi', 'Penyusunan Kurikulum', false, null, false),
  ('02.03.02', 'c', null, 'Penyusunan kurikulum kompetensi keahlian', true, null, false),
  ('02.06.01', 'f', 'Isi', 'Kegiatan diskusi kolaborasi pengembangan RPP dalam Komunitas Belajar (termasuk KKG/MGMP/MGMPS/MGPMPK)', false, null, false),
  ('03.01.01', 'a', 'Proses', 'Pelaksanaan Pendaftaran Peserta Didik Baru (PPDB)', false, null, false),
  ('03.01.02', 'a', 'Proses', 'Pendataan ulang bagi Peserta Didik lama', false, null, false),
  ('03.01.03', 'a', 'Proses', 'Pelaksanaan kegiatan orientasi siswa baru yang bersifat akademik dan pengenalan lingkungan tanpa kekerasan', false, null, false),
  ('03.02.01', 'b', 'Proses', 'Pelaksanaan kegiatan publikasi berkala sekolah (Majalah Sekolah, Majalah Dinding)', false, null, false),
  ('03.02.02', 'b', 'Proses', 'Pembelian Buku Lembar Kerja Siswa', false, null, false),
  ('03.02.03', 'b', 'Proses', 'Penyediaan atau pembiayaan langganan platform perpustakaan digital', false, null, false),
  ('03.03.01', 'c', 'Proses', 'Penyusunan Silabus / Tujuan Pembelajaran', false, null, false),
  ('03.03.02', 'c', 'Proses', 'Pengembangan Kegiatan Literasi dan Numerasi', false, null, false),
  ('03.03.04', 'c', 'Proses', 'Pengembangan pembelajaran berbasis projek (termasuk P5)', false, null, false),
  ('03.03.05', 'c', 'Proses', 'Penyelenggaraan Perbaikan/Pengayaan (Remedial)', false, null, false),
  ('03.03.06', 'c', 'Proses', 'Pelaksanaan Ekstrakurikuler Kepramukaan', false, null, false),
  ('03.03.07', 'c', 'Proses', 'Pelaksanaan Kegiatan Ekstrakurikuler (di luar Kepramukaan)', false, null, false),
  ('03.03.08', 'c', 'Proses', 'Program Pembinaan Kesiswaan dan Kepemimpinan Siswa', false, null, false),
  ('03.03.10', 'c', null, 'Pengembangan program pencegahan dan penanganan kekerasan di satuan pendidikan (termasuk Program Roots)', false, null, false),
  ('03.03.11', 'c', null, 'Penerapan Program Pencegahan Perundungan', false, null, false),
  ('03.03.12', 'c', 'Proses', 'Penyelenggaraan pencegahan penyalahgunaan narkotika, psikotropika, zat adiktif (narkoba), minuman keras, merokok, dan HIV AIDS', false, null, false),
  ('03.03.13', 'c', 'Proses', 'Konsultasi peningkatan mutu pendidikan (Konsultan & Psikolog)', false, null, false),
  ('03.03.14', 'c', 'Proses', 'Penyelenggaraan Pesantren Kilat dan Kegiatan Keagamaan Sejenis', false, null, false),
  ('03.03.15', 'c', 'Proses', 'Pengembangan kegiatan pelibatan orang tua/wali/keluarga di pembelajaran', false, null, false),
  ('03.03.16', 'c', 'Proses', 'Penyusunan Pembagian Tugas Guru dan Jadwal Pelajaran', false, null, false),
  ('03.03.17', 'c', null, 'Pembiayaan untuk partisipasi kegiatan berbagi praktik baik', false, null, false),
  ('03.03.18', 'c', 'Proses', 'Pengayaan TIK untuk memfasilitasi kegiatan pembelajaran', false, null, false),
  ('03.03.19', 'c', 'Proses', 'Pelaksanaan Lomba-Lomba', false, null, false),
  ('03.03.20', 'c', 'Proses', 'Pelaksanaan Program-Program Sekolah Lainnya', false, null, false),
  ('03.03.21', 'c', 'Proses', 'Perayaan Hari Besar Agama, Nasional, dan Daerah', false, null, false),
  ('03.03.22', 'c', 'Proses', 'Penyelenggaraan Pembelajaran aktif, kreatif, efektif, dan nyaman', false, null, false),
  ('03.04.01', 'd', 'Proses', 'Pelaksanaan supervisi pembelajaran semua mapel/guru di sekolah', false, null, false),
  ('03.04.02', 'd', 'Proses', 'Pelaksanaan Evaluasi kegiatan ekstrakurikuler', false, null, false),
  ('03.05.01', 'e', null, 'Kegiatan koordinasi dan pelaporan untuk mendukung Program Prioritas Pusat (Program Indonesia Pintar, BOSP, Sekolah Penggerak, dll.)', false, null, false),
  ('03.05.02', 'e', 'Proses', 'Penyelenggaraan UKS, penyediaan alat peralatan UKS dan bahan/obat-obatan penunjang kesehatan sekolah', false, null, false),
  ('03.10.01', 'j', 'Proses', 'Pengembangan kerja sama industri dalam rangka peningkatan kompetensi keahlian di SMK atau SMALB', true, null, false),
  ('03.10.02', 'j', 'Proses', 'Pengembangan Ruang Lingkup Skema Sertifikasi', true, null, false),
  ('03.11.01', 'k', null, 'Pembelajaran terkait budaya kerja', true, null, false),
  ('03.11.02', 'k', 'Proses', 'Penyelenggaraan bursa kerja khusus SMK atau SMALB', true, null, false),
  ('03.11.03', 'k', 'Proses', 'Pemantauan kebekerjaan lulusan (tracer study) SMK atau SMALB', true, null, false),
  ('03.11.04', 'k', 'Proses', 'Penyelenggaraan Pendidikan Kejuruan bagi Peserta Didik SMK/SMALB', true, null, false),
  ('04.06.01', 'f', 'Pendidik dan Tenaga Kependidikan', 'Pelaksanaan kegiatan komunitas belajar di satuan pendidikan', false, null, false),
  ('04.06.02', 'f', 'Pendidik dan Tenaga Kependidikan', 'Kegiatan Komunitas Belajar antar sekolah (termasuk KKG, MGMP, MGMPS, MGMPK, KKKS, atau MKKS)', false, null, false),
  ('04.06.03', 'f', 'Pendidik dan Tenaga Kependidikan', 'Pengembangan diri guru dan tenaga kependidikan materi lain di luar GTK', false, null, false),
  ('04.06.04', 'f', 'Pendidik dan Tenaga Kependidikan', 'Pengembangan diri guru dan tenaga kependidikan materi lain melalui GTK', false, null, false),
  ('04.06.05', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru', false, null, false),
  ('04.06.06', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Kepala Sekolah', false, null, false),
  ('04.06.07', 'f', 'Pendidik dan Tenaga Kependidikan', 'Pembinaan dan Peningkatan Kompetensi Tenaga Pelaksana Sekolah (Tenaga Ekstrakurikuler, TU, Laboratorium, Perpustakaan, dan UKS)', false, null, false),
  ('04.06.08', 'f', 'Pendidik dan Tenaga Kependidikan', 'Fasilitasi kepesertaan Guru dalam berbagai kegiatan prestasi guru', false, null, false),
  ('04.06.09', 'f', 'Pendidik dan Tenaga Kependidikan', 'Kegiatan Magang Guru di Sekolah Lain', false, null, false),
  ('04.06.11', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk keterlibatan orangtua/wali dan masyarakat dalam pembelajaran', false, null, false),
  ('04.06.12', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk pengelolaan lingkungan pembelajaran yang aman dan nyaman', false, null, false),
  ('04.06.13', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memperkuat numerasi', false, null, false),
  ('04.06.14', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memperkuat literasi', false, null, false),
  ('04.06.22', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memahami konten pembelajaran dan cara mengajarkannya', false, null, false),
  ('04.06.23', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memahami Kurikulum dan cara menggunakannya', false, null, false),
  ('04.06.24', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk pengembangan diri melalui kebiasaan refleksi', false, null, false),
  ('04.06.25', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk pembelajaran berorientasi pada peserta didik', false, null, false),
  ('04.06.26', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memahami kematangan moral, emosi, dan spiritual untuk berperilaku sesuai kode etik guru', false, null, false),
  ('04.06.27', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk asesmen, umpan balik dan pelaporan yang berpusat pada peserta didik', false, null, false),
  ('04.06.31', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk Pemahaman Profil Pelajar Pancasila: Bertakwa Kepada Tuhan YME dan Berakhlak Mulia', false, null, false),
  ('04.06.32', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk Pemahaman Profil Pelajar Pancasila: Gotong Royong', false, null, false),
  ('04.06.33', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk Pemahaman Profil Pelajar Pancasila: Kreativitas', false, null, false),
  ('04.06.34', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk Pemahaman Profil Pelajar Pancasila: Nalar Kritis', false, null, false),
  ('04.06.35', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk Pemahaman Profil Pelajar Pancasila: Kebinekaan Global', false, null, false),
  ('04.06.36', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk Pemahaman Profil Pelajar Pancasila: Kemandirian', false, null, false),
  ('04.06.41', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memahami tentang perundungan, kekerasan, dan kekerasan seksual', false, null, false),
  ('04.06.42', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memahami tentang disiplin positif (dan menghindari hukuman fisik)', false, null, false),
  ('04.06.43', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memahami penyalahgunaan narkotika, psikotropika, zat adiktif (narkoba), minuman keras, merokok, dan HIV AIDS', false, null, false),
  ('04.06.44', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memahami toleransi/kesetaraan/moderasi beragama dan budaya', false, null, false),
  ('04.06.45', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memahami komitmen dan nilai-nilai kebangsaan', false, null, false),
  ('04.06.46', 'f', 'Pendidik dan Tenaga Kependidikan', 'Peningkatan Kompetensi Guru untuk memahami sikap inklusif, toleran, dan kesetaraan gender (termasuk pendidikan inklusif/disabilitas)', false, null, false),
  ('05.02.01', 'b', 'Sarana dan Prasarana', 'Pemeliharaan buku/koleksi perpustakaan', false, null, false),
  ('05.02.02', 'b', 'Sarana dan Prasarana', 'Pengadaan buku/koleksi perpustakaan (selain buku teks, pengayaan, dan referensi)', false, '1-2400', true),
  ('05.02.03', 'b', 'Sarana dan Prasarana', 'Pengadaan Buku Teks Utama/Pendamping Peserta Didik', false, '1-2400', true),
  ('05.02.04', 'b', 'Sarana dan Prasarana', 'Pengadaan Buku Teks Utama/Pendamping Guru', false, '1-2400', true),
  ('05.02.05', 'b', 'Sarana dan Prasarana', 'Pengadaan buku pengayaan dan referensi', false, '1-2400', true),
  ('05.05.01', 'e', 'Sarana dan Prasarana', 'Penyediaan atau pembuatan media pembelajaran', false, null, false),
  ('05.05.02', 'e', 'Sarana dan Prasarana', 'Pengembangan sekolah sehat, sekolah aman, sekolah ramah anak, sekolah inklusi, sekolah adiwiyata dan sejenisnya', false, null, false),
  ('05.08.01', 'h', 'Sarana dan Prasarana', 'Pemeliharaan Prasarana Lahan, Bangunan dan Ruang', false, '5-2800', false),
  ('05.08.02', 'h', 'Sarana dan Prasarana', 'Pengadaan Peralatan Sekolah di luar komponen penyediaan alat multimedia pembelajaran', false, '1-2300', false),
  ('05.08.03', 'h', 'Sarana dan Prasarana', 'Pemeliharaan Peralatan Sekolah', false, '5-2800', false),
  ('05.08.04', 'h', 'Sarana dan Prasarana', 'Pengadaan Perlengkapan Sekolah di luar komponen penyediaan alat multimedia pembelajaran', false, '1-2300', false),
  ('05.08.05', 'h', 'Sarana dan Prasarana', 'Pemeliharaan Perlengkapan Sekolah', false, '5-2800', false),
  ('05.08.06', 'h', 'Sarana dan Prasarana', 'Penyediaan prasarana akses/fasilitas bagi Peserta Didik Penyandang Disabilitas', false, '1-2200', false),
  ('05.08.07', 'h', null, 'Pengadaan Peralatan untuk menunjang pembelajaran Peserta Didik Penyandang Disabilitas', false, '1-2300', false),
  ('05.08.08', 'h', null, 'Pengadaan Sarana Perlengkapan untuk mendukung Peserta Didik Disabilitas', false, '1-2300', false),
  ('05.08.09', 'h', 'Sarana dan Prasarana', 'Pengadaan Perlengkapan Daya dan Jasa Sekolah (instalasi air, listrik, telepon, internet, termasuk genset/panel surya)', false, '1-2300', false),
  ('05.08.10', 'h', 'Sarana dan Prasarana', 'Pemeliharaan Perlengkapan Daya dan Jasa Sekolah (instalasi air, listrik, internet, termasuk genset/panel surya)', false, '5-2800', false),
  ('05.08.11', 'h', 'Sarana dan Prasarana', 'Pengadaan seragam untuk peserta didik, pendidik, dan tenaga kependidikan yang menjadi inventaris sekolah', false, '1-2300', false),
  ('05.08.12', 'h', 'Sarana dan Prasarana', 'Tindakan tanggap darurat dampak bencana (tidak termasuk perbaikan setelah lewat tanggap darurat)', false, '5-2800', false),
  ('05.09.01', 'i', 'Sarana dan Prasarana', 'Pengadaan Komputer Desktop/Work-station untuk Pembelajaran, Administrasi dan Perpustakaan', false, '1-2300', false),
  ('05.09.02', 'i', 'Sarana dan Prasarana', 'Pengadaan Komputer Laptop, Notebook untuk Pembelajaran, Administrasi dan Perpustakaan', false, '1-2300', false),
  ('05.09.04', 'i', 'Sarana dan Prasarana', 'Pengadaan Printer, Printer+Scanner, dan Scanner', false, '1-2300', false),
  ('05.09.05', 'i', 'Sarana dan Prasarana', 'Pengadaan Proyektor, Layar Proyektor, dan Layar LCD/LED ≥ 32"', false, '1-2300', false),
  ('06.05.01', 'e', 'Pengelolaan', 'Penyusunan perencanaan program satuan pendidikan (Visi Misi Sekolah, RKJM, RKT, RKAS)', false, null, false),
  ('06.05.02', 'e', 'Pengelolaan', 'Pengembangan dan Pelaksanaan Program Kerja Kepala Sekolah', false, null, false),
  ('06.05.03', 'e', 'Pengelolaan', 'Pendataan Dapodik', false, null, false),
  ('06.05.04', 'e', 'Pengelolaan', 'Pelaksanaan Monitoring Program/Kegiatan Sekolah', false, null, false),
  ('06.05.05', 'e', 'Pengelolaan', 'Pelaksanaan Supervisi Administrasi Tata Usaha', false, null, false),
  ('06.05.06', 'e', 'Pengelolaan', 'Konsumsi Rapat Kedinasan dan Tamu Sekolah (di luar kegiatan lain)', false, null, false),
  ('06.05.07', 'e', 'Pengelolaan', 'Pengadaan Bahan Pembelajaran dan Praktik (termasuk Kejuruan/Bengkel)', false, null, false),
  ('06.05.08', 'e', 'Pengelolaan', 'Pembelian Bahan Habis Pakai untuk mendukung pembelajaran dan administrasi sekolah (termasuk ATK, Tinta Printer, Kabel Ekstension, dsb)', false, null, false),
  ('06.05.09', 'e', 'Pengelolaan', 'Pembelian bahan habis pakai/alat penunjang kebersihan dan sanitasi sekolah', false, null, false),
  ('06.05.10', 'e', 'Pengelolaan', 'Pembelian Bahan Habis Pakai (termasuk Suku Cadang Alat) untuk Kegiatan Rumah Tangga Sekolah', false, null, false),
  ('06.05.11', 'e', 'Pengelolaan', 'Pengelolaan dan operasional rutin sekolah dalam pembelajaran jarak jauh', false, null, false),
  ('06.05.12', 'e', 'Pengelolaan', 'Pengembangan dan pemeliharaan Website Sekolah (termasuk media sosial sekolah)', false, null, false),
  ('06.05.13', 'e', 'Pengelolaan', 'Pengembangan Sistem Informasi untuk menunjang Manajemen Sekolah', false, null, false),
  ('06.05.14', 'e', 'Pengelolaan', 'Transportasi atau perjalanan dinas dalam rangka koordinasi dan pelaporan ke Dinas Pendidikan', false, null, false),
  ('06.06.01', 'f', 'Pengelolaan', 'Kegiatan kerjasama dengan sekolah bertaraf internasional untuk peningkatan kompetensi guru', false, null, false),
  ('06.07.01', 'g', 'Pengelolaan', 'Pembayaran daya listrik', false, null, false),
  ('06.07.02', 'g', 'Pengelolaan', 'Penambahan daya listrik', false, null, false),
  ('06.07.03', 'g', 'Pengelolaan', 'Pembayaran langganan air', false, null, false),
  ('06.07.04', 'g', 'Pengelolaan', 'Pembayaran biaya telepon', false, null, false),
  ('06.07.05', 'g', 'Pengelolaan', 'Pembayaran jasa internet', false, null, false),
  ('06.07.06', 'g', 'Pengelolaan', 'Penambahan daya internet', false, null, false),
  ('06.07.07', 'g', 'Pengelolaan', 'Pembelian Bahan Bakar Minyak/Gas untuk keperluan pembelajaran/RT Sekolah', false, null, false),
  ('06.07.08', 'g', 'Pengelolaan', 'Pembayaran Retribusi keamanan dan sampah', false, null, false),
  ('06.07.09', 'g', 'Pengelolaan', 'Pembayaran langganan koran dan majalah', false, null, false),
  ('06.07.10', 'g', 'Pengelolaan', 'Sewa genset', false, null, false),
  ('06.07.12', 'g', 'Pengelolaan', 'Belanja Sewa Rumah/Gedung/Gudang/Parkir/Tanah (di luar bangunan utama sekolah, kecuali untuk Sekolah Swasta)', false, null, false),
  ('07.05.01', 'e', 'Pembiayaan', 'Bea materai, administrasi bank', false, null, false),
  ('07.05.02', 'e', 'Pembiayaan', 'Penggandaan laporan dan/atau surat-menyurat', false, null, false),
  ('07.05.03', 'e', 'Pembiayaan', 'Penyelenggaraan sosialisasi dan pelaporan program, kegiatan hasil-hasil, dan pengelolaan keuangan sekolah', false, null, false),
  ('07.05.04', 'e', 'Pembiayaan', 'Penyelenggaraan kegiatan inventarisasi dan pendokumentasian nilai aset semua sarpras sekolah pada tahun berjalan', false, null, false),
  ('07.05.05', 'e', 'Pembiayaan', 'Penggalangan, pengelolaan dan pelaporan pendanaan dari pihak ketiga (masyarakat umum, dunia industri, dan CSR)', false, null, false),
  ('07.05.06', 'e', 'Pembiayaan', 'Perjalanan dinas dalam rangka mengambil dana BOS di Bank (untuk sekolah terpencil)', false, null, false),
  ('07.10.01', 'j', 'Pembiayaan', 'Kegiatan pemagangan guru dan/atau Peserta Didik di industri', true, null, false),
  ('07.10.02', 'j', null, 'Penyelenggaraan praktik kerja industri atau lapangan bagi Peserta Didik SMK atau SMALB', true, null, false),
  ('07.10.03', 'j', 'Pembiayaan', 'Penyelenggaraan kegiatan uji kompetensi kemampuan bahasa asing (termasuk bahasa Inggris)', true, null, false),
  ('07.10.04', 'j', 'Pembiayaan', 'Penyelenggaraan Lembaga Sertifikasi Profesi Pihak Pertama', true, null, false),
  ('07.10.05', 'j', 'Pembiayaan', 'Penyelenggaraan kegiatan uji kompetensi keahlian, sertifikasi kejuruan Peserta Didik SMK atau SMALB', true, null, false),
  ('07.11.01', 'j', null, 'Pengembangan Pembelajaran Teaching Factory', true, null, false),
  ('07.11.02', 'j', null, 'Penyelenggaraan Kegiatan Sertifikasi Kompetensi Peserta Didik', true, null, false),
  ('07.12.01', 'l', 'Pembiayaan', 'Pembayaran honor Guru/Pendidik', false, '5-1100', false),
  ('07.12.02', 'l', 'Pembiayaan', 'Pembayaran honor Tenaga Kependidikan (selain pendidik)', false, '5-1200', false),
  ('07.12.03', 'l', 'Pembiayaan', 'Pembayaran honor tenaga administrasi', false, '5-1200', false),
  ('07.12.04', 'l', 'Pembiayaan', 'Pembayaran honor Tenaga Penunjang atau pelaksana', false, '5-1200', false),
  ('08.03.01', 'c', 'Penilaian Pendidikan', 'Seleksi Siswa Program Bilingual', false, null, false),
  ('08.03.02', 'c', 'Penilaian Pendidikan', 'Seleksi Peserta Didik Program Kelas Akselerasi', false, null, false),
  ('08.04.01', 'd', 'Penilaian Pendidikan', 'Persiapan, uji coba, simulasi, dan pelaksanaan Asesmen Nasional', false, null, false),
  ('08.04.02', 'd', null, 'Penyiapan dan Pelaksanaan Asesmen di Awal Pembelajaran', false, null, false),
  ('08.04.03', 'd', 'Penilaian Pendidikan', 'Penyusunan kisi-kisi dan penyusunan soal penilaian formatif (ulangan harian)', false, null, false),
  ('08.04.04', 'd', 'Penilaian Pendidikan', 'Pelaksanaan penilaian formatif (ulangan harian)', false, null, false),
  ('08.04.05', 'd', 'Penilaian Pendidikan', 'Penyusunan kisi-kisi dan penyusunan soal penilaian sumatif (ulangan tengah semester/akhir semester/kenaikan kelas)', false, null, false),
  ('08.04.06', 'd', 'Penilaian Pendidikan', 'Pelaksanaan penilaian sumatif (ulangan tengah semester/akhir semester/kenaikan kelas)', false, null, false),
  ('08.04.07', 'd', 'Penilaian Pendidikan', 'Penyusunan Kisi-Kisi dan Penyusunan Soal Penilaian/Asesmen Sekolah (Akhir Sekolah)', false, null, false),
  ('08.04.08', 'd', 'Penilaian Pendidikan', 'Penyiapan, Uji Coba, dan Pelaksanaan Penilaian/Asesmen Sekolah (Akhir Sekolah) — termasuk Asesmen Sekolah Berbasis Komputer', false, null, false),
  ('08.04.09', 'd', 'Penilaian Pendidikan', 'Penyusunan Kriteria Kenaikan Kelas', false, null, false),
  ('08.04.10', 'd', 'Penilaian Pendidikan', 'Penyusunan Kompetensi Ketuntasan Minimal', false, null, false),
  ('08.04.11', 'd', null, 'Pengembangan Perangkat Asesmen Kejuruan', true, null, false),
  ('08.06.01', 'f', 'Penilaian Pendidikan', 'Fasilitasi pengembangan kompetensi guru melalui diseminasi PSP (IHT, Pelatihan, Penugasan, Pengembangan Portofolio, Pelaksanaan P5, dan Workshop)', false, null, false)

on conflict (kode) do update set komp = excluded.komp, snp = excluded.snp, uraian = excluded.uraian,
  smk = excluded.smk, akun = excluded.akun, buku = excluded.buku;
-- kode dengan dua SNP pada dokumen ("Proses / PTK")
update public.keu_arkas_kode set snp2 = 'Pendidik dan Tenaga Kependidikan' where kode in ('03.03.01','03.03.06','03.03.07');

alter table public.keu_arkas_kode enable row level security;
drop policy if exists keu_arkas_kode_select on public.keu_arkas_kode;
create policy keu_arkas_kode_select on public.keu_arkas_kode for select to authenticated using (true);
grant select on public.keu_arkas_kode to authenticated;

-- Pemicu: kode ARKAS menentukan komponen, SNP, nama kegiatan resmi, penanda buku.
create or replace function public.keu_belanja_arkas()
returns trigger language plpgsql set search_path = public as $$
declare k public.keu_arkas_kode;
begin
  new.kode_keg := nullif(btrim(coalesce(new.kode_keg,'')),'');
  if new.kode_keg is null then return new; end if;
  select * into k from public.keu_arkas_kode where kode = new.kode_keg;
  if k.kode is null then raise exception 'Kode kegiatan ARKAS % tidak dikenal.', new.kode_keg; end if;
  if k.smk then raise exception 'Kode % khusus SMK/SMALB tidak dapat dipakai.', k.kode; end if;
  new.komp := k.komp;
  new.kegiatan := k.uraian;
  if k.snp is not null and (new.snp is null or new.snp not in (k.snp, coalesce(k.snp2, k.snp))) then new.snp := k.snp; end if;
  if k.buku then new.buku := true; end if;
  return new;
end $$;
drop trigger if exists keu_belanja_arkas_trg on public.keu_anggaran_belanja;
create trigger keu_belanja_arkas_trg before insert or update of kode_keg, komp, snp on public.keu_anggaran_belanja
  for each row execute function public.keu_belanja_arkas();

-- Cocokkan otomatis rincian BOS lama yang uraiannya sama dengan kegiatan ARKAS.
with norm as (
  select k.kode, regexp_replace(lower(k.uraian), '[^a-z0-9]', '', 'g') n from public.keu_arkas_kode k where not k.smk
), cocok as (
  select x.id, min(n.kode) kode, count(*) c
    from public.keu_anggaran_belanja x join public.keu_anggaran a on a.id = x.anggaran_id
    join norm n on n.n = regexp_replace(lower(x.uraian), '[^a-z0-9]', '', 'g')
   where public.keu_grup(a.sumber) = 'BOS' and x.kode_keg is null
   group by x.id
)
update public.keu_anggaran_belanja x set kode_keg = c.kode from cocok c where c.id = x.id and c.c = 1;

-- Pelanggaran: + kode ARKAS wajib untuk RKAS BOS.
create or replace function public.keu_anggaran_pelanggaran(p_id uuid)
returns text[] language plpgsql stable set search_path = public as $$
declare
  a public.keu_anggaran; alok bigint; pagu bigint; belanja bigint; n_tanpa int;
  v_buku bigint; v_pelihara bigint; v_honor bigint; H text[] := '{}';
begin
  select * into a from public.keu_anggaran where id = p_id;
  if a.id is null then return array['Anggaran tidak ditemukan.']; end if;
  if not exists (select 1 from public.keu_anggaran_belanja where anggaran_id = p_id) then
    return array['Anggaran belum memiliki rincian belanja.'];
  end if;
  if exists (select 1 from public.keu_anggaran_belanja where anggaran_id = p_id
             and (coalesce(nullif(btrim(uraian),''),'') = '' or round(vol*harga) = 0)) then
    H := array_append(H, 'Ada rincian tanpa uraian atau bernilai nol.');
  end if;
  pagu := public.keu_anggaran_pagu(p_id);
  belanja := public.keu_anggaran_belanja_total(p_id);
  if belanja > pagu then H := array_append(H, format('Belanja (Rp%s) melebihi pagu (Rp%s).', belanja, pagu)); end if;
  if public.keu_grup(a.sumber) = 'BOS' then
    select count(*) into n_tanpa from public.keu_anggaran_belanja where anggaran_id = p_id and kode_keg is null;
    if n_tanpa > 0 then H := array_append(H, format('%s rincian belum memiliki kode kegiatan ARKAS.', n_tanpa)); end if;
  end if;
  if a.sumber = 'BOS' then
    alok := public.keu_anggaran_alokasi(a);
    select coalesce(sum(round(vol*harga)),0) into v_buku from public.keu_anggaran_belanja where anggaran_id=p_id and komp='b' and buku;
    select coalesce(sum(round(vol*harga)),0) into v_pelihara from public.keu_anggaran_belanja where anggaran_id=p_id and komp='h';
    select coalesce(sum(round(vol*harga)),0) into v_honor from public.keu_anggaran_belanja where anggaran_id=p_id and komp='l';
    if alok > 0 and v_buku < round(alok*0.10) then H := array_append(H, 'Penyediaan buku kurang dari 10% alokasi (Pasal 42 ayat 2).'); end if;
    if v_pelihara > round(alok*0.20) then H := array_append(H, 'Pemeliharaan sarpras melebihi 20% alokasi (Pasal 42 ayat 3).'); end if;
    if v_honor > round(alok*0.40) then H := array_append(H, 'Honor melebihi 40% alokasi (Pasal 42 ayat 4).'); end if;
    if exists (select 1 from public.keu_anggaran_belanja where anggaran_id=p_id and komp in ('j','k')) then
      H := array_append(H, 'Komponen j/k khusus SMK/SMALB tidak boleh dipakai (Pasal 42 ayat 1).'); end if;
  end if;
  return H;
end $$;

-- Tarik dari DKA: rincian BOS diberi kode ARKAS bawaan sesuai jenis barang.
create or replace function public.keu_anggaran_tarik_dka(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran; v_tahun int; n int; v_bos boolean;
begin
  select * into a from public.keu_anggaran where id = p_id;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if a.status <> 'draf' then raise exception 'Rincian hanya dapat ditambah saat anggaran masih draf.'; end if;
  if not public.keu_kelola_unit(a.school_id) then raise exception 'Tidak berwenang atas unit ini.'; end if;
  if a.school_id is null then raise exception 'DKA disusun per sekolah; anggaran Yayasan tidak menarik DKA.'; end if;
  v_tahun := case when a.siklus = 'TA' then a.periode::int else split_part(a.periode,'/',1)::int end;
  v_bos := public.keu_grup(a.sumber) = 'BOS';
  insert into public.keu_anggaran_belanja (anggaran_id, komp, akun, snp, uraian, vol, satuan, harga, bulan, buku, dka_usulan_item_id, urutan, kode_keg)
  select a.id,
         case when v_bos then case when i.is_habis_pakai then 'e' when k.golongan = '05' then 'b' else 'i' end
              else case when i.is_habis_pakai then '08' else '10' end end,
         case when i.is_habis_pakai then '5-2600' else public.keu_akun_golongan(coalesce(k.golongan,'02')) end,
         case when v_bos then case when i.is_habis_pakai then 'Pengelolaan' else 'Sarana dan Prasarana' end else null end,
         i.nama_aset || coalesce(' — ' || nullif(i.spesifikasi,''), '') || ' (DKA)',
         i.jumlah_pengajuan, i.satuan, round(i.harga_satuan)::bigint, '{}'::int[],
         (v_bos and k.golongan = '05'), i.id, 900 + coalesce(i.urutan,0)
         , case when not v_bos then null
                when i.is_habis_pakai then '06.05.08'
                when i.nama_aset ~* '(laptop|notebook|chromebook)' then '05.09.02'
                when i.nama_aset ~* '(komputer|desktop|\mpc\M|work.?station)' then '05.09.01'
                when i.nama_aset ~* '(printer|scanner)' then '05.09.04'
                when i.nama_aset ~* '(proyektor|projector|layar|lcd|led|\mtv\M|smart ?board)' then '05.09.05'
                when k.golongan = '05' then '05.02.02'
                else '05.08.02' end
    from public.dka_usulan u join public.dka_usulan_item i on i.usulan_id = u.id
    left join public.aset_klasifikasi k on k.id = i.klasifikasi_id
   where u.school_id = a.school_id and u.tahun = v_tahun and u.status = 'disahkan'
     and ((v_bos and coalesce(i.sumber_anggaran,'') ilike '%bos%') or (not v_bos and coalesce(i.sumber_anggaran,'') not ilike '%bos%'
          and coalesce(i.sumber_anggaran,'') not ilike 'hibah%'))
     and not exists (select 1 from public.keu_anggaran_belanja x where x.anggaran_id = a.id and x.dka_usulan_item_id = i.id);
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.keu_anggaran_tarik_dka(uuid) to authenticated;

notify pgrst, 'reload schema';
