/* BIOS-ME add-on: BIOS chip list. Every common SPI NOR BIOS chip with voltage, size,
 * JEDEC ID, short top marking and equivalents, plus a part-number decoder. */
"use strict";
(function () {
  const BP = window.BP, E = BP.esc;
  // [part, maker, Mbit, volts ("3.3" | "1.8" | "wide"), JEDEC ID, short top marking, note]
  const C = [];
  // a 6th value of 1 = "not confirmed": the row is from family naming rules or a single source, check the datasheet
  const add = (maker, volts, rows) => rows.forEach(([p, mb, id, mk, note, nc]) => C.push({ part: p, maker, mbit: mb, volts, id: id || "", mark: mk || "", note: note || "", nc: !!nc }));
  add("Winbond", "3.3", [["W25X40CL", 4, "EF3013", "25X40CL"], ["W25X80", 8, "EF3014", "25X80"], ["W25Q40BV", 4, "EF4013", "25Q40BV"], ["W25Q80DV", 8, "EF4014", "25Q80DV"], ["W25Q16JV", 16, "EF4015", "25Q16JV"], ["W25Q32FV", 32, "EF4016", "25Q32FV"], ["W25Q32JV", 32, "EF4016", "25Q32JV"], ["W25Q64FV", 64, "EF4017", "25Q64FV"], ["W25Q64JV", 64, "EF4017", "25Q64JV"], ["W25Q128FV", 128, "EF4018", "25Q128FV"], ["W25Q128JV", 128, "EF4018", "25Q128JV"], ["W25Q256FV", 256, "EF4019", "25Q256FV", "4-byte addressing"], ["W25Q256JV", 256, "EF4019", "25Q256JV", "4-byte addressing"], ["W25Q512JV", 512, "EF4020", "25Q512JV", "4-byte addressing"]]);
  add("Winbond", "1.8", [["W25Q16FW", 16, "EF6015", "25Q16FW"], ["W25Q32FW", 32, "EF6016", "25Q32FW"], ["W25Q64FW", 64, "EF6017", "25Q64FW"], ["W25Q128FW", 128, "EF6018", "25Q128FW"], ["W25Q32JW", 32, "EF6016", "25Q32JW"], ["W25Q64JW", 64, "EF6017", "25Q64JW"], ["W25Q128JW", 128, "EF6018", "25Q128JW"], ["W25Q256JW", 256, "EF6019", "25Q256JW", "4-byte addressing"], ["W25Q512NW", 512, "EF6020", "25Q512NW", "4-byte addressing"]]);
  add("Macronix", "3.3", [["MX25L4006E", 4, "C22013", "MX25L4006E"], ["MX25L8006E", 8, "C22014", "MX25L8006E"], ["MX25L1606E", 16, "C22015", "MX25L1606E"], ["MX25L3206E", 32, "C22016", "MX25L3206E"], ["MX25L3233F", 32, "C22016", "MX25L3233F"], ["MX25L6406E", 64, "C22017", "MX25L6406E"], ["MX25L6433F", 64, "C22017", "MX25L6433F"], ["MX25L6473F", 64, "C22017", "MX25L6473F"], ["MX25L12835F", 128, "C22018", "MX25L12835F"], ["MX25L12873F", 128, "C22018", "MX25L12873F"], ["MX25L25635F", 256, "C22019", "MX25L25635F", "4-byte addressing"], ["MX25L25645G", 256, "C22019", "MX25L25645G", "4-byte addressing"], ["MX25L51245G", 512, "C2201A", "MX25L51245G", "4-byte addressing"]]);
  add("Macronix", "1.8", [["MX25U1635F", 16, "C22535", "MX25U1635F"], ["MX25U3235F", 32, "C22536", "MX25U3235F"], ["MX25U6435F", 64, "C22537", "MX25U6435F"], ["MX25U12835F", 128, "C22538", "MX25U12835F"], ["MX25U25645G", 256, "C22539", "MX25U25645G", "4-byte addressing"], ["MX25U51245G", 512, "C2253A", "MX25U51245G", "4-byte addressing"]]);
  add("Macronix", "wide", [["MX25R3235F", 32, "C22816", "MX25R3235F"], ["MX25R6435F", 64, "C22817", "MX25R6435F"]]);
  add("GigaDevice", "3.3", [["GD25Q80C", 8, "C84014", "25Q80CSIG"], ["GD25Q16C", 16, "C84015", "25Q16CSIG"], ["GD25Q32C", 32, "C84016", "25Q32CSIG"], ["GD25B32C", 32, "C84016", "25B32CSIG"], ["GD25Q64C", 64, "C84017", "25Q64CSIG"], ["GD25B64C", 64, "C84017", "25B64CSIG"], ["GD25Q127C", 128, "C84018", "25Q127CSIG"], ["GD25Q128C", 128, "C84018", "25Q128CSIG"], ["GD25B127D", 128, "C84018", "25B127DSIG"], ["GD25Q256D", 256, "C84019", "25Q256DFIG", "4-byte addressing"], ["GD25B256E", 256, "C84019", "25B256ESIG", "4-byte addressing"], ["GD25B512M", 512, "", "25B512MFIG", "4-byte addressing"]]);
  add("GigaDevice", "1.8", [["GD25LQ16C", 16, "C86015", "25LQ16CSIG"], ["GD25LQ32D", 32, "C86016", "25LQ32DSIG"], ["GD25LQ64C", 64, "C86017", "25LQ64CSIG"], ["GD25LQ128D", 128, "C86018", "25LQ128DSIG"], ["GD25LB128D", 128, "C86018", "25LB128DSIG"], ["GD25LB256E", 256, "", "25LB256ESIG", "4-byte addressing"], ["GD25LE128E", 128, "C86018", "25LE128ESIG"]]);
  add("GigaDevice", "wide", [["GD25WQ32E", 32, "C86516", "25WQ32ESIG"], ["GD25WQ64E", 64, "C86517", "25WQ64ESIG"], ["GD25WQ128E", 128, "C86518", "25WQ128ESIG"]]);
  add("EON / ESMT (cFeon)", "3.3", [["EN25F80", 8, "1C3114", "cFeon F80-100"], ["EN25Q16", 16, "1C3015", "cFeon Q16-104HIP"], ["EN25Q32B", 32, "1C3016", "cFeon Q32B-104HIP"], ["EN25Q64", 64, "1C3017", "cFeon Q64-104HIP"], ["EN25QH16", 16, "1C7015", "cFeon QH16-104HIP"], ["EN25QH32A", 32, "1C7016", "cFeon QH32A-104HIP"], ["EN25QH64A", 64, "1C7017", "cFeon QH64A-104HIP"], ["EN25QH128A", 128, "1C7018", "cFeon QH128A-104HIP"], ["EN25QH256", 256, "1C7019", "cFeon QH256-104HIP", "4-byte addressing"]]);
  add("EON / ESMT (cFeon)", "1.8", [["EN25S64A", 64, "", "cFeon S64A"]]);
  add("Micron / Numonyx", "3.3", [["N25Q032A13", 32, "20BA16", "N25Q032A13"], ["N25Q064A13", 64, "20BA17", "N25Q064A13 (RW…)"], ["N25Q128A13", 128, "20BA18", "N25Q128A13"], ["N25Q256A13", 256, "20BA19", "N25Q256A", "4-byte addressing"], ["MT25QL128ABA", 128, "20BA18", "MT25QL128"], ["MT25QL256ABA", 256, "20BA19", "MT25QL256", "4-byte addressing"], ["M25P80", 8, "202014", "25P80"], ["M25P16", 16, "202015", "25P16"], ["M25P32", 32, "202016", "25P32"]]);
  add("Micron / Numonyx", "1.8", [["N25Q064A11", 64, "20BB17", "N25Q064A11"], ["N25Q128A11", 128, "20BB18", "N25Q128A11"], ["MT25QU128ABA", 128, "20BB18", "MT25QU128"], ["MT25QU256ABA", 256, "20BB19", "MT25QU256", "4-byte addressing"]]);
  add("Spansion / Cypress / Infineon", "3.3", [["S25FL116K", 16, "014015", "FL116KIF"], ["S25FL132K", 32, "014016", "FL132KIF"], ["S25FL164K", 64, "014017", "FL164KIF"], ["S25FL032P", 32, "010215", "FL032PIF"], ["S25FL064P", 64, "010216", "FL064PIF"], ["S25FL064L", 64, "016017", "FL064LIF"], ["S25FL128S", 128, "012018", "FL128SAIF"], ["S25FL128L", 128, "016018", "FL128LIF"], ["S25FL256S", 256, "010219", "FL256SAIF", "4-byte addressing"]]);
  add("Spansion / Cypress / Infineon", "1.8", [["S25FS128S", 128, "012018", "FS128SAG"], ["S25FS256S", 256, "010219", "FS256SAG", "4-byte addressing"]]);
  add("ISSI", "3.3", [["IS25LP016D", 16, "9D6015", "25LP016D"], ["IS25LP032D", 32, "9D6016", "25LP032D"], ["IS25LP064A", 64, "9D6017", "25LP064A"], ["IS25LP128F", 128, "9D6018", "25LP128F"], ["IS25LP256D", 256, "9D6019", "25LP256D", "4-byte addressing"]]);
  add("ISSI", "1.8", [["IS25WP032D", 32, "9D7016", "25WP032D"], ["IS25WP064A", 64, "9D7017", "25WP064A"], ["IS25WP128F", 128, "9D7018", "25WP128F"], ["IS25WP256D", 256, "9D7019", "25WP256D", "4-byte addressing"]]);
  add("XMC", "3.3", [["XM25QH32B", 32, "204016", "XM25QH32B"], ["XM25QH64C", 64, "204017", "XM25QH64C"], ["XM25QH128C", 128, "204018", "XM25QH128C"], ["XM25QH256C", 256, "204019", "XM25QH256C", "4-byte addressing"]]);
  add("XMC", "1.8", [["XM25QU64C", 64, "", "XM25QU64C"], ["XM25QU128C", 128, "", "XM25QU128C"]]);
  add("SST / Microchip", "3.3", [["SST25VF016B", 16, "BF2541", "25VF016B"], ["SST25VF032B", 32, "BF254A", "25VF032B"], ["SST25VF064C", 64, "BF254B", "25VF064C"], ["SST26VF064B", 64, "BF2643", "26VF064B", "global block protection on after power-up"]]);
  add("SST / Microchip", "1.8", [["SST26WF064C", 64, "", "26WF064C"]]);
  add("Adesto / Renesas", "3.3", [["AT25DF321A", 32, "", "25DF321A"], ["AT25SF321B", 32, "", "25SF321B"], ["AT25SF641B", 64, "", "25SF641B"], ["AT25SF128A", 128, "", "25SF128A"]]);
  add("Adesto / Renesas", "1.8", [["AT25SL321", 32, "", "25SL321"], ["AT25SL641", 64, "", "25SL641"], ["AT25SL128A", 128, "", "25SL128A"]]);
  add("Fudan Micro", "3.3", [["FM25Q16A", 16, "A14015", "FM25Q16A"], ["FM25Q32A", 32, "A14016", "FM25Q32A"], ["FM25Q64A", 64, "A14017", "FM25Q64A"], ["FM25Q128A", 128, "A14018", "FM25Q128A"]]);
  add("Boya", "3.3", [["BY25Q16BS", 16, "684015", "BY25Q16BS"], ["BY25Q32BS", 32, "684016", "BY25Q32BS"], ["BY25Q64AS", 64, "684017", "BY25Q64AS"], ["BY25Q128AS", 128, "684018", "BY25Q128AS"]]);
  add("Zbit", "3.3", [["ZB25VQ16", 16, "5E4015", "ZB25VQ16"], ["ZB25VQ32", 32, "5E4016", "ZB25VQ32"], ["ZB25VQ64", 64, "5E4017", "ZB25VQ64"], ["ZB25VQ128", 128, "5E4018", "ZB25VQ128"]]);
  add("XTX", "3.3", [["XT25F32B", 32, "0B4016", "XT25F32B"], ["XT25F64B", 64, "0B4017", "XT25F64B"], ["XT25F128B", 128, "0B4018", "XT25F128B"]]);
  add("Puya", "wide", [["P25Q16H", 16, "856015", "P25Q16H"], ["P25Q32H", 32, "856016", "P25Q32H"], ["P25Q64H", 64, "856017", "P25Q64H"], ["P25Q128H", 128, "856018", "P25Q128H"]]);
  add("AMIC", "3.3", [["A25L016", 16, "", "A25L016"], ["A25L032", 32, "", "A25L032"], ["A25LQ64", 64, "", "A25LQ64"]]);
  add("PMC / Chingis", "3.3", [["Pm25LQ032C", 32, "", "25LQ032C"], ["Pm25LD040", 4, "", "25LD040"]]);

  // ---- 29 Nov 2026: wider coverage (older parts, small EC chips, 512 Mbit / 1 Gbit, more makers) ----
  const NC = 1;
  add("Winbond", "3.3", [["W25X10CL", 1, "EF3011", "25X10CL", "small EC / LAN chip"], ["W25X20CL", 2, "EF3012", "25X20CL", "small EC / LAN chip"], ["W25X16", 16, "EF3015", "25X16"], ["W25X32", 32, "EF3016", "25X32"], ["W25X64", 64, "EF3017", "25X64"],
    ["W25Q20CL", 2, "EF4012", "25Q20CL"], ["W25Q80BV", 8, "EF4014", "25Q80BV"], ["W25Q16BV", 16, "EF4015", "25Q16BV"], ["W25Q16CV", 16, "EF4015", "25Q16CV"], ["W25Q16DV", 16, "EF4015", "25Q16DV"], ["W25Q32BV", 32, "EF4016", "25Q32BV"],
    ["W25Q64BV", 64, "EF4017", "25Q64BV"], ["W25Q64CV", 64, "EF4017", "25Q64CV"], ["W25Q128BV", 128, "EF4018", "25Q128BV"],
    ["W25Q32JV-IM", 32, "EF7016", "25Q32JVxIM", "IM / JM version: Detect shows EF70xx"], ["W25Q64JV-IM", 64, "EF7017", "25Q64JVxIM", "IM / JM version: Detect shows EF70xx"], ["W25Q128JV-IM", 128, "EF7018", "25Q128JVxIM", "IM / JM version: Detect shows EF70xx"], ["W25Q256JV-IM", 256, "EF7019", "25Q256JVxIM", "4-byte addressing; Detect shows EF7019"],
    ["W25Q01JV", 1024, "EF4021", "25Q01JV", "1 Gbit, 4-byte addressing", NC]]);
  add("Winbond", "1.8", [["W25Q80EW", 8, "EF6014", "25Q80EW"], ["W25Q16DW", 16, "EF6015", "25Q16DW"], ["W25Q32DW", 32, "EF6016", "25Q32DW"], ["W25Q64DW", 64, "EF6017", "25Q64DW"], ["W25Q16JW", 16, "EF6015", "25Q16JW"],
    ["W25Q64JW-IM", 64, "EF8017", "25Q64JWxIM", "IM version: Detect shows EF80xx"], ["W25Q128JW-IM", 128, "EF8018", "25Q128JWxIM", "IM version: Detect shows EF80xx"], ["W25Q256JW-IM", 256, "EF8019", "25Q256JWxIM", "4-byte addressing"],
    ["W25Q01NW", 1024, "EF6021", "25Q01NW", "1 Gbit, 4-byte addressing", NC]]);
  add("Macronix", "3.3", [["MX25L512E", 0.5, "C22010", "MX25L512E", "small EC chip"], ["MX25L1006E", 1, "C22011", "MX25L1006E", "small EC chip"], ["MX25L2006E", 2, "C22012", "MX25L2006E", "small EC chip"],
    ["MX25L1605D", 16, "C22015", "MX25L1605D"], ["MX25L1673E", 16, "C22015", "MX25L1673E"], ["MX25L3205D", 32, "C22016", "MX25L3205D"], ["MX25L3235E", 32, "C22016", "MX25L3235E"], ["MX25L3273F", 32, "C22016", "MX25L3273F"],
    ["MX25L6405D", 64, "C22017", "MX25L6405D"], ["MX25L6436F", 64, "C22017", "MX25L6436F"], ["MX25L6445E", 64, "C22017", "MX25L6445E"], ["MX25L12805D", 128, "C22018", "MX25L12805D"], ["MX25L12835E", 128, "C22018", "MX25L12835E"],
    ["MX25L12845E", 128, "C22018", "MX25L12845E"], ["MX25L12865F", 128, "C22018", "MX25L12865F"], ["MX25L25635E", 256, "C22019", "MX25L25635E", "4-byte addressing"], ["MX25L25735F", 256, "C22019", "MX25L25735F", "4-byte addressing"],
    ["MX66L51235F", 512, "C2201A", "MX66L51235F", "4-byte addressing"], ["MX66L1G45G", 1024, "C2201B", "MX66L1G45G", "1 Gbit, 4-byte addressing"],
    ["MX25V4035F", 4, "C22313", "MX25V4035F", "2.3–3.6 V part: fine at 3.3 V, not at 1.8 V"], ["MX25V8035F", 8, "C22314", "MX25V8035F", "2.3–3.6 V part: fine at 3.3 V, not at 1.8 V"], ["MX25V1635F", 16, "C22315", "MX25V1635F", "2.3–3.6 V part: fine at 3.3 V, not at 1.8 V"]]);
  add("Macronix", "1.8", [["MX25U4035", 4, "C22533", "MX25U4035"], ["MX25U8033E", 8, "C22534", "MX25U8033E"], ["MX25U1635E", 16, "C22535", "MX25U1635E"], ["MX25U3235E", 32, "C22536", "MX25U3235E"], ["MX25U6435E", 64, "C22537", "MX25U6435E"],
    ["MX25U6473F", 64, "C22537", "MX25U6473F"], ["MX25U12873F", 128, "C22538", "MX25U12873F"], ["MX25U25635F", 256, "C22539", "MX25U25635F", "4-byte addressing"], ["MX66U51235F", 512, "C2253A", "MX66U51235F", "4-byte addressing"],
    ["MX66U1G45G", 1024, "C2253B", "MX66U1G45G", "1 Gbit, 4-byte addressing"]]);
  add("Macronix", "wide", [["MX25R2035F", 2, "C22812", "MX25R2035F"], ["MX25R4035F", 4, "C22813", "MX25R4035F"], ["MX25R8035F", 8, "C22814", "MX25R8035F"], ["MX25R1635F", 16, "C22815", "MX25R1635F"]]);
  add("GigaDevice", "3.3", [["GD25Q20C", 2, "C84012", "25Q20CTIG"], ["GD25Q40C", 4, "C84013", "25Q40CTIG"], ["GD25Q80E", 8, "C84014", "25Q80ESIG"], ["GD25Q16B", 16, "C84015", "25Q16BSIG"], ["GD25Q16E", 16, "C84015", "25Q16ESIG"],
    ["GD25Q32B", 32, "C84016", "25Q32BSIG"], ["GD25Q32E", 32, "C84016", "25Q32ESIG"], ["GD25Q64B", 64, "C84017", "25Q64BSIG"], ["GD25Q64E", 64, "C84017", "25Q64ESIG"], ["GD25Q128E", 128, "C84018", "25Q128ESIG"],
    ["GD25Q256E", 256, "C84019", "25Q256ESIG", "4-byte addressing"], ["GD25B512ME", 512, "C8471A", "25B512MEYIG", "4-byte addressing", NC]]);
  add("GigaDevice", "1.8", [["GD25LQ40C", 4, "C86013", "25LQ40CTIG"], ["GD25LQ80C", 8, "C86014", "25LQ80CTIG"], ["GD25LE16E", 16, "C86015", "25LE16ESIG"], ["GD25LE32E", 32, "C86016", "25LE32ESIG"], ["GD25LQ64E", 64, "C86017", "25LQ64ESIG"],
    ["GD25LE64E", 64, "C86017", "25LE64ESIG"], ["GD25LQ128E", 128, "C86018", "25LQ128ESIG"], ["GD25LQ256D", 256, "C86019", "25LQ256DSIG", "4-byte addressing"], ["GD25LB512ME", 512, "C8671A", "25LB512MEYIG", "4-byte addressing", NC]]);
  add("GigaDevice", "wide", [["GD25WQ80E", 8, "C86514", "25WQ80ESIG"], ["GD25WQ16E", 16, "C86515", "25WQ16ESIG"]]);
  add("EON / ESMT (cFeon)", "3.3", [["EN25F40", 4, "1C3113", "cFeon F40-100"], ["EN25F16", 16, "1C3115", "cFeon F16-100"], ["EN25F32", 32, "1C3116", "cFeon F32-100"], ["EN25Q40", 4, "1C3013", "cFeon Q40-104"], ["EN25Q80A", 8, "1C3014", "cFeon Q80A-104"],
    ["EN25Q128", 128, "1C3018", "cFeon Q128-104HIP"], ["EN25QH64", 64, "1C7017", "cFeon QH64-104HIP"], ["EN25QX64A", 64, "1C7117", "cFeon QX64A", "", NC], ["EN25QX128A", 128, "1C7118", "cFeon QX128A", "", NC]]);
  add("EON / ESMT (cFeon)", "1.8", [["EN25S16", 16, "1C3815", "cFeon S16"], ["EN25S32", 32, "1C3816", "cFeon S32"], ["EN25S64", 64, "1C3817", "cFeon S64"]]);
  add("Micron / Numonyx", "3.3", [["M25P40", 4, "202013", "25P40"], ["M25P64", 64, "202017", "25P64"], ["M25P128", 128, "202018", "25P128"], ["M25PX16", 16, "207115", "25PX16"], ["M25PX32", 32, "207116", "25PX32"], ["M25PX64", 64, "207117", "25PX64"],
    ["N25Q512A13", 512, "20BA20", "N25Q512A", "4-byte addressing"], ["MT25QL512ABB", 512, "20BA20", "MT25QL512", "4-byte addressing"], ["MT25QL01GBBB", 1024, "20BA21", "MT25QL01G", "1 Gbit, 4-byte addressing"]]);
  add("Micron / Numonyx", "1.8", [["N25Q032A11", 32, "20BB16", "N25Q032A11"], ["N25Q256A11", 256, "20BB19", "N25Q256A11", "4-byte addressing"], ["N25Q512A11", 512, "20BB20", "N25Q512A11", "4-byte addressing"],
    ["MT25QU512ABB", 512, "20BB20", "MT25QU512", "4-byte addressing"], ["MT25QU01GBBB", 1024, "20BB21", "MT25QU01G", "1 Gbit, 4-byte addressing"]]);
  add("Spansion / Cypress / Infineon", "3.3", [["S25FL208K", 8, "014014", "FL208KIF"], ["S25FL216K", 16, "014015", "FL216KIF"], ["S25FL016A", 16, "010214", "FL016AIF"], ["S25FL032A", 32, "010215", "FL032AIF"], ["S25FL064A", 64, "010216", "FL064AIF"],
    ["S25FL127S", 128, "012018", "FL127SIF"], ["S25FL256L", 256, "016019", "FL256LIF", "4-byte addressing"], ["S25FL512S", 512, "010220", "FL512SAI", "4-byte addressing"],
    ["S25HL256T", 256, "342A19", "HL256T", "Semper; 4-byte addressing", NC], ["S25HL512T", 512, "342A1A", "HL512T", "Semper; 4-byte addressing", NC]]);
  add("Spansion / Cypress / Infineon", "1.8", [["S25FS064S", 64, "010217", "FS064SAG", "", NC], ["S25FS512S", 512, "010220", "FS512SAG", "4-byte addressing"],
    ["S25HS256T", 256, "342B19", "HS256T", "Semper; 4-byte addressing", NC], ["S25HS512T", 512, "342B1A", "HS512T", "Semper; 4-byte addressing", NC]]);
  add("ISSI", "3.3", [["IS25LP080D", 8, "9D6014", "25LP080D"], ["IS25LP064D", 64, "9D6017", "25LP064D"], ["IS25LP512M", 512, "9D601A", "25LP512M", "4-byte addressing"],
    ["IS25LQ016B", 16, "9D4015", "25LQ016B", "2.3–3.6 V part: fine at 3.3 V, not at 1.8 V", NC], ["IS25LQ032B", 32, "9D4016", "25LQ032B", "2.3–3.6 V part: fine at 3.3 V, not at 1.8 V", NC], ["Pm25LD512", 0.5, "", "25LD512", "ISSI / PMC small EC chip", NC]]);
  add("ISSI", "1.8", [["IS25WP080D", 8, "9D7014", "25WP080D"], ["IS25WP016D", 16, "9D7015", "25WP016D"], ["IS25WP512M", 512, "9D701A", "25WP512M", "4-byte addressing"]]);
  add("XMC", "3.3", [["XM25QH16C", 16, "204015", "XM25QH16C"], ["XM25QH64A", 64, "207017", "XM25QH64A", "older A version: Detect shows 2070xx"], ["XM25QH128A", 128, "207018", "XM25QH128A", "older A version: Detect shows 2070xx"]]);
  add("XMC", "1.8", [["XM25QU32C", 32, "204116", "XM25QU32C", "", NC], ["XM25QU256C", 256, "204119", "XM25QU256C", "4-byte addressing", NC]]);
  add("SST / Microchip", "3.3", [["SST25VF020B", 2, "BF258C", "25VF020B"], ["SST25VF040B", 4, "BF258D", "25VF040B"], ["SST25VF080B", 8, "BF258E", "25VF080B"], ["SST26VF016B", 16, "BF2641", "26VF016B", "global block protection on after power-up"],
    ["SST26VF032B", 32, "BF2642", "26VF032B", "global block protection on after power-up"]]);
  add("SST / Microchip", "1.8", [["SST26WF080B", 8, "BF2658", "26WF080B"], ["SST26WF016B", 16, "BF2651", "26WF016B"]]);
  add("Adesto / Renesas", "3.3", [["AT25DF081A", 8, "1F4501", "25DF081A"], ["AT25DF161", 16, "1F4602", "25DF161"], ["AT25DF641A", 64, "1F4800", "25DF641A"], ["AT26DF081A", 8, "1F4501", "26DF081A"], ["AT26DF161A", 16, "1F4601", "26DF161A"],
    ["AT26DF321", 32, "1F4700", "26DF321"], ["AT25SF081", 8, "1F8501", "25SF081"], ["AT25SF161", 16, "1F8601", "25SF161"], ["AT25FF321A", 32, "", "25FF321A", "1.65–3.6 V part", NC]]);
  add("Fudan Micro", "3.3", [["FM25Q08A", 8, "A14014", "FM25Q08A"]]);
  add("Fudan Micro", "1.8", [["FM25W32", 32, "", "FM25W32", "", NC], ["FM25W64", 64, "", "FM25W64", "", NC], ["FM25W128", 128, "", "FM25W128", "", NC]]);
  add("Boya", "3.3", [["BY25Q80BS", 8, "684014", "BY25Q80BS"], ["BY25Q256ES", 256, "684019", "BY25Q256ES", "4-byte addressing", NC]]);
  add("Boya", "1.8", [["BY25Q64AL", 64, "", "BY25Q64AL", "", NC], ["BY25Q128EL", 128, "", "BY25Q128EL", "", NC]]);
  add("Zbit", "3.3", [["ZB25VQ80", 8, "5E4014", "ZB25VQ80"]]);
  add("Zbit", "1.8", [["ZB25LQ64", 64, "", "ZB25LQ64", "", NC], ["ZB25LQ128", 128, "", "ZB25LQ128", "", NC]]);
  add("XTX", "3.3", [["XT25F08B", 8, "0B4014", "XT25F08B"], ["XT25F16B", 16, "0B4015", "XT25F16B"]]);
  add("XTX", "1.8", [["XT25Q64D", 64, "", "XT25Q64D", "", NC], ["XT25Q128D", 128, "", "XT25Q128D", "", NC]]);
  add("Puya", "wide", [["P25Q40H", 4, "856013", "P25Q40H"], ["P25Q80H", 8, "856014", "P25Q80H"]]);
  add("AMIC", "3.3", [["A25L040", 4, "373013", "A25L040"], ["A25L080", 8, "373014", "A25L080"], ["A25LQ032", 32, "374016", "A25LQ032", "", NC]]);
  add("ESMT (Elite)", "3.3", [["F25L016A", 16, "8C2015", "F25L016A", "", NC], ["F25L32PA", 32, "8C2016", "F25L32PA", "", NC], ["F25L32QA", 32, "8C4116", "F25L32QA", "", NC], ["F25L64QA", 64, "8C4117", "F25L64QA", "", NC]]);
  add("Paragon", "3.3", [["PN25F16", 16, "E04015", "PN25F16", "", NC], ["PN25F32", 32, "E04016", "PN25F32", "", NC], ["PN25F64", 64, "E04017", "PN25F64", "", NC]]);
  add("Zetta", "3.3", [["ZD25Q16A", 16, "BA4015", "ZD25Q16A", "", NC], ["ZD25Q32A", 32, "BA4016", "ZD25Q32A", "", NC], ["ZD25Q64A", 64, "BA4017", "ZD25Q64A", "", NC]]);
  add("Dosilicon", "3.3", [["DS25Q32A", 32, "", "DS25Q32A", "", NC], ["DS25Q64A", 64, "", "DS25Q64A", "", NC]]);
  // fill IDs we know for rows of the first list that had none
  const FILL = { "EN25S64A": "1C3817", "AT25DF321A": "1F4701", "AT25SF321B": "1F8701", "AT25SF128A": "1F8901", "AT25SL321": "1F4216", "AT25SL128A": "1F4218", "A25L016": "373015", "A25L032": "373016", "Pm25LD040": "7F9D7E" };
  C.forEach((c) => { if (!c.id && FILL[c.part]) c.id = FILL[c.part]; });
  // keep the table grouped: maker (first-seen order), voltage, size, part
  const MORD = [...new Set(C.map((c) => c.maker))], VORD = { "3.3": 0, "1.8": 1, wide: 2 };
  C.sort((a, b) => MORD.indexOf(a.maker) - MORD.indexOf(b.maker) || VORD[a.volts] - VORD[b.volts] || a.mbit - b.mbit || (a.part < b.part ? -1 : 1));
  // rows of the first list that are from family rules only
  ["XM25QU64C", "XM25QU128C", "SST26WF064C", "AT25SF641B", "AT25SL641", "A25LQ64", "Pm25LQ032C", "GD25LB256E", "GD25B512M"].forEach((p) => { const c = C.find((x) => x.part === p); if (c) c.nc = true; });

  const VOLT = { "3.3": ["PASS", "3.3 V"], "1.8": ["FAIL", "1.8 V"], wide: ["INFO", "1.65–3.6 V"] };
  const T = (en, ar) => (BP.lang === "ar" ? "<span dir=rtl lang=ar>" + ar + "</span>" : en);
  const NCB = () => "<span class='badge WARN' style='font-size:11px' title='From the maker naming rules or one source only. Check the datasheet.'>" + T("Not confirmed", "غير مؤكد") + "</span>";
  // usual packages by size (the exact one is in the suffix of the full part number)
  const PKL = { "SOIC-8": "soic8n", "SOIC-8 wide": "soic8w", "WSON-8": "wson6x5", "SOIC-16": "soic16", "BGA-24": "bga24" };
  const PK = (mbit) => (mbit <= 128 ? ["SOIC-8", "SOIC-8 wide", "WSON-8"] : ["SOIC-8 wide", "SOIC-16", "WSON-8", "BGA-24"]).map((n) => "<a href='#packages/" + PKL[n] + "' title='" + n + ": shape, pinout, sizes'>" + n + "</a>").join(" · ");
  BP.chipPkgs = PK; BP.chipNcBadge = NCB;
  const MB = (mbit) => { const m = mbit / 8; return m >= 1 ? m + " MB" : (m * 1024) + " KB"; };
  // Equivalent = same size, works at the same voltage, same standard 8-pin SPI pinout
  const fits = (a, b) => a.mbit === b.mbit && a !== b && (a.volts === b.volts || b.volts === "wide");
  const equivalents = (c) => C.filter((x) => fits(c, x));

  // Part-number anatomy: segments [text, colour class, label]
  const ANATOMY = [
    { title: "Winbond", parts: [["W", 1, "Winbond"], ["25", 2, "SPI serial flash"], ["Q", 3, "Quad I/O (X = dual, older)"], ["64", 4, "64 Mbit = 8 MB"], ["JV", 5, "J generation, V = 3.3 V (W = 1.8 V)"], ["SS", 6, "SOIC-8 208 mil (SN = 150 mil, ZP / ZE = WSON, BY / TB = BGA)"], ["I", 7, "Industrial −40…85 °C"], ["Q", 8, "Options (Q = quad enabled, G = green)"]], top: "winbond 25Q64JVSIQ" },
    { title: "Macronix", parts: [["MX", 1, "Macronix"], ["25", 2, "SPI serial flash"], ["L", 5, "L = 3.3 V, U = 1.8 V, R = 1.65–3.6 V"], ["64", 4, "64 Mbit = 8 MB"], ["06E", 3, "Series and generation (06E, 33F, 35F, 73F, 45G)"], ["M2", 6, "SOP-8 209 mil (M1 / MI = 150 mil, Z2 / ZN = WSON)"], ["I", 7, "Industrial"], ["-12G", 8, "Speed grade, G = RoHS"]], top: "MX25L6406E M2I-12G" },
    { title: "GigaDevice", parts: [["GD", 1, "GigaDevice"], ["25", 2, "SPI serial flash"], ["Q", 5, "Q / B = 3.3 V, LQ / LB / LE = 1.8 V, WQ = wide"], ["64", 4, "64 Mbit = 8 MB"], ["C", 3, "Generation"], ["S", 6, "SOP-8 208 mil (T = 150 mil, W / Q = WSON)"], ["I", 7, "Industrial"], ["G", 8, "Green / RoHS"]], top: "25Q64CSIG" },
    { title: "EON (cFeon)", parts: [["EN", 1, "EON, printed as \"cFeon\""], ["25", 2, "SPI serial flash"], ["QH", 5, "QH / Q / F = 3.3 V, S = 1.8 V"], ["64", 4, "64 Mbit = 8 MB"], ["A", 3, "Generation"], ["-104", 8, "104 MHz"], ["H", 6, "SOP-8 200 mil (S = 150 mil, W = WSON)"], ["IP", 7, "Industrial, RoHS"]], top: "cFeon QH64A-104HIP" },
  ];
  const SEGCOL = ["", "#60a5fa", "#a78bfa", "#f472b6", "#fbbf24", "#34d399", "#22d3ee", "#fb923c", "#a3a3a3"];
  function anatomyHtml(a) {
    let top = "<div class='bpa-num'>", lab = "<ol class='bpa-lab'>";
    a.parts.forEach(([t, c, l], i) => { top += "<span class='bpa-seg' style='--c:" + SEGCOL[c] + "'>" + E(t) + "<sup>" + (i + 1) + "</sup></span>"; lab += "<li style='--c:" + SEGCOL[c] + "'><b class=mono>" + E(t) + "</b> " + E(l) + "</li>"; });
    return "<div class='bpa'><div class='bpa-h'><b>" + E(a.title) + "</b> <span class=sub>printed on the chip as</span> <span class='mono bpa-top'>" + E(a.top) + "</span></div>" + top + "</div>" + lab + "</ol></div>";
  }
  const CSS = "<style>.bpa{border:1px solid var(--line);border-radius:10px;padding:10px 12px;background:var(--panel2);min-width:0}.bpa-h{margin-bottom:6px}.bpa-top{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:1px 6px}" +
    ".bpa-num{font:600 26px/1.2 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.02em;display:flex;flex-wrap:wrap;gap:3px;margin:4px 0 8px}.bpa-seg{border-bottom:4px solid var(--c);padding:0 2px}.bpa-seg sup{font-size:10px;color:var(--dim);margin-left:1px}" +
    ".bpa-lab{margin:0;padding-left:20px;font-size:12.5px;columns:2 260px;column-gap:22px}.bpa-lab li{margin:2px 0;break-inside:avoid}.bpa-lab li::marker{color:var(--c);font-weight:700}" +
    ".bpa-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,430px),1fr));gap:10px}" +
    ".bpc-f{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}.bpc-chip{border:1px solid var(--line);background:var(--panel2);color:var(--fg);border-radius:999px;padding:4px 11px;font-size:12.5px;cursor:pointer;margin:0}.bpc-chip.on{background:var(--btn);border-color:var(--accent);color:var(--btnfg)}" +
    ".bpc-t td,.bpc-t th{white-space:nowrap}.bpc-t td.eq{white-space:normal;min-width:220px;font-size:12px;color:var(--dim)}.bpc-t tr.mk td{background:var(--panel2)}.bpc-n{font-variant-numeric:tabular-nums;text-align:right}</style>";

  const F = { size: 0, volts: "", maker: "", q: "" };
  function chipListTab() {
    let h = CSS;
    const sizes = [...new Set(C.map((c) => c.mbit))].sort((a, b) => a - b); const makers = [...new Set(C.map((c) => c.maker))];
    h += "<div class='card'><div class=flex><b>" + T("All BIOS chips", "كل شرائح البايوس") + "</b> <span class=sub>" + T(C.length + " parts from " + makers.length + " makers", C.length + " قطعة من " + makers.length + " شركة") + "</span></div>" +
      "<div class='bpc-f'><span class=sub>Size</span>" + ["All"].concat(sizes).map((s) => "<button class='bpc-chip" + ((s === "All" ? 0 : s) === F.size ? " on" : "") + "' onclick='BP.chipF(\"size\"," + (s === "All" ? 0 : s) + ")'>" + (s === "All" ? "All" : MB(s)) + "</button>").join("") + "</div>" +
      "<div class='bpc-f'><span class=sub>Voltage</span>" + [["", "All"], ["3.3", "3.3 V"], ["1.8", "1.8 V"], ["wide", "1.65–3.6 V"]].map(([v, l]) => "<button class='bpc-chip" + (F.volts === v ? " on" : "") + "' onclick='BP.chipF(\"volts\",\"" + v + "\")'>" + l + "</button>").join("") +
      " <select id='bpc-maker' onchange='BP.chipF(\"maker\",this.value)'><option value=''>All makers</option>" + makers.map((m) => "<option" + (F.maker === m ? " selected" : "") + ">" + E(m) + "</option>").join("") + "</select>" +
      " <input class=inp id='bpc-q' placeholder='search: MX25, W25Q64, EF4018…' size='24' value='" + E(F.q) + "' oninput='BP.chipF(\"q\",this.value)'></div><div id='bpc-out'></div></div>";
    h += "<div class='card'><b>Read a chip marking</b> <span class=sub>Every maker codes the same things in the same order: maker, SPI flash, voltage / family, size in Mbit, generation, package, temperature, options.</span><div class='bpa-grid' style='margin-top:8px'>" + ANATOMY.map(anatomyHtml).join("") + "</div>" +
      "<div class=note>Size: the number is megabits. Divide by 8 for megabytes: 16 = 2 MB, 32 = 4 MB, 64 = 8 MB, 128 = 16 MB, 256 = 32 MB, 512 = 64 MB. The JEDEC ID from your programmer's Detect has the same information: maker, type, and size as a power of two (17 = 8 MB, 18 = 16 MB, 19 = 32 MB).</div></div>";
    h += "<div class='card'><b>About equivalents</b><ul><li>A chip can replace another when it has the <b>same size</b>, works at the <b>board's voltage</b> and has the same 8-pin package. Wide-range (1.65–3.6 V) chips fit both 3.3 V and 1.8 V boards.</li><li>Write the original dump into the new chip before you solder it; a blank chip does not boot.</li><li>Chips of 32 MB and up need a programmer program with 4-byte addressing (NeoProgrammer, flashrom).</li><li>A few boards (some Apple, Lenovo and Dell models) read the chip in a fast or quad mode; if a swapped brand doesn't start, use the same maker and series as the original.</li></ul></div>";
    return h;
  }
  function chipRows() {
    const q = F.q.trim().toUpperCase().replace(/\s/g, "");
    const L = C.filter((c) => (!F.size || c.mbit === F.size) && (!F.volts || c.volts === F.volts) && (!F.maker || c.maker === F.maker) &&
      (!q || (c.part + c.mark + c.id + c.maker).toUpperCase().replace(/\s/g, "").includes(q.replace(/^0X/, ""))));
    const rows = L.map((c) => { const [st, vl] = VOLT[c.volts]; const eq = equivalents(c);
      return "<tr><td><a class=mono href='#bioschips/" + encodeURIComponent(c.part) + "' title='Look up this chip: programmer settings'><b>" + E(c.part) + "</b></a>" + (c.nc ? " " + NCB() : "") + "</td><td>" + E(c.maker) + "</td><td class=bpc-n>" + MB(c.mbit) + "</td><td class='bpc-n sub'>" + c.mbit + " Mbit</td><td>" + BP.badge(st, vl) + (c.volts === "1.8" ? "<div class=sub style='font-size:11px'>" + T("needs 1.8 V adapter", "تحتاج محوّل 1.8 فولت") + "</div>" : "") + "</td><td class=mono>" + (E(c.id) || "<span class=sub>—</span>") + "</td><td class=mono>" + E(c.mark) + "</td><td class=sub style='font-size:12px'>" + PK(c.mbit) + "</td><td class=eq>" + (c.note ? "<span class='badge WARN' style='font-size:11px'>" + E(c.note) + "</span> " : "") + eq.slice(0, 8).map((x) => E(x.part)).join(", ") + (eq.length > 8 ? " +" + (eq.length - 8) + " more" : "") + "</td></tr>"; });
    document.getElementById("bpc-out").innerHTML = "<p class=sub>" + T(L.length + " of " + C.length + " chips shown. Click a part number for its programmer settings (CH341A, NeoProgrammer, flashrom, RT809H, XGecu).", "معروض " + L.length + " من " + C.length + " شريحة. اضغط على رقم القطعة لعرض إعدادات المبرمجة (CH341A و NeoProgrammer و flashrom و RT809H و XGecu).") + "</p><div style='overflow-x:auto'><table class='bpc-t'><tr><th>" + T("Part number", "رقم القطعة") + "</th><th>" + T("Maker", "الشركة") + "</th><th>" + T("Size", "السعة") + "</th><th></th><th>" + T("Voltage", "الجهد") + "</th><th>JEDEC ID</th><th>" + T("Printed on chip", "المطبوع على الشريحة") + "</th><th>" + T("Usual packages", "الأغلفة المعتادة") + "</th><th>" + T("Equivalents (same size and voltage)", "البدائل (نفس السعة والجهد)") + "</th></tr>" + rows.join("") + "</table></div>" + (L.length ? "" : "<p class=sub>" + T("No chip matches. Clear a filter.", "لا توجد شريحة مطابقة. امسح أحد المرشحات.") + "</p>") +
      "<p class=sub>" + NCB() + " " + T("= taken from the maker's naming rules or one source only. Check the datasheet before you rely on the ID or voltage.", "= مأخوذة من قواعد تسمية الشركة أو من مصدر واحد فقط. راجع ورقة البيانات قبل الاعتماد على المعرّف أو الجهد.") + "</p>";
  }
  BP.chipF = function (k, v) { F[k] = v; if (k === "q") { chipRows(); return; } BP.renderAll(); const el = document.getElementById("bpc-q"); if (el && k === "q") el.focus(); };
  BP.CHIPS = C; BP.chipEquivalents = equivalents;
  BP.tab("BIOS chip list", "Every common BIOS flash chip with its voltage, size, JEDEC ID, the short marking printed on it and the chips that can replace it. Works without a dump.", chipListTab, { needsDump: false, after: chipRows, moved: "./#bioschips" });
})();
