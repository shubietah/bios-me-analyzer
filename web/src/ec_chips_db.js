/* EC chip table (shared data): used by the #ec page in the KB (kb-addons/ec_chips.js)
   and by the BIOS-ME Toolkit EC firmware tab (biosme.html). window.ECCHIPS:
   rows, find(chipName) -> row or null, prog(row, "en"|"ar") -> {yes, short, text}.
   Edit the rows here; both pages pick the change up. Rows with u:1 are not confirmed. */
(function(){
"use strict";
/* fw: int = internal flash, ext = in the BIOS SPI chip, mix = internal and also carried in the BIOS update.
   m = programming method key (L.m and PIN below). u = row not confirmed. q = regexes that find KB cases. */
const R=[
// ---- ENE ----
{id:"KB9012",mk:"ENE",chip:"KB9012QF (A3, A4)",pkg:"LQFP-128",brands:"HP, Dell, Lenovo, Acer, ASUS, Toshiba (about 2012 to 2017)",fw:"int",size:"128 KB",m:"edi",q:["KB9012"],
 en:"Most common blank-chip case. A3 and A4 take the same firmware (KB case). EDI is on pins 59 to 62 (KSI4 to KSI7); if the firmware blocks EDI, ground pin 42 (KSO3) to hold the 8051 in test mode. RT809H/F, CH341A (3.3 V) with NeoProgrammer or flashrom \"KB9012 (EDI)\".",
 ar:"أشهر حالة شريحة فارغة. الإصداران A3 وA4 يأخذان نفس السوفتوير (حالة في القاعدة). واجهة EDI على الأرجل 59 إلى 62 (KSI4 إلى KSI7)؛ إذا كان السوفتوير يمنع EDI فوصّل الرجل 42 (KSO3) بالأرضي لإبقاء المعالج 8051 في وضع الاختبار. RT809H/F أو CH341A (3.3 فولت) مع NeoProgrammer أو flashrom \"KB9012 (EDI)\"."},
{id:"KB9010",mk:"ENE",chip:"KB9010QF, KB9020QF",pkg:"LQFP-128",brands:"HP Pavilion and ProBook, Acer, Lenovo (about 2012 to 2015)",fw:"int",size:"128 KB",m:"edi",q:["KB9010","KB9020"],
 en:"Same EDI method as KB9012. KB case: HP Pavilion 440 G1 flashed with a 3.3 V CH341A on keyboard pins KSI4 to KSI7, KSO3 held to ground.",
 ar:"نفس طريقة EDI مثل KB9012. حالة في القاعدة: HP Pavilion 440 G1 بُرمج بمبرمجة CH341A على 3.3 فولت عبر أرجل الكيبورد KSI4 إلى KSI7 مع وصل KSO3 بالأرضي."},
{id:"KB9016",mk:"ENE",chip:"KB9016QF",pkg:"LQFP-128",brands:"Lenovo, Acer, Dell (about 2014 to 2017)",fw:"int",size:"128 KB",m:"edi",u:1,q:["KB9016"],
 en:"Same KB90xx family; RT809H lists it with the KB90xx EDI mode. Size and pins assumed to match KB9012.",
 ar:"نفس عائلة KB90xx؛ جهاز RT809H يدرجها مع وضع EDI لعائلة KB90xx. الحجم والأرجل مفترضة مثل KB9012."},
{id:"KB9022",mk:"ENE",chip:"KB9022Q, KB9022QD",pkg:"LQFP-128",brands:"HP 15 and 250/255, Lenovo ThinkBook and IdeaPad, Acer Nitro, Dell (about 2016 to 2022)",fw:"int",size:"128 KB",m:"edi",q:["KB9022"],
 en:"Very common. A new chip must be programmed with the 128 KB dump for the same board (KB cases: HP 15 LA-G07JP, Acer Nitro 5, ThinkBook 15 G2). RT809H \"KB90xx\" mode through 5 wires on the keyboard connector, board powered, programmer ground to board ground.",
 ar:"شائعة جداً. الشريحة الجديدة يجب برمجتها بملف 128 كيلوبايت لنفس اللوحة (حالات في القاعدة: HP 15 LA-G07JP وAcer Nitro 5 وThinkBook 15 G2). وضع \"KB90xx\" في RT809H عبر 5 أسلاك على سوكت الكيبورد، مع تشغيل اللوحة ووصل أرضي المبرمجة بأرضي اللوحة."},
{id:"KB9028",mk:"ENE",chip:"KB9028Q",pkg:"LQFP-128",brands:"MSI GE/GL/GP, HP 17, Lenovo IdeaPad 110/330 (about 2016 to 2020)",fw:"int",size:"128 KB",m:"edi",q:["KB9028"],
 en:"Internal 128 KB (WinRAID dump). Read and written with a patched flashrom or NeoProgrammer 2.2.0.7 or later (KB902x with CH341A). KB case: HP 17-ak needed a programmed chip from a same-model donor.",
 ar:"ذاكرة داخلية 128 كيلوبايت (ملف من WinRAID). تُقرأ وتُكتب بنسخة معدلة من flashrom أو NeoProgrammer 2.2.0.7 أو أحدث (KB902x مع CH341A). حالة في القاعدة: HP 17-ak احتاج شريحة مبرمجة من لوحة متبرعة بنفس الموديل."},
{id:"KB9548",mk:"ENE",chip:"KB9548QF",pkg:"QFP or BGA (varies)",brands:"MSI gaming (GE76, GP66, GS76, Katana GF66; about 2020 onward)",fw:"int",size:"?",m:"edi",u:1,q:["KB9548","KB95486"],
 en:"A blank KB9548 charges the battery but ignores the power button (KB case MSI GE76). In-circuit programming through the keyboard connector failed in one KB case; others wrote it with an ENE programmer, using EC firmware extracted from the MSI BIOS image.",
 ar:"شريحة KB9548 الفارغة تشحن البطارية لكنها تتجاهل زر التشغيل (حالة MSI GE76 في القاعدة). البرمجة على اللوحة عبر سوكت الكيبورد فشلت في إحدى الحالات؛ وفي حالات أخرى كُتبت بمبرمجة ENE باستخدام سوفتوير EC مستخرج من ملف بايوس MSI."},
{id:"KB926",mk:"ENE",chip:"KB926QF (B0, C0, D3, E0)",pkg:"LQFP-128",brands:"Acer, HP Compaq, Toshiba, Dell, Lenovo (about 2008 to 2012)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",q:["KB926"],
 en:"8051 EC that runs from the shared BIOS SPI chip. A new KB926 needs no programming. If the EC code is corrupt, write a full BIOS dump for the board to the SPI chip.",
 ar:"شريحة EC بمعالج 8051 تعمل من شريحة البايوس SPI المشتركة. شريحة KB926 الجديدة لا تحتاج برمجة. إذا كان كود الـ EC تالفاً فاكتب ملف بايوس كامل للوحة على شريحة SPI."},
{id:"KB930",mk:"ENE",chip:"KB930QF (A1, A2)",pkg:"LQFP-128",brands:"Acer Aspire, HP, Lenovo, Toshiba (about 2011 to 2014)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",q:["KB930"],
 en:"Runs from the external BIOS chip, which you reflash directly (KB case HP Pavilion 440 G1 notes).",
 ar:"تعمل من شريحة البايوس الخارجية، والتي تبرمجها مباشرة (ملاحظات حالة HP Pavilion 440 G1 في القاعدة)."},
{id:"KB3926",mk:"ENE",chip:"KB3926QF (C0, D2)",pkg:"LQFP-128",brands:"HP Compaq Presario, Acer, ASUS, Dell (about 2007 to 2010)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",u:1,q:["KB3926"],
 en:"Older 8051 EC; firmware believed to be in the shared BIOS chip. KB case: Compaq CQ61 started with a donor EC fitted, with no programming.",
 ar:"شريحة EC قديمة بمعالج 8051؛ يُعتقد أن السوفتوير في شريحة البايوس المشتركة. حالة في القاعدة: Compaq CQ61 اشتغل بشريحة EC من لوحة متبرعة بدون برمجة."},
{id:"KB3930",mk:"ENE",chip:"KB3930QF, KB3940Q",pkg:"LQFP-128",brands:"MSI, Acer, Dell Wyse (about 2012 to 2016)",fw:"ext",size:"?",m:"spi",u:1,q:["KB3930","KB3940"],
 en:"Not confirmed. Believed to run from the shared SPI chip like KB926. KB case: MSI GE70 started with a donor-board chip.",
 ar:"غير مؤكد. يُعتقد أنها تعمل من شريحة SPI المشتركة مثل KB926. حالة في القاعدة: MSI GE70 اشتغل بشريحة من لوحة متبرعة."},
// ---- ITE ----
{id:"IT85XX-EXT",mk:"ITE",chip:"IT8502E, IT8510E, IT8512E, IT8518E",pkg:"LQFP-128",brands:"Netbooks, Acer, Lenovo, Toshiba, Gigabyte (about 2008 to 2012)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",q:["IT8502","IT8510","IT8512","IT8518"],
 en:"Older 8051 ITE ECs that share the BIOS SPI chip (flashrom it85spi). Fix bad EC code by writing the BIOS dump.",
 ar:"شرائح ITE قديمة بمعالج 8051 تتشارك شريحة البايوس SPI (flashrom it85spi). أصلح كود الـ EC التالف بكتابة ملف البايوس."},
{id:"IT8586",mk:"ITE",chip:"IT8580E, IT8585E, IT8586E, IT8587E",pkg:"LQFP-128",brands:"Lenovo IdeaPad G40/G50, Z50, Yoga 530, Acer Aspire E1, HP (about 2013 to 2018)",fw:"int",size:"128 KB ?",m:"itekb",u:1,q:["IT8580","IT8585","IT8586","IT8587"],
 en:"Programmed through the keyboard connector in the programmer's ITE mode, with the board model picked in the software (KB case Lenovo G50-70, NM-A272: read, back up, write). Pre-programmed chips from a seller also work (KB case Lenovo 17\"). Size not confirmed.",
 ar:"تُبرمج عبر سوكت الكيبورد في وضع ITE في المبرمجة مع اختيار موديل اللوحة في البرنامج (حالة Lenovo G50-70 NM-A272 في القاعدة: قراءة، نسخة احتياطية، كتابة). الشرائح المبرمجة من البائع تعمل أيضاً. الحجم غير مؤكد."},
{id:"IT8987",mk:"ITE",chip:"IT8987E, IT8987VG",pkg:"LQFP (E) or BGA (VG)",brands:"ASUS TUF and VivoBook, Acer Swift, HP 14/15 (about 2017 to 2022)",fw:"int",size:"?",m:"itekb",q:["IT8987"],
 en:"Program in circuit through the keyboard connector (RT809F + PEB-1, \"IT8XXX_ISP\", KSO/KSI lines; Badcaps, ASUS FX506L) or on an adapter before fitting. KB case: Acer Swift SF315, the first replacement chip would not take the program, the second did.",
 ar:"تُبرمج على اللوحة عبر سوكت الكيبورد (RT809F مع PEB-1، وضع \"IT8XXX_ISP\"، خطوط KSO/KSI؛ Badcaps، ASUS FX506L) أو على محوّل قبل التركيب. حالة في القاعدة: Acer Swift SF315، الشريحة البديلة الأولى رفضت البرمجة والثانية قبلتها."},
{id:"IT8995",mk:"ITE",chip:"IT8995E, IT8996E, IT8885E",pkg:"BGA or LQFP",brands:"ASUS X540, X553, VivoBook; Lenovo (about 2015 to 2020)",fw:"int",size:"?",m:"itekb",u:1,q:["IT8995","IT8996","IT8885"],
 en:"Not confirmed. Believed to have internal flash like IT8987. KB case ASUS X553S: a new chip from China was fitted.",
 ar:"غير مؤكد. يُعتقد أن لها ذاكرة داخلية مثل IT8987. حالة في القاعدة ASUS X553S: رُكبت شريحة جديدة من الصين."},
{id:"IT5570",mk:"ITE",chip:"IT5570E/VG, IT5571E/VG (-128, -256)",pkg:"BGA (VG) or LQFP (E)",brands:"ASUS TUF, ZenBook, ROG; Lenovo Legion; Intel NUC; mini PCs (about 2019 onward)",fw:"int",size:"128 KB or 256 KB (the -128 / -256 suffix)",m:"itesmb",q:["IT5570","IT5571"],
 en:"Newer ITE RISC EC with internal e-flash; the suffix gives the size. RT809H does not program IT5xxx through the keyboard connector, only over SMBus (Badcaps). KB case ASUS TUF FA507: a pre-programmed IT5570VG made it boot.",
 ar:"شريحة ITE حديثة بمعالج RISC وذاكرة e-flash داخلية؛ اللاحقة تعطي الحجم. RT809H لا يبرمج سلسلة IT5xxx عبر سوكت الكيبورد، فقط عبر SMBus (Badcaps). حالة في القاعدة ASUS TUF FA507: شريحة IT5570VG مبرمجة مسبقاً جعلته يقلع."},
{id:"IT8226",mk:"ITE",chip:"IT8226E",pkg:"?",brands:"Lenovo IdeaPad (KB cases)",fw:"int",size:"?",m:"other",u:1,q:["IT8226"],
 en:"Not confirmed. Called the super I/O in two Lenovo KB cases; whether it holds firmware is not known yet.",
 ar:"غير مؤكد. سُميت Super I/O في حالتين للينوفو في القاعدة؛ لا نعرف بعد إن كانت تحمل سوفتوير."},
{id:"IT83XX",mk:"ITE",chip:"IT8320, IT81xxx, IT82xx2",pkg:"BGA / QFN",brands:"Chromebooks (Google EC firmware)",fw:"int",size:"512 KB to 1 MB",m:"itesmb",u:1,q:["IT8320","IT81\\d{3}","IT82\\d{3}"],
 en:"Reflashed over I2C after special waveforms on the clock and data lines (Chromium iteflash with a Servo or CCD). Size from the Zephyr board pages, not confirmed per model.",
 ar:"تُبرمج عبر I2C بعد إرسال إشارات خاصة على خطي الساعة والبيانات (iteflash من Chromium مع Servo أو CCD). الحجم من صفحات Zephyr وغير مؤكد لكل موديل."},
// ---- Nuvoton / Winbond ----
{id:"WPCE775",mk:"Winbond (Nuvoton)",chip:"WPCE773, WPCE775",pkg:"LQFP-128",brands:"Dell Inspiron/Latitude, Lenovo, Samsung (about 2008 to 2011)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",q:["WPCE77"],
 en:"CR16 EC that shares the BIOS SPI chip (flashrom wpce775x). Rewrite the full BIOS dump to fix EC code.",
 ar:"شريحة EC بمعالج CR16 تتشارك شريحة البايوس SPI (flashrom wpce775x). اكتب ملف البايوس كاملاً لإصلاح كود الـ EC."},
{id:"NPCE7",mk:"Nuvoton",chip:"NPCE781, NPCE791, NPCE795, NPCE885",pkg:"LQFP-128 / BGA",brands:"Dell, Lenovo, HP (about 2010 to 2015)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",u:1,q:["NPCE7\\d\\d","NPCE885"],
 en:"Not confirmed per model. Successors of WPCE775, believed to run from the shared BIOS chip.",
 ar:"غير مؤكد لكل موديل. خلفاء WPCE775، ويُعتقد أنها تعمل من شريحة البايوس المشتركة."},
{id:"NPCE2",mk:"Nuvoton",chip:"NPCE285, NPCE288, NPCE388",pkg:"LQFP-128 / BGA",brands:"HP ProBook, EliteBook, Pavilion, Envy (about 2013 to 2018)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",u:1,q:["NPCE2\\d\\d","NPCE388"],
 en:"On HP boards the EC firmware is part of the BIOS SPI image (HP Sure Start keeps a copy). Replace the chip, then write the full BIOS dump for the board if the EC code is bad. Confirm per model.",
 ar:"في لوحات HP يكون سوفتوير الـ EC جزءاً من ملف البايوس SPI (HP Sure Start تحتفظ بنسخة). بدّل الشريحة ثم اكتب ملف البايوس الكامل للوحة إذا كان كود الـ EC تالفاً. تحقق لكل موديل."},
{id:"NPCE5",mk:"Nuvoton",chip:"NPCE585, NPCE586, NPCE985",pkg:"BGA",brands:"HP ZBook, EliteBook G3 to G6, Lenovo (about 2015 onward)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",u:1,q:["NPCE5\\d\\d","NPCE9\\d\\d","NPCE\\b"],
 en:"Not confirmed. Believed to run from the BIOS chip on HP. KB case HP ZBook 15 G3: two eBay replacement chips were shorted; the original chip refitted cleared the short.",
 ar:"غير مؤكد. يُعتقد أنها تعمل من شريحة البايوس في HP. حالة في القاعدة HP ZBook 15 G3: شريحتان بديلتان من eBay كانتا في شورت؛ إعادة الشريحة الأصلية أزالت الشورت."},
{id:"NPCX",mk:"Nuvoton",chip:"NPCX796F, NPCX797, NPCX993, NPCX4",pkg:"BGA / QFN",brands:"Chromebooks, Dell Latitude, Lenovo (about 2018 onward)",fw:"int",size:"512 KB to 1 MB (F = flash in package)",m:"npcx",u:1,q:["NPCX"],
 en:"Flash is inside the package (the F suffix). Chromebooks reflash it with flash_ec through a Servo or over UART; repair shops usually fit a pre-programmed chip. Pins not confirmed.",
 ar:"الذاكرة داخل الغلاف (اللاحقة F). أجهزة Chromebook تبرمجها بأداة flash_ec عبر Servo أو UART؛ محلات الصيانة غالباً تركّب شريحة مبرمجة. الأرجل غير مؤكدة."},
// ---- SMSC / Microchip ----
{id:"KBC1126",mk:"SMSC (Microchip)",chip:"KBC1098, KBC1126",pkg:"LQFP-128",brands:"HP EliteBook and ProBook up to Ivy Bridge (about 2009 to 2013)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",q:["KBC1\\d{3}"],
 en:"BIOS and EC firmware share one SPI chip (coreboot). Rewrite the full BIOS dump; HP Rompaq carries the EC image.",
 ar:"البايوس وسوفتوير الـ EC يتشاركان شريحة SPI واحدة (coreboot). اكتب ملف البايوس كاملاً؛ ملف HP Rompaq يحتوي صورة الـ EC."},
{id:"MEC13",mk:"SMSC (Microchip)",chip:"MEC1308, MEC1310, MEC1322",pkg:"LQFP / QFN",brands:"Samsung, Chromebooks, Lenovo (about 2010 to 2015)",fw:"ext",size:"EC block in the BIOS chip",m:"spi",u:1,q:["MEC13\\d\\d"],
 en:"Believed to load from the shared SPI chip (flashrom mec1308). KB case Samsung R530 mentions the chip only.",
 ar:"يُعتقد أنها تُحمّل من شريحة SPI المشتركة (flashrom mec1308). حالة Samsung R530 في القاعدة تذكر الشريحة فقط."},
{id:"MEC14",mk:"SMSC (Microchip)",chip:"MEC1404, MEC1406, MEC1416",pkg:"?",brands:"Dell, HP (about 2011 to 2015)",fw:"int",size:"?",m:"jtag",u:1,q:["MEC14\\d\\d"],
 en:"Not confirmed: package, flash and method still to be checked. Treat as needing a programmed chip until proven.",
 ar:"غير مؤكد: الغلاف والذاكرة والطريقة ما زالت للتحقق. اعتبرها تحتاج شريحة مبرمجة حتى يثبت العكس."},
{id:"MEC16",mk:"SMSC (Microchip)",chip:"MEC1609, MEC1619, MEC1633, MEC1641, MEC1653, MEC1663",pkg:"LQFP / WFBGA",brands:"Lenovo ThinkPad (T, X, X1; about 2013 onward), Dell Latitude",fw:"mix",size:"? (dump range 0x48000 on MEC1641)",m:"jtag",u:1,q:["MEC16\\d\\d"],
 en:"Flash belongs to the EC and is read and written over JTAG (mec16xx-util with an FT232H, or OpenOCD / J-Link). The maker's BIOS update usually rewrites the EC while it still runs. Confirm per model.",
 ar:"الذاكرة تابعة للـ EC وتُقرأ وتُكتب عبر JTAG (mec16xx-util مع FT232H، أو OpenOCD / J-Link). تحديث البايوس من الشركة عادة يعيد كتابة الـ EC ما دامت تعمل. تحقق لكل موديل."},
{id:"MEC50",mk:"SMSC (Microchip)",chip:"MEC5035, MEC5045, MEC5055, MEC5075, MEC5085",pkg:"?",brands:"Dell Latitude E-series (E6x10 to E6x40; about 2009 to 2014)",fw:"int",size:"?",m:"jtag",u:1,q:["MEC50\\d\\d"],
 en:"Not confirmed. Dell's own EC parts; believed to hold firmware inside. Dell BIOS updates carry the EC image.",
 ar:"غير مؤكد. شرائح EC خاصة بـ Dell؛ يُعتقد أن السوفتوير بداخلها. تحديثات بايوس Dell تحمل صورة الـ EC."},
{id:"MEC15",mk:"Microchip",chip:"MEC1515, MEC1521, MEC152x",pkg:"WFBGA / QFN",brands:"Dell Inspiron, Vostro, G-series (about 2019 onward)",fw:"mix",size:"?",m:"jtag",q:["MEC15\\d\\d"],
 en:"A replacement MEC has internal firmware and needs a programmer (KB case: Dell gaming laptop returned unfixed). The Dell BIOS update can rewrite it while the EC still runs.",
 ar:"شريحة MEC البديلة لها سوفتوير داخلي وتحتاج مبرمجة (حالة في القاعدة: لابتوب Dell للألعاب أُعيد بدون إصلاح). تحديث بايوس Dell يستطيع إعادة كتابتها ما دامت الـ EC تعمل."},
{id:"MEC17",mk:"Microchip",chip:"MEC1701, MEC172x",pkg:"WFBGA",brands:"Dell, Chromebooks, Intel reference boards (about 2018 onward)",fw:"ext",size:"Loaded from SPI flash",m:"spi",u:1,q:["MEC17\\d\\d"],
 en:"Boots from SPI flash into internal SRAM (datasheet); the flash can be the shared BIOS chip or the EC's own SPI chip, depending on the board.",
 ar:"تقلع من ذاكرة SPI إلى ذاكرة SRAM داخلية (ورقة البيانات)؛ الذاكرة قد تكون شريحة البايوس المشتركة أو شريحة SPI خاصة بالـ EC حسب اللوحة."},
// ---- Apple and others ----
{id:"SMC-H8S",mk:"Renesas (Apple SMC)",chip:"H8S/2117 (F2117), H8S/2116",pkg:"BGA-145",brands:"MacBook, MacBook Pro, MacBook Air (about 2006 to 2012)",fw:"int",size:"internal",m:"smc",q:["H8S/21","F2117"],
 en:"For reference: the Mac SMC has internal flash. Apple updates it from macOS; repair shops fit a donor or pre-programmed chip for the same board. SMCTool does not support F2117.",
 ar:"للمرجع: شريحة SMC في الماك لها ذاكرة داخلية. Apple تحدثها من macOS؛ محلات الصيانة تركّب شريحة من لوحة متبرعة أو مبرمجة لنفس اللوحة. SMCTool لا يدعم F2117."},
{id:"SMC-LM4",mk:"TI (Apple SMC)",chip:"LM4FS1, LM4F (Stellaris), TM4C",pkg:"BGA-157 (LM4F), BGA-168 (TM4C)",brands:"MacBook Pro and Air (about 2013 to 2017), Mac mini",fw:"int",size:"internal",m:"smc",q:["LM4F","TM4C"],
 en:"Internal flash. SMCTool (archived) flashed LM4F BGA157 SMCs from an EFI USB stick with a per-board .nsh payload; TM4C is not supported. Otherwise fit a chip from a same-board donor.",
 ar:"ذاكرة داخلية. أداة SMCTool (مؤرشفة) كانت تبرمج LM4F BGA157 من فلاشة EFI بملف .nsh لكل لوحة؛ TM4C غير مدعومة. غير ذلك ركّب شريحة من لوحة متبرعة بنفس الرقم."},
{id:"SMC-T2",mk:"Apple",chip:"T2 and Apple silicon (M1 onward)",pkg:"inside the SoC",brands:"Macs 2018 onward",fw:"int",size:"inside the SoC",m:"smc",q:[],
 en:"No separate SMC chip: the SMC runs inside the T2 or the Apple silicon chip. Firmware is restored with Apple Configurator (DFU revive / restore) from a second Mac.",
 ar:"لا توجد شريحة SMC منفصلة: الـ SMC تعمل داخل T2 أو شريحة Apple silicon. يُستعاد السوفتوير بأداة Apple Configurator (DFU revive / restore) من جهاز ماك آخر."},
{id:"H8S-TP",mk:"Renesas",chip:"H8S/2161B, H8S/2117 (ThinkPad)",pkg:"LQFP / BGA",brands:"IBM / Lenovo ThinkPad T4x, R5x, T6x, X6x, x20 series",fw:"mix",size:"internal",m:"other",u:1,q:["H8S/216"],
 en:"Internal flash, rated for few rewrites (ThinkWiki: 100 guaranteed). The ThinkPad BIOS update rewrites the EC; a dead chip is swapped from a donor.",
 ar:"ذاكرة داخلية بعدد قليل من مرات إعادة الكتابة (ThinkWiki: 100 مضمونة). تحديث بايوس ThinkPad يعيد كتابة الـ EC؛ والشريحة التالفة تُبدل من لوحة متبرعة."}
];

const M={
 en:{edi:"ENE EDI through the keyboard connector",itekb:"ITE ISP through the keyboard connector",itesmb:"ITE SMBus (I2C) debug port",jtag:"JTAG (debug port)",spi:"Program the BIOS SPI chip",smc:"Apple SMC",npcx:"Nuvoton ISP",other:"Board-specific"},
 ar:{edi:"واجهة ENE EDI عبر سوكت الكيبورد",itekb:"برمجة ITE ISP عبر سوكت الكيبورد",itesmb:"منفذ تصحيح ITE عبر SMBus (I2C)",jtag:"JTAG (منفذ التصحيح)",spi:"برمجة شريحة البايوس SPI",smc:"Apple SMC",npcx:"برمجة Nuvoton ISP",other:"حسب اللوحة"}};
/* the plain "is it programmable?" line (owner's request, 26 Nov 2026) */
const P={
 en:{yes:"Programmable: YES",no:"Programmable: NO (not programmed directly)",
  int:"Program the EC chip itself ({m}). A new chip comes blank: program it, or buy one pre-programmed for your board number.",
  mix:"Program the EC chip itself ({m}). The maker's BIOS update can also rewrite it while the EC still runs.",
  ext:"The firmware comes from the BIOS chip. A new EC chip works without programming; if the EC code is bad, write a good full BIOS dump for the board.",
  smc:"Firmware is inside the SMC, but there is no common shop programmer for it: fit a pre-programmed or donor chip from the same board number (Apple updates it from macOS).",
  soc:"No separate chip to program: the SMC is inside the T2 / Apple silicon chip. Restore it with Apple Configurator (DFU revive or restore).",
  unc:"Not confirmed for this chip."},
 ar:{yes:"قابلة للبرمجة: نعم",no:"قابلة للبرمجة: لا (لا تُبرمج مباشرة)",
  int:"برمج شريحة الـ EC نفسها ({m}). الشريحة الجديدة تأتي فارغة: برمجها، أو اشترِ شريحة مبرمجة لرقم لوحتك.",
  mix:"برمج شريحة الـ EC نفسها ({m}). تحديث البايوس من الشركة يستطيع أيضاً إعادة كتابتها ما دامت الـ EC تعمل.",
  ext:"السوفتوير يأتي من شريحة البايوس. شريحة EC الجديدة تعمل بدون برمجة؛ وإذا كان كود الـ EC تالفاً فاكتب ملف بايوس كامل وسليم للوحة.",
  smc:"السوفتوير داخل شريحة SMC، لكن لا توجد مبرمجة شائعة لها في محلات الصيانة: ركّب شريحة مبرمجة أو من لوحة متبرعة بنفس رقم اللوحة (Apple تحدثها من macOS).",
  soc:"لا توجد شريحة منفصلة للبرمجة: الـ SMC داخل شريحة T2 / Apple silicon. استعدها بأداة Apple Configurator (DFU revive أو restore).",
  unc:"غير مؤكد لهذه الشريحة."}};
function prog(r,l){l=l=="ar"?"ar":"en";const p=P[l];
 const yes=r.id=="SMC-T2"?false:r.fw!="ext";
 const key=r.id=="SMC-T2"?"soc":r.m=="smc"?"smc":r.fw;
 return{yes,short:yes?p.yes:p.no,text:p[key].replace("{m}",M[l][r.m]||"")+(r.u?" "+p.unc:"")}}
function find(k){k=String(k||"").replace(/^(ENE|ITE|NUVOTON|WINBOND|SMSC|MICROCHIP)\s+/i,"").trim();if(k.replace(/[^A-Za-z0-9]/g,"").length<4)return null;
 return R.find(r=>r.q&&r.q.some(p=>new RegExp("^("+p+")","i").test(k)))||null}
window.ECCHIPS={rows:R,methods:M,prog,find};
})();
