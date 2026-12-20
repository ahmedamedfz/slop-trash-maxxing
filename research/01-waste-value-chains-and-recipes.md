# 01 — Rantai Nilai Sampah Realistis & Matriks Pengolahan 23 Item (Grup A–E)

Dokumen ini mendefinisikan **seluruh rantai nilai (*value-chain upcycling*)** untuk **23 jenis sampah** yang terdaftar pada `src/sim/config/wasteCatalog.ts`. Seluruh angka harga mengacu pada kisaran realistis pasar rongsokan, bank sampah, dan industri daur ulang Indonesia (2025–2026) yang telah diseimbangkan untuk progresi game.

---

## 1. Prinsip Edukatif & Fisika Massa

Agar game benar-benar edukatif dan terasa nyata, setiap tahapan pemrosesan mematuhi **4 prinsip industri daur ulang**:

1. **Konservasi & Penyusutan Massa (*Mass Yield Loss*):**
   - Mencuci botol PET kotor menghilangkan label, tutup PP/HDPE, lumpur, dan sisa cairan → massa menyusut **~15%** (`10 kg` kotor → `8,5 kg` bersih), namun **harga/kg melonjak** karena kontaminan hilang.
   - Pengomposan aerobik menguapkan air dan CO₂ → `10 kg` sayur → `3,5 kg` kompos kering + `1,5 L` POC.
   - Ekstrusi pelet membuang *moisture* dan *screen filter residue* → `10 kg` flakes → `9,5 kg` pelet murni.
2. **Pemadatan / Pengemasan (*Baling & Densification*) = Akses Pasar Pengepul:**
   - Botol PET lepas (*loose*) memakan volume gerobak dan dihargai rendah di lapak kecil.
   - Setelah dicuci dan dipress di **Hydraulic Baler Press** menjadi **Bal 25 kg (*packed kiloan*)**, densitas naik drastis dan Pengepul Besar berani membayar harga baling domestik (~**Rp 9.400/kg**).
3. **Pilihan Strategis (*Sell Now vs. Refine Further*):**
   - Pemain tidak dipaksa selalu memproses sampai tahap akhir. Di setiap titik output (*Clean* → *Bale* → *Flakes* → *Pellet*), barang fisik sudah laku dijual ke **Pengepul / Offtaker** dengan *cashflow* cepat, atau diangkut lagi ke mesin berikutnya demi margin jauh lebih besar.
4. **Multi-Output & Produk Sampingan (*Byproducts*):**
   - Industri nyata menghasilkan produk sampingan bernilai: Budidaya Maggot BSF menghasilkan **Maggot Kering** + **Pupuk Kasgot (Frass)** + **Minyak BSF**; Biodigester menghasilkan **Biogas/Bio-CNG** + **Pupuk Digestate**.

---

## 2. Studi Kasus Mendalam: Rantai Nilai Plastik (Grup C)

### 2.1 Rantai Nilai Botol PET (`plastic_pet_clear` #9 & `plastic_pet_dirty` #10)

| Tahap | Mesin | Input (`MaterialId`) | Proses Realistis | Output (`MaterialId`) | Rasio Massa | Bentuk Fisik (`formFactor`) | Acuan Harga Jual (Rp/kg) | Catatan Edukatif |
| :-: | :--- | :--- | :--- | :--- | :-: | :--- | :-: | :--- |
| **0** | *(Pungut)* | Gunung Sampah | Sortir manual `[F]` | `plastic_pet_dirty` / `plastic_pet_clear` | 100% | `loose` | Rp 2.640 *(kotor, -60%)* / Rp 5.200 *(bening)* | Botol kotor berlabel & tutup ditolak pabrik langsung, hanya laku murah di lapak kecil. |
| **1** | `plastic_washer` | `plastic_pet_dirty` (atau `clear` utk sterilisasi) | Lepas label mekanis + cuci air hangat & soda kaustik ringan + bilas | `mat_pet_washed` *(Botol PET Bersih)* | **85%** *(dari kotor)* / **96%** *(dari bening)* | `crate` | **Rp 6.800/kg** | Menghapus tag `Dirty`; siap dipress kiloan atau langsung dicacah. |
| **2A** | `hydraulic_baler` | `mat_pet_washed` *(atau `plastic_pet_clear`)* | Dipadatkan hidrolik & diikat kawat menjadi bal standar **25 kg** | `mat_pet_bale` *(Bal Botol PET Kiloan)* | **100%** | `bale` (25 kg) | **Rp 9.400/kg** *(Rp 235.000/bal)* | **Titik Jual Pengepul!** Sangat efisien diangkut gerobak/pekerja; bisa dijual langsung atau dibongkar ke Shredder. |
| **2B / 3** | `plastic_shredder` | `mat_pet_washed` atau `mat_pet_bale` | Pencacahan pisau rotari + *float-sink* pemisah tutup + *friction washer* + pengering sentrifugal | `mat_pet_flakes` *(Cacahan / Serpih rPET)* | **94%** | `sack` (Jumbo Sack 50 kg) | **Rp 12.500/kg** | Serpihan bersih bebas PVC/tutup; komoditas ekspor/pabrik tekstil & botol. |
| **4** | `plastic_extruder` | `mat_pet_flakes` | Peleburan 260–280°C di *single-screw extruder*, filtrasi lelehan, pendinginan air, *pelletizer* | `prod_pet_pellets` *(Bijih Plastik / Pelet rPET)* | **95%** | `bag_25kg` (Karung 25 kg) | **Rp 16.500/kg** *(Rp 412.500/karung)* | Nilai puncak rantai mekanis! Siap masuk mesin *injection/blow molding* pabrik. |

> **Perbandingan Ekonomi Nyata (dari 100 kg Botol PET Kotor):**
> - Jual mentah kotor di Lapak Loak: `100 kg × Rp 2.640` = **Rp 264.000**
> - Cuci → Jual Bersih: `85 kg × Rp 6.800` = **Rp 578.000** (**2,2×**)
> - Cuci → Bal Kiloan → Jual Pengepul: `85 kg × Rp 9.400` = **Rp 799.000** (**3,0×**)
> - Cuci → Cacah Flakes: `79,9 kg × Rp 12.500` = **Rp 998.750** (**3,8×**)
> - Cuci → Cacah → Lebur Pelet rPET: `75,9 kg × Rp 16.500` = **Rp 1.252.350** (**4,7×**)

### 2.2 Item Plastik Lainnya (#11–#14)

- **#11 Ember / Plastik Keras HDPE (`plastic_hdpe`):**
  - *Jalur A (Reuse):* `thrift_repair` → `prod_patched_bucket` (*Ember Tambalan*, Rp 10.000/kg).
  - *Jalur B (Daur Ulang Industri):* `plastic_washer` → `mat_hdpe_washed` (90%) → `hydraulic_baler` → `mat_hdpe_bale` (**Rp 11.600/kg**) → `plastic_shredder` → `mat_hdpe_flakes` (93%, **Rp 13.500/kg**) → `plastic_extruder` → `prod_hdpe_pellets` (95%, **Rp 16.000/kg**).
- **#12 Kemasan Sachet Multilayer (`plastic_sachet`):**
  - *Mengapa tidak bisa jadi pelet murni?* Karena lapisan aluminium-foil + PP/PE menyatu (*multilayer*).
  - *Jalur A (Energi Industri):* `plastic_washer` → `mat_sachet_clean` (80%) → `rdf_thermal_press` (Mode RDF) → `prod_rdf_briquette` (*Briket RDF Semen*, 90%, **Rp 7.800/kg**).
  - *Jalur B (Konstruksi):* `mat_sachet_clean` → `rdf_thermal_press` (Mode Paving) → `prod_plastic_paving` (*Paving Block Plastik*, 95%, **Rp 11.200/kg**).
- **#13 Styrofoam / EPS (`plastic_styrofoam`):**
  - Tag `Toxic` jika dibakar suhu rendah → wajib pakai `styrofoam_densifier` (kompaksi termal non-bakar / pelarutan terkontrol) → `prod_ps_ingot` (*Ingot Polistirena / Lem Industri & Campuran Batako Ringan*, 92%, **Rp 11.500/kg**).
- **#14 Ban Bekas / Karet (`plastic_tire`):**
  - *Jalur A:* `thrift_repair` → `prod_tire_planter` (*Pot & Furnitur Taman*, 95%, **Rp 7.800/kg**).
  - *Jalur B:* `heavy_crusher` → `prod_rubber_crumb` (*Cacahan Aspal Karet / Crumb Rubber*, 85% + 10% `mat_steel_wire` kawat baja sampingan!, **Rp 10.500/kg**).

---

## 3. Studi Kasus Mendalam: Rantai Nilai Organik & Biofuel (Grup A)

Sampah organik menyumbang **~45–50%** komposisi TPST Bantar Gebang. Game mengajarkan bahwa organik bukan "sampah tak laku loak", melainkan bahan baku **pupuk, protein pakan, hingga energi biofuel**.

### 3.1 Sisa Sayur & Buah (`organic_veg` #1) — 3 Jalur Pengolahan

| Jalur | Rantai Mesin | Output Utama & Sampingan | Rasio Massa (dari 100 kg) | Harga Jual (Rp/kg atau unit) | Edukasi Proses |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Jalur A: Kompos Biasa (Cepat, Modal Kecil)** | `organic_shredder` → `rotary_composter` → *(Ayak)* | 1. `prod_basic_compost` *(Pupuk Kompos Curah)*<br>2. `prod_poc_liquid` *(Pupuk Organik Cair / POC)* | 35 kg Kompos + 15 kg POC | Kompos **Rp 3.500/kg**<br>POC **Rp 6.500/kg**<br>*(Total ~Rp 220.000 / 100 kg)* | Pencacahan memperluas luas permukaan mikroba aerob; pembalikan drum mempercepat matang dari 60 hari jadi 14 hari (skala game: 6 dtk). |
| **Jalur B: Biokonversi Maggot BSF (Margin Menengah-Tinggi)** | `organic_shredder` *(bubur pakan)* → `bsf_biopond` → `bsf_processor` *(Oven + Screw Press)* | 1. `prod_dried_maggot` *(Maggot BSF Kering)*<br>2. `prod_kasgot` *(Pupuk Kasgot / Frass)*<br>3. `mat_bsf_oil` *(Minyak Larva BSF — bahan baku Biodiesel!)* | 12 kg Maggot + 25 kg Kasgot + 4 kg Minyak BSF | Maggot **Rp 22.000/kg**<br>Kasgot **Rp 4.500/kg**<br>Minyak BSF **Rp 18.000/kg**<br>*(Total ~Rp 448.500 / 100 kg)* | Larva *Black Soldier Fly* melahap sampah organik 3–4× lebih cepat dari kompos biasa; *screw press* memisahkan protein (tepung/maggot) dan lemak (minyak BSF). |
| **Jalur C: Biofuel & Bioenergi (Tier 2.5–3, Nilai Tertinggi)** | **C1 (Biogas/Bio-CNG):** `organic_shredder` *(Slurry Mixer)* → `anaerobic_biodigester` *(Dome + Scrubber H₂S/CO₂)*<br>**C2 (Biodiesel):** `mat_bsf_oil` → `biofuel_reactor` *(Transesterifikasi)* | **C1:** `prod_biocng` *(Tabung Bio-CNG / Biogas Murni)* + `prod_digestate` *(Pupuk Lumpur Digestate)*<br>**C2:** `prod_biodiesel` *(Biodiesel B100 Drum)* + `prod_glycerol` *(Gliserol Industri)* | **C1:** 18 kg eq. Bio-CNG + 40 kg Digestate<br>**C2:** dari 4 kg Minyak BSF → 3,6 kg Biodiesel | Bio-CNG **Rp 24.000/kg eq.**<br>Digestate **Rp 3.200/kg**<br>Biodiesel **Rp 32.000/kg**<br>*(C1 Total ~Rp 560.000 / 100 kg; C2 menambah nilai minyak BSF +75%!)* | Fermentasi anaerobik (tanpa oksigen) menangkap gas metana (CH₄) yang di TPA biasanya mencemari atmosfer, memurnikannya via *H₂S scrubber* menjadi bahan bakar gas; lemak BSF direaksikan menjadi Biodiesel. |

### 3.2 Item Organik & Kayu Lainnya (#2–#4)

- **#2 Tulang & Cangkang Keras (`organic_bone`):**
  - `heavy_crusher` → `prod_bone_meal` (*Tepung Tulang Kalsium*, 88%, **Rp 11.000/kg**).
- **#3 Daun Kering & Ranting (`organic_leaves`):**
  - *Jalur A:* `rotary_composter` → `prod_carbon_compost` (*Kompos Kaya Karbon*, 45%, **Rp 3.800/kg**).
  - *Jalur B (Biofuel Padat):* `organic_shredder` → `biomass_briquette_press` → `prod_biomass_briquette` (*Briket Biomassa / Bio-Char*, 65%, **Rp 7.200/kg**).
- **#4 Kayu Palet / Furnitur Rusak (`organic_wood`):**
  - *Jalur A:* `thrift_repair` → `prod_repaired_furniture` (*Mebel Kayu Rekondisi*, 90%, **Rp 9.500/kg**).
  - *Jalur B (Biofuel Padat):* `heavy_crusher` → `mat_sawdust` (*Serbuk Kayu*, 92%, Rp 4.800/kg) → `biomass_briquette_press` → `prod_wood_pellets` (*Wood Pellet Biofuel*, 88%, **Rp 8.800/kg**).

---

## 4. Matriks Lengkap Grup B (Kertas & Tekstil), Grup D (Logam & Kaca), & Grup E (B3 & E-Waste)

Semua 13 item sisanya dipetakan di bawah ini sehingga **23 dari 23 item** terkelola 100%:

### 4.1 Grup B: Kertas & Tekstil (#5–#8)

| # | Item (`id`) | Jalur Pengolahan Bertingkat | Output & Bentuk Fisik | Rasio Massa | Acuan Harga Jual |
| :-: | :--- | :--- | :--- | :-: | :--- |
| 5 | `paper_cardboard` *(Kardus Kering)* | **A:** `hydraulic_baler` → Bal Kardus (Pengepul)<br>**B:** `paper_pulper` → Pulp Kertas Daur Ulang<br>**C:** `rotary_composter` → Kompos Coklat | `mat_cardboard_bale` (`bale`)<br>`prod_paper_pulp` (`bale`)<br>`prod_brown_compost` (`sack`) | 100%<br>85%<br>55% | Rp 4.200/kg<br>Rp 8.200/kg<br>Rp 4.500/kg |
| 6 | `paper_dirty` *(Kertas Bungkus Nasi)* | **A:** `rotary_composter` → Kompos Kertas<br>**B:** `rdf_thermal_press` → Pelet RDF Kertas | `prod_paper_compost` (`sack`)<br>`prod_paper_rdf` (`sack`) | 50%<br>75% | Rp 3.200/kg<br>Rp 5.800/kg |
| 7 | `textile_clothes` *(Pakaian Bekas Layak)* | **Wajib Cuci utk Puncak:** `textile_washer` → `mat_clean_clothes` (95%, Rp 6.300/kg) → `thrift_repair` → **Baju Thrift Curated** *(bisa juga langsung Thrift tanpa cuci dengan penalti -45%)* | `prod_thrift_fashion` (`pallet`) | 90% | **Rp 18.500/kg** *(jika dicuci)* / Rp 10.200/kg *(tanpa cuci)* |
| 8 | `textile_scrap` *(Kain Perca / Sepatu Rusak)* | **A:** `thrift_repair` → Keset & Kain Majun Industri<br>**B:** `rdf_thermal_press` → Bahan Bakar RDF Tekstil | `prod_woven_mat` (`bale`)<br>`prod_textile_rdf` (`bale`) | 85%<br>90% | Rp 6.500/kg<br>Rp 5.400/kg |

### 4.2 Grup D: Logam & Kaca (#15–#19)

| # | Item (`id`) | Jalur Pengolahan Bertingkat | Output & Bentuk Fisik | Rasio Massa | Acuan Harga Jual |
| :-: | :--- | :--- | :--- | :-: | :--- |
| 15 | `metal_aluminum` *(Kaleng Aluminium)* | **Tahap 1:** `hydraulic_baler` → `mat_alu_bale` (*Bal Kaleng Aluminium*, 100%, **Rp 15.500/kg**)<br>**Tahap 2:** `induction_smelter` → `prod_alu_ingot` (*Ingot Aluminium Murni*, 92%) | `mat_alu_bale` (`bale`)<br>`prod_alu_ingot` (`ingot`) | 100%<br>92% | Rp 15.500/kg<br>**Rp 31.000/kg** |
| 16 | `metal_iron` *(Besi Tua / Paku Karatan)* | **Tahap 1:** `heavy_crusher` → `mat_iron_shred` (*Serpihan Besi Padat*, 96%, **Rp 9.500/kg**)<br>**Tahap 2:** `induction_smelter` → `prod_steel_ingot` (*Ingot Baja*, 90%) | `mat_iron_shred` (`crate`)<br>`prod_steel_ingot` (`ingot`) | 96%<br>90% | Rp 9.500/kg<br>**Rp 24.000/kg** |
| 17 | `metal_aerosol` *(Kaleng Cat / Aerosol)* | **Wajib Netralisasi:** `hazmat_neutralizer` *(Depressurize & buang propelan/cat B3)* → `mat_neutral_tin` (80%, Rp 10.500/kg) → `induction_smelter` → `prod_tin_ingot` (92%) | `mat_neutral_tin` (`crate`)<br>`prod_tin_ingot` (`ingot`) | 80%<br>74% total | Rp 10.500/kg<br>**Rp 21.000/kg** |
| 18 | `glass_bottle` *(Botol Kaca Utuh)* | `glass_sterilizer` *(Cuci suhu tinggi & inspeksi retak)* → `prod_refill_bottle` (*Botol Kaca Isi Ulang*) | `prod_refill_bottle` (`crate`) | 95% | **Rp 14.000/kg** |
| 19 | `glass_shards` *(Pecahan Kaca / Beling)* | `heavy_crusher` *(Jaw Crusher + Trommel Sieve)* → `prod_glass_cullet` (*Cullet Kaca / Bahan Fiberglass*) | `prod_glass_cullet` (`sack`) | 96% | **Rp 18.500/kg** |

### 4.3 Grup E: B3, Elektronik & Residu Berat (#20–#23) — *Kini 100% Terkelola!*

> **Catatan Audit Codebase:** Pada `src/sim/config/wasteCatalog.ts` saat ini, `#20 hazmat_battery`, `#21 hazmat_neon`, dan `#23 hazmat_medical` memiliki `recipes: []`. Tabel di bawah melengkapi seluruh celah tersebut dan mengaitkannya langsung dengan **Skor Lingkungan (`environmentScore`)**.

| # | Item (`id`) | Risiko Lingkungan Jika Dibiarkan | Jalur Pengolahan Bertingkat | Output & Bentuk Fisik | Rasio Massa | Acuan Harga / Manfaat |
| :-: | :--- | :--- | :--- | :--- | :-: | :--- |
| 20 | `hazmat_battery` *(Baterai Bekas)* | Bocor logam berat (Pb, Cd, Li) → turunkan `environmentScore` | `hazmat_neutralizer` *(Discharge & Shredding Aman)* → `mat_black_mass` (70%, Rp 28.000/kg) → `ewaste_extractor` *(Hidrometalurgi)* → **Konsentrat Litium & Seng** | `prod_lithium_zinc` (`drum`) | 55% total | **Rp 68.000/kg** + pulihkan `+2` Skor Lingkungan |
| 21 | `hazmat_neon` *(Lampu Neon / Bohlam)* | Uap merkuri (Hg) beracun & beling `Sharp` | `hazmat_neutralizer` *(Vacuum Mercury Capture)* → memisahkan `prod_glass_cullet` (75%) + `prod_rare_phosphor` *(Serbuk Fosfor / Logam Langka Netral)* (15%) | `prod_rare_phosphor` (`drum`) + `prod_glass_cullet` (`sack`) | 75% + 15% | Fosfor **Rp 52.000/kg** + Cullet Rp 18.500/kg + `+2` Skor Lingkungan |
| 22 | `hazmat_ewaste` *(HP / Elektronik Rusak)* | Timbal/BFR beracun, namun kaya emas & tembaga | **Jalur A (Reuse):** `thrift_repair` → `prod_refurbished_elec` (*Elektronik Servisan*, 85%, **Rp 115.000/kg**)<br>**Jalur B (Urban Mining):** `ewaste_extractor` *(Bongkar PCB & Pemisahan Logam Mulia)* → `prod_gold_copper_conc` (20%, **Rp 380.000/kg**) + `mat_hdpe_flakes` casing (45%) | `prod_refurbished_elec` (`pallet`)<br>`prod_gold_copper_conc` (`drum`) | 85%<br>20% + 45% | **Tertinggi di game!** Mengajarkan konsep *Urban Mining*. |
| 23 | `hazmat_medical` *(Popok / Residu Medis)* | Patogen & plastik penyerap non-daur ulang | `rotary_incinerator` *(Pembakaran 1.000°C+ dengan Flue Gas Scrubber)* → `prod_inert_ash` (*Abu Netral / Bahan Batako*) + **Energi Listrik (kWh / Kredit Energi PLTSa)** | `prod_inert_ash` (`sack`) + `energy_credit` | 15% abu + energi | Abu **Rp 3.500/kg** + **Subsidi Retribusi Pemda Rp 8.000/kg** + `+3` Skor Lingkungan (mencegah denda B3!). |

---

## 5. Ringkasan Cakupan Verifikasi

- **Total Raw Waste Items:** `23 / 23` (100% memiliki minimal 1 jalur mesin; 15 item memiliki 2–3 cabang pilihan strategis).
- **Total Intermediate Materials (`mat_*`):** `13` jenis material antara yang dapat dipindah secara fisik antar-mesin atau dijual ke Pengepul.
- **Total Final Commodities (`prod_*`):** `31` produk jadi dengan nilai jual dan edukasi industri nyata Indonesia.
- **Zero Dead-End Waste:** Tidak ada satu pun sampah di TPA Bantar Gebang yang tidak memiliki solusi pemrosesan atau netralisasi.
