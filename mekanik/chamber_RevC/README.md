# Wadah Cairan (Chamber) Revisi C

Wadah cairan (*reservoir*) untuk simulator sirkuit hemodialisis. Wadah ini menampung larutan gliserin-air 40 % volume sebagai pengganti darah, yang kemudian dialirkan oleh pompa peristaltik melalui selang *arterial* dan *venous*.

> Wadah ini adalah reservoir simulasi, bukan model anatomi.

## Spesifikasi

| Bagian | Ukuran |
|---|---|
| Dimensi luar | 174 × 174 × 180 mm (pelat), kotak dinding 150 × 150 mm |
| Dinding | 4 panel akrilik (PMMA) tebal 5 mm, tinggi 156 mm, dilem pelarut menjadi kotak |
| Pelat atas dan bawah | Akrilik 174 × 174 × 10 mm |
| Gasket | Silikon 2 mm (luar 150 × 150, dalam 140 × 140) di antara dinding dan tiap pelat |
| Pengikat | 4 batang ulir M4 × 190 mm dengan mur dan ring, lubang Ø4,5 mm, 6 mm dari tepi pelat, di luar kotak dinding sehingga tidak terkena cairan |
| Ruang dalam | 140 × 140 × 160 mm = 3,14 L |
| Volume kerja | 2,0–2,5 L (maksimum 2,5 L) |

## Port

Port pada pelat atas berada pada satu garis (potongan A-A) dengan jarak 25 mm.

| Port | Lokasi | Keterangan |
|---|---|---|
| INLET | Pelat atas | Pipa celup, ujung 70 mm di atas dasar sehingga terendam pada volume kerja. Ada lubang anti-sifon Ø2 mm, 15 mm di bawah pelat atas. |
| OUTLET TOP | Pelat atas | Pipa celup, ujung 15 mm di atas dasar |
| OUTLET BOTTOM | Tengah pelat bawah | Saluran pembuangan, rata dengan lantai dalam |
| FILL | Pelat atas | Lubang Ø22 mm dengan tutup ulir Ø28 × 8 mm dan O-ring |
| VENT | Pelat atas | Lubang Ø8 mm, disarankan memakai filter udara hidrofobik 0,2 µm. Biarkan terbuka saat mengisi atau menguras. |

Lubang port Ø8 mm adalah ukuran acuan. Diameter selang Ø6/Ø4 mm masih asumsi, jadi sesuaikan dengan *fitting* yang dipakai dan rapatkan dengan O-ring, epoksi, atau *bulkhead fitting*.

Perubahan pada revisi C: ditambah saluran pembuangan bawah, port pengisian bertutup, dan ventilasi udara.

## Isi folder

| Folder / file | Isi |
|---|---|
| `2D/chamber_detail_revC_A3.pdf` | Gambar kerja A3 (skala 1:2, proyeksi sudut ketiga) beserta catatan umum |
| `2D/chamber_150x150x180_detail_revC.dxf` | Gambar 2D dalam format DXF untuk CAD atau pemotongan |
| `3D/chamber_assembly.stl`, `.obj` | Model 3D rakitan lengkap |
| `3D/per_bagian/` | Model 3D per komponen: `wall_box`, `top_plate`, `bottom_plate`, `gasket_top`, `gasket_bottom`, `rod_1–4`, `nut_top_1–4`, `nut_bottom_1–4`, `tube_inlet`, `tube_outlet_top`, `tube_outlet_bottom`, `tube_vent`, `fill_cap`, `fill_plug` |
| `preview/` | Gambar pratinjau 3D (atas dan depan) dan 2D |

Semua ukuran dalam milimeter. Gambar ini adalah acuan pembuatan, jadi cocokkan ukurannya dengan *fitting* yang benar-benar dipakai sebelum memotong.
