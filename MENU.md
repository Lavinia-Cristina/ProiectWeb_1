# Meniu Oficial — Restaurant Kon Tiki

> Transcriere automată din sursele autoritare ale proiectului: [`src/db/seed.js`](src/db/seed.js) și [`src/services/allergenService.js`](src/services/allergenService.js).
> Total preparate: **100** · Categorii: **14** · Ingrediente urmărite în stoc: **21** · Opțiuni Extra: **7** · Grupe alergeni: **15**.

## Cuprins categorii
- [Ciorbe](#ciorbe) (8 preparate)
- [Preparate Pui](#preparate-pui) (6 preparate)
- [Preparate Vită](#preparate-vita) (6 preparate)
- [Preparate Porc](#preparate-porc) (10 preparate)
- [Alte Preparate](#alte-preparate) (6 preparate)
- [Pește](#peste) (3 preparate)
- [Oaie](#oaie) (2 preparate)
- [Garnituri](#garnituri) (12 preparate)
- [Salate](#salate) (9 preparate)
- [Desert](#desert) (7 preparate)
- [Băuturi Răcoritoare](#bauturi-racoritoare) (9 preparate)
- [Bere](#bere) (8 preparate)
- [Vin & Cafea](#vin-cafea) (7 preparate)
- [Diverse & Extra](#diverse-extra) (7 preparate)
- [Opțiuni Extra](#optiuni-extra)
- [Inventar Ingrediente (Stoc Inițial Seed)](#inventar-ingrediente-stoc-initial-seed)
- [Lista Oficială a Alergenilor (CE 2000-13 / H.G. 751/2008)](#lista-oficiala-a-alergenilor-ce-2000-13--hg-7512008)

## Ciorbe

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `ciorba_burta` | Ciorbă de burtă | 100/300g | 24.00 | Burtă de vită (`burta_vita`: 1 porție), Smântână (`smantana`: 1 cupă), Pâine / coșuleț (`paine`: 1 coșuleț) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)), 9 (Țelină), 15 (Produs congelat/refrigerat) |
| `ciorba_porc_ardeleneasca` | Ciorbă de porc ardelenească | 40/360g | 18.00 | Carne de porc (`carne_porc`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)), 15 (Produs congelat/refrigerat) |
| `ciorba_perisoare` | Ciorbă de perișoare a la Grec | 60/340g | 18.00 | Carne de porc (`carne_porc`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)), 9 (Țelină), 15 (Produs congelat/refrigerat) |
| `ciorba_vacuta` | Ciorbă țărănească de văcuță | 40/360g | 18.00 | Carne de vită / mânzat (`carne_vita`: 1 porție), Mix legume (`mix_legume`: 1 porție), Pâine / coșuleț (`paine`: 1 coșuleț) | 9 (Țelină), 15 (Produs congelat/refrigerat) |
| `ciorba_legume` | Ciorbă țărănească de legume | 400g | 14.00 | Mix legume (`mix_legume`: 1 porție) | 9 (Țelină), 15 (Produs congelat/refrigerat) |
| `ciorba_pui` | Ciorbă țărănească de pui | 40/360g | 18.00 | Carne de pui (`carne_pui`: 1 porție) | 9 (Țelină), 15 (Produs congelat/refrigerat) |
| `ciorba_fasole_costita` | Ciorbă de fasole cu costiță | 40/360g | 18.00 | Fasole boabe (`fasole`: 1 porție) | 6 (Soia), 7 (Lactoză (lapte)), 15 (Produs congelat/refrigerat) |
| `ciorba_fasole` | Ciorbă de fasole | 400g | 14.00 | Fasole boabe (`fasole`: 1 porție) | 9 (Țelină) |

## Preparate Pui

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `piept_pui_gratar` | Piept de pui la grătar | 90 g | 25.00 | Carne de pui (`carne_pui`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `pulpa_dezosata_gratar` | Pulpă dezosată la grătar | 140 g | 25.00 | Carne de pui (`carne_pui`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `snitel_pane_pui` | Șnițel pane (carne de pui, ou, făină, pesmet) | 140 g | 30.00 | Carne de pui (`carne_pui`: 1 porție) | 1 (Gluten), 3 (Ouă), 15 (Produs congelat/refrigerat) |
| `snitel_parizian_pui` | Șnițel parizian (carne de pui, ou, făină) | 140 g | 30.00 | Carne de pui (`carne_pui`: 1 porție) | 1 (Gluten), 3 (Ouă), 15 (Produs congelat/refrigerat) |
| `ficatei_pui` | Ficăței de pui | 100 g | 25.00 | Carne de pui (`carne_pui`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `crispy_pui` | Crispy de pui | 140 g | 35.00 | Carne de pui (`carne_pui`: 1 porție) | 1 (Gluten), 3 (Ouă), 15 (Produs congelat/refrigerat) |

## Preparate Vită

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `muschi_vita_gratar` | Mușchi de vită la grătar | 100 g | 35.00 | Carne de vită / mânzat (`carne_vita`: 1 porție) | 7 (Lactoză (lapte)), 15 (Produs congelat/refrigerat) |
| `muschi_ciobanesc` | Mușchi ciobănesc | 250 g | 55.00 | Carne de vită / mânzat (`carne_vita`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)), 15 (Produs congelat/refrigerat) |
| `creier_pane` | Creier pane (creier, făină, ou, pesmet) | 140 g | 25.00 | Făină / pesmet (`faina_pesmet`: 1 porție) | 1 (Gluten), 3 (Ouă), 15 (Produs congelat/refrigerat) |
| `creier_ou_ceapa` | Creier cu ou și ceapă | 140 g | 25.00 | Ouă proaspete (`oua`: 1 porție) | 3 (Ouă), 15 (Produs congelat/refrigerat) |
| `fudulii_manzat_gratar` | Fudulii de mânzat la grătar | 150 g | 30.00 | Carne de vită / mânzat (`carne_vita`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `gulas` | Gulaș | 300 g | 30.00 | Carne de vită / mânzat (`carne_vita`: 1 porție) | 1 (Gluten), 3 (Ouă), 9 (Țelină), 15 (Produs congelat/refrigerat) |

## Preparate Porc

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `cotlet_gratar` | Cotlet la grătar | 90 g | 25.00 | Carne de porc (`carne_porc`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `ceafa_gratar` | Ceafă la grătar | 90 g | 25.00 | Carne de porc (`carne_porc`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `ceafa_afumata_gratar` | Ceafă afumată la grătar | 140 g | 25.00 | Carne de porc (`carne_porc`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `snitel_pane_porc` | Șnițel pane (carne de porc, ou, făină, pesmet) | 120 g | 30.00 | Carne de porc (`carne_porc`: 1 porție) | 1 (Gluten), 3 (Ouă), 15 (Produs congelat/refrigerat) |
| `cordon_bleu` | Cordon Bleu (porc, șuncă, cașcaval, ou, făină, pesmet) | 150 g | 32.00 | Carne de porc (`carne_porc`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)), 15 (Produs congelat/refrigerat) |
| `muschi_sibian` | Mușchi sibian (porc, șuncă, cașcaval, ciuperci) | 200 g | 37.00 | Carne de porc (`carne_porc`: 1 porție) | 1 (Gluten), 7 (Lactoză (lapte)), 15 (Produs congelat/refrigerat) |
| `ficat_porc` | Ficat de porc | 105 g | 25.00 | Carne de porc (`carne_porc`: 1 porție) | 1 (Gluten), 15 (Produs congelat/refrigerat) |
| `ciolan_dezosat` | Ciolan dezosat cu mămăliguță | 400 g | 36.00 | Carne de porc (`carne_porc`: 1 porție) | 1 (Gluten), 6 (Soia), 7 (Lactoză (lapte)), 9 (Țelină), 10 (Muștar), 12 (Sulfiți), 15 (Produs congelat/refrigerat) |
| `tochitura_mamaliguta` | Tochitură cu mămăliguță (porc, cârnat, brânză, mămăligă, ou) | 200 g | 36.00 | Carne de porc (`carne_porc`: 1 porție) | 3 (Ouă), 7 (Lactoză (lapte)), 12 (Sulfiți), 15 (Produs congelat/refrigerat) |
| `carnat_subtire` | Cârnat subțire | 100 g | 25.00 | Carne de porc (`carne_porc`: 1 porție) | 15 (Produs congelat/refrigerat) |

## Alte Preparate

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `cascaval_pane` | Cașcaval pane (cașcaval, făină, ou, pesmet) | 100g | 20.00 | Brânză / telemea / cașcaval (`branza`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)) |
| `mititei` | Mititei (1 bucată) | 50g | 7.00 | Pastă mici (`mititei_carne`: 1 porție) | 1 (Gluten), 15 (Produs congelat/refrigerat) |
| `crenvursti` | Crenvurști | 100g | 10.00 | Carne de porc (`carne_porc`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `mamaliguta_branza_smantana` | Mămăliguță cu brânză și smântână | 150/100/80g | 22.00 | Brânză / telemea / cașcaval (`branza`: 1 porție) | 7 (Lactoză (lapte)) |
| `gustare_calda` | Gustare caldă (șnițel pui, cașcaval pane, ficăței pui, creier, cârnat, mititei) | 60/50/50/70/70/50g | 65.00 | Carne de porc (`carne_porc`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)), 15 (Produs congelat/refrigerat) |
| `sarmale_costita` | Sarmale cu costiță și mămăliguță | 400g | 35.00 | Carne de porc (`carne_porc`: 1 porție) | 15 (Produs congelat/refrigerat) |

## Pește

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `salau_parizian` | Șalău parizian | 150g | 35.00 | Șalău proaspăt (`peste_salau`: 1 porție) | 1 (Gluten), 3 (Ouă), 4 (Pește), 15 (Produs congelat/refrigerat) |
| `salau_fulgi` | Șalău în fulgi | 150g | 40.00 | Șalău proaspăt (`peste_salau`: 1 porție) | 1 (Gluten), 3 (Ouă), 4 (Pește), 15 (Produs congelat/refrigerat) |
| `pastrav_gratar` | Păstrăv la grătar | 200 g | 40.00 | Păstrăv proaspăt (`peste_pastrav`: 1 porție) | 1 (Gluten), 4 (Pește), 7 (Lactoză (lapte)), 15 (Produs congelat/refrigerat) |

## Oaie

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `pastrama_oaie` | Pastramă de oaie | 200 g | 35.00 | Carne de oaie / pastramă (`carne_oaie`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `virsli` | Virșli | 100 g | 25.00 | Carne de oaie / pastramă (`carne_oaie`: 1 porție) | 15 (Produs congelat/refrigerat) |

## Garnituri

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `cartofi_prajiti_orez` | Cartofi prăjiți și pilaf de orez | 100/50g | 10.00 | Cartofi (`cartofi`: 1 porție) | 9 (Țelină), 15 (Produs congelat/refrigerat) |
| `cartofi_natur` | Cartofi natur | 150g | 10.00 | Cartofi (`cartofi`: 1 porție) | Fără alergeni declarați |
| `cartofi_ceapa` | Cartofi cu ceapă | 150g | 10.00 | Cartofi (`cartofi`: 1 porție) | 9 (Țelină), 15 (Produs congelat/refrigerat) |
| `cartofi_taranesti` | Cartofi țărănești (cartofi, ceapă, costiță) | 150g | 12.00 | Cartofi (`cartofi`: 1 porție) | 6 (Soia), 7 (Lactoză (lapte)), 15 (Produs congelat/refrigerat) |
| `legume_gratar` | Legume la grătar | 300g | 16.00 | Mix legume (`mix_legume`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `piure_cartofi` | Piure de cartofi | 150g | 12.00 | Cartofi (`cartofi`: 1 porție) | 7 (Lactoză (lapte)) |
| `legume_mexicane` | Legume mexicane | 150g | 12.00 | Mix legume (`mix_legume`: 1 porție) | 15 (Produs congelat/refrigerat) |
| `ciuperci_sote` | Ciuperci sote | 150g | 15.00 | Mix legume (`mix_legume`: 1 porție) | 9 (Țelină) |
| `iahnie_fasole` | Iahnie de fasole | 200g | 15.00 | Fasole boabe (`fasole`: 1 porție) | Fără alergeni declarați |
| `varza_calita` | Varză călită | 200g | 15.00 | Mix legume (`mix_legume`: 1 porție) | Fără alergeni declarați |
| `garnitura_post` | Garnitură de post | 300g | 25.00 | Mix legume (`mix_legume`: 1 porție) | 7 (Lactoză (lapte)), 9 (Țelină), 15 (Produs congelat/refrigerat) |
| `cartofi_branza` | Cartofi cu brânză rasă | 150g | 16.00 | Cartofi (`cartofi`: 1 porție), Brânză / telemea / cașcaval (`branza`: 1 porție) | 7 (Lactoză (lapte)) |

## Salate

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `salata_gogosari` | Salată de gogoșari | 200g | 8.00 | Mix legume (`mix_legume`: 1 porție) | 9 (Țelină) |
| `salata_varza` | Salată de varză | 200g | 8.00 | Mix legume (`mix_legume`: 1 porție) | Fără alergeni declarați |
| `salata_castraveti` | Salată de castraveți | 200g | 8.00 | Mix legume (`mix_legume`: 1 porție) | 9 (Țelină) |
| `salata_rosii` | Salată de roșii | 200g | 8.00 | Mix legume (`mix_legume`: 1 porție) | Fără alergeni declarați |
| `salata_asortata_verde` | Salată asortată verde (roșii, castraveți, varză, ceapă) | 200g | 8.00 | Mix legume (`mix_legume`: 1 porție) | Fără alergeni declarați |
| `salata_gogonele` | Salată de gogonele | 200g | 8.00 | Mix legume (`mix_legume`: 1 porție) | 9 (Țelină) |
| `salata_gogosari_conopida` | Salată de gogoșari cu conopidă | 200g | 8.00 | Mix legume (`mix_legume`: 1 porție) | 9 (Țelină) |
| `salata_asortata_muraturi` | Salată asortată de murături | 200g | 8.00 | Mix legume (`mix_legume`: 1 porție) | 9 (Țelină) |
| `salata_ardei_copt` | Salată de ardei copt | 200g | 8.00 | Mix legume (`mix_legume`: 1 porție) | Fără alergeni declarați |

## Desert

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `clatite_gem` | Clătite cu gem | 120g | 15.00 | Ingrediente deserturi (`desert_ingrediente`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)) |
| `clatite_finetti` | Clătite cu Finetti | 120g | 15.00 | Ingrediente deserturi (`desert_ingrediente`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)), 8 (Nuci / Alune) |
| `clatite_cascaval` | Clătite cu cașcaval | 120g | 20.00 | Ingrediente deserturi (`desert_ingrediente`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)) |
| `clatite_branza` | Clătite cu brânză | 120g | 20.00 | Ingrediente deserturi (`desert_ingrediente`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)) |
| `tiramisu` | Tiramisu | 200g | 20.00 | Ingrediente deserturi (`desert_ingrediente`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)) |
| `papanasi` | Papanași | 200g | 20.00 | Ingrediente deserturi (`desert_ingrediente`: 1 porție) | 1 (Gluten), 3 (Ouă), 7 (Lactoză (lapte)) |
| `inghetata` | Înghețată | 150g | 15.00 | Ingrediente deserturi (`desert_ingrediente`: 1 porție) | 7 (Lactoză (lapte)) |

## Băuturi Răcoritoare

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `apa_plata_500` | Apă minerală plată (PET) | 500ml | 7.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `apa_carbogazoasa_500` | Apă minerală carbogazoasă (PET) | 500ml | 7.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `apa_carbogazoasa_sticla_500` | Apă minerală carbogazoasă (Sticlă) | 500ml | 6.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `apa_carbogazoasa_sticla_1l` | Apă minerală carbogazoasă (Sticlă) | 1L | 11.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `coca_cola_500` | Coca-Cola | 500ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `coca_cola_zero_500` | Coca-Cola Zero | 500ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `fanta_500` | Fanta | 500ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `sprite_500` | Sprite | 500ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `limonada_500` | Limonadă | 500ml | 16.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |

## Bere

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `bere_stella_500` | Stella Artois | 500ml | 14.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 1 (Gluten) |
| `bere_stella_na_330` | Stella Artois Fără Alcool | 330ml | 14.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 1 (Gluten) |
| `bere_becks_500` | Beck's | 500ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 1 (Gluten) |
| `bere_staropramen_500` | Staropramen | 500ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 1 (Gluten) |
| `bere_tuborg_500` | Tuborg | 500ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 1 (Gluten) |
| `bere_timisoreana_500` | Timișoreana | 500ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 1 (Gluten) |
| `bere_ursus_500` | Ursus | 500ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 1 (Gluten) |
| `bere_corona_330` | Corona | 330ml | 22.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 1 (Gluten) |

## Vin & Cafea

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `vinul_casei_1l` | Vinul Casei | 1L | 35.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 12 (Sulfiți) |
| `vin_sauvignon_jidvei` | Sauvignon Blanche Jidvei | 750ml | 45.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 12 (Sulfiți) |
| `cafea_expresso` | Cafea Expresso | 75ml | 8.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `cafea_filtru` | Cafea la Filtru | 100ml | 7.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `cappuccino` | Capucino (Plic) | 150ml | 6.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 7 (Lactoză (lapte)) |
| `ceai` | Ceai cald | 150ml | 6.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | Fără alergeni declarați |
| `latte_macchiato` | Latte Machiatto | 150ml | 12.00 | Băuturi răcoritoare / bere / vin (`bauturi_generice`: 1 porție) | 7 (Lactoză (lapte)) |

## Diverse & Extra

| ID | Preparat | Gramaj / Volum | Preț (LEI) | Ingrediente rețetă | Alergeni |
|---|---|---|---:|---|---|
| `diverse_smantana` | Smântână | 100g | 4.00 | Smântână (`smantana`: 1 porție) | 7 (Lactoză (lapte)) |
| `diverse_ardei_murati` | Ardei murați | 2 buc. | 3.00 | Ardei proaspeți / murați (`ardei_iute`: 1 porție) | Fără alergeni declarați |
| `diverse_ardei_verzi` | Ardei verzi | 2 buc. | 3.00 | Ardei proaspeți / murați (`ardei_iute`: 1 porție) | Fără alergeni declarați |
| `diverse_mujdei` | Mujdei cu usturoi | 20g | 2.00 | Usturoi / mujdei (`usturoi_otet`: 1 porție) | Fără alergeni declarați |
| `diverse_paine` | Pâine | 1 felie | 0.40 | Pâine / coșuleț (`paine`: 1 porție) | 1 (Gluten) |
| `diverse_ceapa_rosie` | Ceapă roșie | 50g | 3.00 | Mix legume (`mix_legume`: 1 porție) | Fără alergeni declarați |
| `diverse_branza` | Brânză suplimentară | 50g | 5.00 | Brânză / telemea / cașcaval (`branza`: 1 porție) | 7 (Lactoză (lapte)) |

## Opțiuni Extra

| ID | Opțiune Extra | Preț (LEI) | Ingredient consumat din stoc | Cantitate scăzută |
|---|---|---:|---|---|
| `extra_smantana` | Smântână (100g) | 4.00 | Smântână (`smantana`) | 1 cupă |
| `extra_paine` | Pâine (1 felie) | 0.40 | Pâine / coșuleț (`paine`) | 1 coșuleț |
| `extra_mujdei` | Mujdei cu usturoi (20g) | 2.00 | Usturoi / mujdei (`usturoi_otet`) | 1 cupă |
| `extra_ceapa_rosie` | Ceapă roșie (50g) | 3.00 | Mix legume (`mix_legume`) | 1 porție |
| `extra_ardei_murati` | Ardei murați (2 buc.) | 3.00 | Ardei proaspeți / murați (`ardei_iute`) | 2 bucată |
| `extra_ardei_verzi` | Ardei verzi (2 buc.) | 3.00 | Ardei proaspeți / murați (`ardei_iute`) | 2 bucată |
| `extra_branza` | Brânză suplimentară | 5.00 | Brânză / telemea / cașcaval (`branza`) | 1 porție |

## Inventar Ingrediente (Stoc Inițial Seed)

| ID | Ingredient | Unitate de măsură | Stoc inițial | Prag minim alertă |
|---|---|---|---:|---:|
| `burta_vita` | Burtă de vită | porție | 60 | 10 |
| `carne_porc` | Carne de porc | porție | 80 | 10 |
| `carne_vita` | Carne de vită / mânzat | porție | 50 | 8 |
| `carne_pui` | Carne de pui | porție | 90 | 15 |
| `carne_oaie` | Carne de oaie / pastramă | porție | 40 | 5 |
| `peste_salau` | Șalău proaspăt | porție | 40 | 5 |
| `peste_pastrav` | Păstrăv proaspăt | porție | 40 | 5 |
| `mititei_carne` | Pastă mici | bucată | 150 | 20 |
| `smantana` | Smântână | cupă | 200 | 20 |
| `otet` | Oțet | cupă | 150 | 15 |
| `usturoi_otet` | Usturoi / mujdei | cupă | 150 | 15 |
| `paine` | Pâine / coșuleț | coșuleț | 120 | 20 |
| `ardei_iute` | Ardei proaspeți / murați | bucată | 180 | 25 |
| `cartofi` | Cartofi | porție | 250 | 30 |
| `branza` | Brânză / telemea / cașcaval | porție | 120 | 15 |
| `mix_legume` | Mix legume | porție | 140 | 15 |
| `fasole` | Fasole boabe | porție | 70 | 10 |
| `oua` | Ouă proaspete | bucată | 100 | 15 |
| `faina_pesmet` | Făină / pesmet | porție | 100 | 10 |
| `bauturi_generice` | Băuturi răcoritoare / bere / vin | bucată | 300 | 30 |
| `desert_ingrediente` | Ingrediente deserturi | porție | 100 | 15 |

## Lista Oficială a Alergenilor (CE 2000-13 / H.G. 751/2008)

| Cod | Denumire scurtă | Grupă alergen | Detalii / Exemple |
|---:|---|---|---|
| 1 | Gluten | Cereale care conțin gluten | grâu, secară, orz, ovăz, grâu spelt, grâu mare sau hibrizi ai acestora și produse derivate |
| 2 | Crustacee | Crustacee și produse derivate | creveți, raci, crabi, homari și derivate |
| 3 | Ouă | Ouă și produse derivate | ouă de găină, prepeliță, maioneză, produse de patiserie etc. |
| 4 | Pește | Pește și produse derivate | toate speciile de pește de apă dulce și marin |
| 5 | Arahide | Arahide și produse derivate | arahide (alune de pământ) și produse derivate |
| 6 | Soia | Soia și produse derivate | boabe de soia, lecitină de soia, sos de soia |
| 7 | Lactoză (lapte) | Lapte și produse derivate (inclusiv lactoză) | lapte, smântână, brânză, telemea, cașcaval, unt |
| 8 | Nuci / Alune | Fructe cu coajă lemnoasă | migdale, alune de pădure, nuci, nuci Pecan, nuci de Brazilia, fistic, nuci de macadamia |
| 9 | Țelină | Țelină și produse derivate | rădăcină și frunze de țelină, sare de țelină |
| 10 | Muștar | Muștar și produse derivate | semințe de muștar, pastă de muștar |
| 11 | Susan | Semințe de susan și produse derivate | semințe de susan, pastă tahini, ulei de susan |
| 12 | Sulfiți | Dioxid de sulf și sulfiți | în concentrații de peste 10 mg/kg sau 10 mg/litru (vinuri, oțet etc.) |
| 13 | Lupin | Lupin și produse derivate | făină de lupin, semințe de lupin |
| 14 | Moluște | Moluște și produse derivate | midii, stridii, caracatiță, calamar, melci |
| 15 | Produs congelat/refrigerat | Produse congelate și refrigerate | materii prime sau semipreparate păstrate la rece conform normelor sanitare |
