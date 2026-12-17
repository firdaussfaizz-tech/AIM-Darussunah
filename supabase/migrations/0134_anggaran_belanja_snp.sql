-- =====================================================================
-- Rincian belanja: kolom SNP (Standar Nasional Pendidikan) per rincian.
--
-- Di ARKAS, SNP ditetapkan per kegiatan (bukan kaku per komponen BOS), maka
-- SNP disimpan per rincian dengan default mengikuti komponen (acuan ARKAS,
-- kode 2 digit awal kegiatan = standar). Dipakai untuk cetak & rekap per-SNP.
--
-- Pemetaan default komponen BOS -> SNP (ARKAS):
--   a,e -> Pengelolaan ; b,h,i -> Sarana dan Prasarana ; c -> Proses ;
--   d -> Penilaian Pendidikan ; f -> Pendidik dan Tenaga Kependidikan ;
--   g -> Pengelolaan (06.07 langganan daya/jasa rutin) ;
--   l -> Pembiayaan (07.02 honor) ; j,k -> Kompetensi Lulusan.
--
-- Idempoten. Jalankan setelah 0133.
-- =====================================================================

alter table public.keu_anggaran_belanja add column if not exists snp text;

update public.keu_anggaran_belanja set snp = case komp
    when 'a' then 'Pengelolaan'
    when 'b' then 'Sarana dan Prasarana'
    when 'c' then 'Proses'
    when 'd' then 'Penilaian Pendidikan'
    when 'e' then 'Pengelolaan'
    when 'f' then 'Pendidik dan Tenaga Kependidikan'
    when 'g' then 'Pengelolaan'
    when 'h' then 'Sarana dan Prasarana'
    when 'i' then 'Sarana dan Prasarana'
    when 'j' then 'Kompetensi Lulusan'
    when 'k' then 'Kompetensi Lulusan'
    when 'l' then 'Pembiayaan'
    else snp end
  where snp is null and komp in ('a','b','c','d','e','f','g','h','i','j','k','l');

notify pgrst, 'reload schema';
