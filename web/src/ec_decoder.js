/* Shubietah EC firmware decoder (runs in the browser, nothing is uploaded).
   Adds the "EC firmware" tab to biosme.html:
   - detects the EC chip family (ITE, ENE, Nuvoton/Winbond, Microchip/SMSC MEC)
   - checks the file: Good / Suspicious / Corrupted, with the reasons
   - pulls out version, board/project and vendor strings
   - compares two EC dumps (e.g. against a known-good file)
   - finds an EC firmware inside a full BIOS image and decodes it
   A file check cannot prove the EC will run on the board; it catches bad reads,
   erased or wrong files and damaged data. */
(function(){
"use strict";
const KB=1024;
const LANG=(function(){try{const q=new URLSearchParams(location.search).get("lang");if(q==="ar"||q==="en")return q;return localStorage.getItem("kblang")==="ar"?"ar":"en";}catch(e){return "en";}})();
let lang=LANG;

// ---------- strings ----------
const S={
en:{
 tab:"EC firmware",
 help:"Check an EC (keyboard controller) firmware dump: chip family, version and board strings, and whether the file looks good or corrupted. You can also compare it with a known-good file. Runs in your browser; nothing is uploaded.",
 drop:"Drop an EC dump here (.bin .rom) or click to choose",
 dropB:"Known-good file to compare (optional): drop or click",
 none:"no file loaded",
 good:"GOOD",sus:"SUSPICIOUS",bad:"CORRUPTED",
 goodL:"The file looks like a healthy EC firmware.",
 susL:"The file has problems worth checking before you flash it.",
 badL:"The file is damaged, empty or not a usable EC firmware. Do not flash it.",
 honest:"This is a check of the file only. It catches bad reads, erased or wrong files and damaged data, but it cannot prove the EC will start on the board. Always keep the original dump.",
 reasons:"Why",chip:"EC chip",conf:"confidence",size:"Size",used:"Data used",sha:"SHA-256",
 strs:"Strings found in the firmware",ver:"Version",board:"Board / project",vendor:"Vendor / copyright",date:"Date",other:"Other",
 filter:"Filter strings…",all:"All readable text",
 cmp:"Compare with known-good",cmpNone:"Load a second EC file to compare.",
 identical:"The two files are identical.",
 differ:"{0} bytes differ ({1}% of the file) in {2} places.",
 sameVer:"Both files carry the same version strings, so the differences are likely damage or saved settings.",
 diffVer:"The files carry different version strings: they are different firmware releases.",
 firstDiff:"First differences",onlyA:"Only in this file",onlyB:"Only in the known-good file",
 inBios:"EC firmware found inside this BIOS image",inBiosNone:"No EC firmware found inside this image (normal for most Intel boards: the EC has its own chip).",
 decodeIt:"Check this EC part →",saveIt:"Download EC part",at:"at",
 unknown:"Unknown EC family",
 prog:"Programmable?",progNone:"Read the marking on the EC chip and look it up in the EC chip reference: some chips are programmed directly, others take their firmware from the BIOS chip.",ecref:"EC chip reference",
 lang:"عربي",theme:"Light / dark",
 fam_ite:"ITE IT85xx / IT87xx / IT89xx / IT55xx (8051)",
 fam_ene:"ENE KB9012 / KB9010 / KB930 / KB926 / KB9022 (8051)",
 fam_npce:"Nuvoton NPCE / NPCX (also Winbond WPCE)",
 fam_mec:"Microchip / SMSC MEC",
 fam_8051:"8051-based EC (ENE or ITE, no signature found)",
 hi:"high",med:"medium",lo:"low",
 // reasons
 r_empty:"The file is empty or too small to be an EC firmware ({0}).",
 r_blank:"The whole file is {0}: the chip is erased or the read failed.",
 r_boot_blank:"The first 4 KB (where the EC starts) is empty. The EC cannot start from this file.",
 r_size_ok:"Size {0} is a normal EC size{1}.",
 r_size_odd:"Size {0} is not a normal EC size. The read may be cut short or the file is not a plain EC dump.",
 r_size_small:"Size {0} is smaller than this chip family normally uses ({1}). The file may be cut short.",
 r_truncated:"The data runs right up to the last byte with no empty space at the end. Combined with the size, the file looks cut short.",
 r_mirror:"The second half is an exact copy of the first half. It was read with the wrong chip size; the real firmware is the first {0}.",
 r_mirror4:"The file is the same block repeated {0} times. It was read with the wrong chip size.",
 r_used:"{0}% of the file holds data, the rest is empty (normal for EC firmware).",
 r_used_low:"Only {0}% of the file holds data. That is very little for an EC firmware; it may be partly erased.",
 r_zero_blocks:"{0} of {1} blocks (4 KB) are all 00. A bad programmer contact often reads as 00.",
 r_stuck:"Data bit D{0} is always {1} in every byte. That points to a bad clip contact or a damaged chip, not a real firmware.",
 r_pattern:"{0} blocks are filled with a repeating pattern ({1}). That is a typical bad read.",
 r_entropy:"The data looks random (entropy {0} bits/byte). The file is encrypted, compressed or garbage.",
 r_sig_ok:"ITE signature found at {0}.",
 r_sig_missing:"Looks like ITE firmware but the ITE signature (A5 A5 … 85 12 5A 5A) is missing. ITE ECs will not start without it.",
 r_sig_bad:"ITE signature at {0} is damaged.",
 r_reset_ok:"The 8051 start jump at 0x0000 points to {0}, which holds code.",
 r_reset_bad:"The 8051 start jump at 0x0000 is missing or points to empty space ({0}). The EC will not start.",
 r_npcx_ok:"Nuvoton firmware header found at {0}.",
 r_mec_ok:"Microchip MEC boot header ({1}) found at {0}.",
 r_ver:"Version string: {0}",
 r_nover:"No version string found. Not always a problem, but it makes it hard to confirm the file.",
 r_chip_unknown:"The EC chip family could not be recognised from the file.",
 r_bios_chip:"A UEFI firmware volume starts at {0}, so this file is a BIOS flash chip (for example the second chip of a two-chip board), not EC firmware. Check it in the BIOS analysis instead.",
 r_nocksum:"This EC format has no checksum that can be checked from the file, so the result is based on the signature and the structure.",
 r_ffhole:"{0} empty 4 KB blocks sit in the middle of the code area. Can be normal, but a big hole may be an incomplete write."
},
ar:{
 tab:"برنامج EC",
 help:"افحص ملف برنامج EC (متحكم لوحة المفاتيح): نوع الشريحة، نصوص الإصدار واللوحة، وهل الملف سليم أم تالف. يمكنك أيضاً مقارنته بملف سليم معروف. يعمل داخل المتصفح ولا يُرفع أي شيء.",
 drop:"اسحب ملف EC هنا (.bin .rom) أو انقر للاختيار",
 dropB:"ملف سليم للمقارنة (اختياري): اسحبه أو انقر",
 none:"لم يتم تحميل ملف",
 good:"سليم",sus:"مشكوك فيه",bad:"تالف",
 goodL:"الملف يبدو برنامج EC سليماً.",
 susL:"في الملف مشاكل يجب فحصها قبل البرمجة.",
 badL:"الملف تالف أو فارغ أو ليس برنامج EC صالحاً. لا تبرمجه.",
 honest:"هذا فحص للملف فقط. يكشف القراءة الخاطئة والملفات الممسوحة أو الخاطئة والبيانات التالفة، لكنه لا يضمن أن الـ EC سيعمل على اللوحة. احتفظ دائماً بالنسخة الأصلية.",
 reasons:"الأسباب",chip:"شريحة EC",conf:"درجة الثقة",size:"الحجم",used:"البيانات المستخدمة",sha:"SHA-256",
 strs:"النصوص الموجودة في البرنامج",ver:"الإصدار",board:"اللوحة / المشروع",vendor:"الشركة / الحقوق",date:"التاريخ",other:"أخرى",
 filter:"تصفية النصوص…",all:"كل النصوص المقروءة",
 cmp:"مقارنة مع ملف سليم",cmpNone:"حمّل ملف EC ثانياً للمقارنة.",
 identical:"الملفان متطابقان.",
 differ:"{0} بايت مختلفة ({1}% من الملف) في {2} موضع.",
 sameVer:"الملفان يحملان نفس نصوص الإصدار، لذا الاختلافات غالباً تلف أو إعدادات محفوظة.",
 diffVer:"الملفان يحملان إصدارات مختلفة: هما نسختان مختلفتان من البرنامج.",
 firstDiff:"أول الاختلافات",onlyA:"موجود في هذا الملف فقط",onlyB:"موجود في الملف السليم فقط",
 inBios:"تم العثور على برنامج EC داخل ملف البايوس",inBiosNone:"لم يتم العثور على برنامج EC داخل هذا الملف (طبيعي في أغلب لوحات Intel لأن للـ EC شريحة مستقلة).",
 decodeIt:"افحص جزء EC ←",saveIt:"تنزيل جزء EC",at:"عند",
 unknown:"نوع EC غير معروف",
 lang:"English",theme:"فاتح / داكن",
 fam_ite:"ITE IT85xx / IT87xx / IT89xx / IT55xx (8051)",
 fam_ene:"ENE KB9012 / KB9010 / KB930 / KB926 / KB9022 (8051)",
 fam_npce:"Nuvoton NPCE / NPCX (وأيضاً Winbond WPCE)",
 prog:"هل تُبرمج؟",progNone:"اقرأ الكتابة على شريحة الـ EC وابحث عنها في مرجع شرائح EC: بعض الشرائح تُبرمج مباشرة، وبعضها يأخذ السوفتوير من شريحة البايوس.",ecref:"مرجع شرائح EC",
 fam_mec:"Microchip / SMSC MEC",
 fam_8051:"EC يعمل بمعالج 8051 (ENE أو ITE، بدون توقيع)",
 hi:"عالية",med:"متوسطة",lo:"منخفضة",
 r_empty:"الملف فارغ أو صغير جداً ليكون برنامج EC ({0}).",
 r_blank:"الملف كله {0}: الشريحة ممسوحة أو فشلت القراءة.",
 r_boot_blank:"أول 4 كيلوبايت (حيث يبدأ الـ EC) فارغة. لن يعمل الـ EC من هذا الملف.",
 r_size_ok:"الحجم {0} حجم طبيعي لبرنامج EC{1}.",
 r_size_odd:"الحجم {0} ليس حجماً طبيعياً لبرنامج EC. قد تكون القراءة ناقصة أو الملف ليس ملف EC خاماً.",
 r_size_small:"الحجم {0} أصغر مما تستخدمه هذه الشريحة عادة ({1}). قد يكون الملف ناقصاً.",
 r_truncated:"البيانات تمتد حتى آخر بايت بدون مساحة فارغة في النهاية. مع الحجم، الملف يبدو ناقصاً.",
 r_mirror:"النصف الثاني نسخة مطابقة للنصف الأول. تمت القراءة بحجم شريحة خاطئ؛ البرنامج الحقيقي هو أول {0}.",
 r_mirror4:"الملف هو نفس الكتلة مكررة {0} مرات. تمت القراءة بحجم شريحة خاطئ.",
 r_used:"{0}% من الملف بيانات والباقي فارغ (طبيعي في برامج EC).",
 r_used_low:"فقط {0}% من الملف بيانات. هذا قليل جداً لبرنامج EC؛ قد يكون ممسوحاً جزئياً.",
 r_zero_blocks:"{0} من {1} كتلة (4 كيلوبايت) كلها 00. سوء تلامس المبرمجة يقرأ غالباً 00.",
 r_stuck:"خط البيانات D{0} دائماً {1} في كل البايتات. هذا يدل على سوء تلامس الملقط أو شريحة تالفة، وليس برنامجاً حقيقياً.",
 r_pattern:"{0} كتلة مملوءة بنمط متكرر ({1}). هذه قراءة خاطئة نموذجية.",
 r_entropy:"البيانات تبدو عشوائية (إنتروبيا {0} بت/بايت). الملف مشفر أو مضغوط أو تالف.",
 r_sig_ok:"تم العثور على توقيع ITE عند {0}.",
 r_sig_missing:"يبدو برنامج ITE لكن توقيع ITE (A5 A5 … 85 12 5A 5A) مفقود. شرائح ITE لا تعمل بدونه.",
 r_sig_bad:"توقيع ITE عند {0} تالف.",
 r_reset_ok:"قفزة بدء 8051 عند 0x0000 تشير إلى {0} وفيها كود.",
 r_reset_bad:"قفزة بدء 8051 عند 0x0000 مفقودة أو تشير إلى مساحة فارغة ({0}). لن يعمل الـ EC.",
 r_npcx_ok:"تم العثور على ترويسة برنامج Nuvoton عند {0}.",
 r_mec_ok:"تم العثور على ترويسة إقلاع Microchip MEC ({1}) عند {0}.",
 r_ver:"نص الإصدار: {0}",
 r_nover:"لم يتم العثور على نص إصدار. ليست مشكلة دائماً، لكنها تصعّب التأكد من الملف.",
 r_chip_unknown:"تعذر التعرف على نوع شريحة EC من الملف.",
 r_bios_chip:"يبدأ مجلد برنامج UEFI عند {0}، لذا هذا الملف شريحة BIOS (مثل الشريحة الثانية في لوحة بشريحتين) وليس برنامج EC. افحصه في تحليل BIOS بدلاً من ذلك.",
 r_nocksum:"هذا النوع من برامج EC لا يحتوي على checksum يمكن فحصه من الملف، لذا النتيجة مبنية على التوقيع والبنية.",
 r_ffhole:"{0} كتلة فارغة (4 كيلوبايت) في وسط منطقة الكود. قد يكون طبيعياً، لكن الفراغ الكبير قد يعني كتابة ناقصة."
}};
function t(k,...a){let s=(S[lang][k]!==undefined?S[lang][k]:S.en[k])||k;a.forEach((v,i)=>{s=s.split("{"+i+"}").join(v);});return s;}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const hx=(v,w=0)=>"0x"+(v>>>0).toString(16).toUpperCase().padStart(w,"0");
function human(n){if(n>=1048576&&n%1048576===0)return (n/1048576)+" MB";if(n>=1024&&n%1024===0)return (n/1024)+" KB";if(n>=1024)return (n/1024).toFixed(1)+" KB";return n+" B";}

// ---------- low level ----------
function find(d,pat,start=0,end=d.length){const n=pat.length;end=Math.min(end,d.length)-n;outer:for(let i=start;i<=end;i++){if(d[i]!==pat[0])continue;for(let j=1;j<n;j++)if(d[i+j]!==pat[j])continue outer;return i;}return -1;}
const bytes=s=>[...s].map(c=>c.charCodeAt(0));
function allSame(d,s,e,v){for(let i=s;i<e;i++)if(d[i]!==v)return false;return true;}
function entropy(d){const c=new Array(256).fill(0);for(let i=0;i<d.length;i++)c[d[i]]++;let e=0;for(const x of c)if(x){const p=x/d.length;e-=p*Math.log2(p);}return e;}
function eqRange(d,a,b,n){for(let i=0;i<n;i++)if(d[a+i]!==d[b+i])return false;return true;}
async function sha256(d){try{const h=await crypto.subtle.digest("SHA-256",d);return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,"0")).join("");}catch(e){return "(not available)";}}

function strings(d,min=5,cap=3000){const out=[];let s=-1;
  for(let i=0;i<=d.length;i++){const c=i<d.length?d[i]:0;const p=c>=0x20&&c<0x7F;
    if(p){if(s<0)s=i;}else{if(s>=0&&i-s>=min){out.push({off:s,text:String.fromCharCode.apply(null,d.subarray(s,Math.min(i,s+120)))});if(out.length>=cap)break;}s=-1;}}
  return out;}
const RX={
 ver:/(^|[^A-Za-z])(v|ver|version|rev|fw|ec)[\s:._-]*\d|^\d{1,3}\.\d{1,3}([._]\d{1,4}){0,2}[A-Za-z]?$|\b[0-9A-Z]{4}\d\d[A-Z]?WW\b|\b[0-9A-Z]{2,4}HT\d\d[A-Z]{1,2}\b|\bF\.\d{2}\b|\b\d{2}\.\d{2}\.\d{2}\b/i,
 board:/\b(LA-[A-Z0-9]{4,5}P?|NM-[A-Z]\d{3}|DA0[A-Z0-9]{5,}|DAZ[A-Z0-9]{4,}|6050A\d{5,}|448\.[0-9A-Z]{4,}|H000\d+|BA92-\d+|[A-Z]{2,4}\d{2,4}[A-Z]{0,2}\s?(MB|M\/B))\b|project|board|model|platform/i,
 vendor:/copyright|\(c\)|compal|quanta|wistron|inventec|pegatron|foxconn|lenovo|hewlett|\bhp\b|dell|asus|acer|msi|clevo|toshiba|samsung|ite tech|\bITE\b|\bENE\b|nuvoton|winbond|microchip|smsc|insyde|phoenix/i,
 date:/(20\d\d[\/.-][01]\d[\/.-][0-3]\d)|([01]?\d\/[0-3]?\d\/(20)?\d\d)|((Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+[0-3]?\d,?\s+20\d\d)/i};
function meaningful(s){const t=s.text.trim();if(t.length<5||/^(.)\1+$/.test(t))return false;const junk=(t.match(/[^A-Za-z0-9 ._:\/()\-,]/g)||[]).length;if(junk>Math.max(1,t.length*0.08))return false;const al=(t.match(/[A-Za-z0-9]/g)||[]).length;if(al<t.length*0.6)return false;const lw=(t.match(/[A-Za-z]{3,}|\d+\.\d+|[A-Z]{2,}\d|\d{4}/g)||[]).length;return lw>0;}
function classifyStrings(list){const g={ver:[],board:[],vendor:[],date:[],other:[]};
  for(const s0 of list){const s={off:s0.off,text:s0.text.replace(/^[^A-Za-z0-9]+/,"").trim()};if(!meaningful(s))continue;let k="other";if(RX.ver.test(s.text))k="ver";else if(RX.board.test(s.text))k="board";else if(RX.date.test(s.text))k="date";else if(RX.vendor.test(s.text))k="vendor";g[k].push(s);}
  return g;}

// ---------- family detection ----------
// ITE eFlash signature: A5 A5 A5 A5 A5 A5 A5 A5 85 12 5A 5A AA xx 55 55 (8-byte A5 run, sometimes 7)
function findIteSig(d,start=0,end=d.length){const pat=[0x85,0x12,0x5A,0x5A,0xAA];let p=start;
  // The A5 run is followed directly by 85 12 5A 5A AA, or by one chip-specific byte first
  // (seen as 94 on IT8987E and IT8995 dumps): A5 x7, 94, 85 12 5A 5A AA.
  const run=k=>{let a=0;for(;k>=0&&a<8&&d[k]===0xA5;k--)a++;return a;};
  while(true){const i=find(d,pat,p,end);if(i<0)return -1;let a=run(i-1);if(a>=6)return i-a;
    if(i>=1&&d[i-1]!==0xA5){a=run(i-2);if(a>=6)return i-1-a;}p=i+1;}}
function findIteSigLoose(d,end){/* damaged signature: A5 run of 6+ followed by something else, in first 4 KB */
  for(let i=0;i<Math.min(end,d.length)-8;i++){if(d[i]===0xA5&&d[i+1]===0xA5&&d[i+2]===0xA5&&d[i+3]===0xA5&&d[i+4]===0xA5&&d[i+5]===0xA5)return i;}return -1;}
const NPCX=[0x5E,0x4D,0x3B,0x2A];
// The 8051 core starts at 0x0000: LJMP (02 hh ll), SJMP (80 rr, relative to 0x0002) or AJMP
// (aaa00001 ll, inside the first 2 KB page). ENE KB9022 dumps start with SJMP to 0x0010 (80 0E),
// ITE IT8995 dumps with AJMP. Returns the target address, or -1.
function startJump(d){if(d.length<3)return -1;const op=d[0];
  if(op===0x02)return (d[1]<<8)|d[2];
  if(op===0x80)return 2+((d[1]<<24)>>24);
  if((op&0x1F)===0x01)return ((op>>5)<<8)|d[1];
  return -1;}
function detect(d,strs){const txt=strs.map(s=>s.text).join("\n");const hits=[];
  const ite=findIteSig(d,0,Math.min(d.length,0x10000));
  const npcx=find(d,NPCX,0,Math.min(d.length,0x10000));
  let mec=-1,mecTag="";for(const tg of ["PHCM","CSMS"]){const i=find(d,bytes(tg),0,Math.min(d.length,0x10000));if(i>=0){mec=i;mecTag=tg;break;}}
  const chip=(txt.match(/\b(IT8\d{3}[A-Z]?|IT5\d{3}[A-Z]?|KB9\d{2,3}[A-Z]?|KB3\d{3}|NPC[EX]\d{3}[A-Z]?|WPC[E]?\d{3}[A-Z]?|MEC\d{4}[A-Z]?|MEC\d{3})\b/)||[])[1]||"";
  const sj=startJump(d);const s8051=d.length>3&&sj>2&&sj<d.length;
  let fam=null,conf="lo";
  if(ite>=0){fam="ite";conf="hi";}
  else if(npcx>=0||/\bNPC[EX]|\bWPCE|nuvoton|winbond/i.test(txt)){fam="npce";conf=npcx>=0?"hi":"med";}
  else if(mec>=0||/\bMEC\d{3,4}|\bSMSC\b|microchip/i.test(txt)){fam="mec";conf=mec>=0?"hi":"med";}
  else if(/\bKB9\d{2,3}|\bKB3\d{3}|\bENE\b/.test(txt)){fam="ene";conf=s8051?"hi":"med";}
  else if(/\bIT8\d{3}|\bIT5\d{3}|ITE Tech/i.test(txt)){fam="ite";conf="med";}
  else if(s8051){fam="8051";conf="lo";}
  if(chip&&/^KB/.test(chip)&&fam==="8051"){fam="ene";conf="med";}
  return{fam,conf,chip,ite,npcx,mec,mecTag,s8051};}
const FAM_SIZES={ite:[64,128,256],ene:[64,128],npce:[128,256,512],mec:[128,256,320,512],"8051":[64,128]};
const STD=new Set([32,64,96,128,192,256,320,384,512,1024].map(k=>k*KB));

// ---------- the check ----------
async function analyzeEC(name,buf){const d=buf instanceof Uint8Array?buf:new Uint8Array(buf);
  const A={name,d,size:d.length,reasons:[],level:0};
  const R=(lvl,key,...a)=>{A.reasons.push({lvl,key,a});if(lvl>A.level)A.level=lvl;}; // 0 ok,1 warn,2 fail, -1 info
  A.sha=await sha256(d);
  if(d.length<4*KB){R(2,"r_empty",human(d.length));A.det={fam:null,conf:"lo"};A.groups=classifyStrings([]);A.strs=[];return A;}
  if(allSame(d,0,d.length,0xFF)){R(2,"r_blank","FF");}
  else if(allSame(d,0,d.length,0x00)){R(2,"r_blank","00");}
  if(A.level===2){A.det={fam:null,conf:"lo"};A.strs=[];A.groups=classifyStrings([]);return A;}
  // mirrored reads
  A.strs=strings(d);const det=A.det=detect(d,A.strs);
  let logical=d.length;
  for(const rep of [4,2]){if(d.length%rep)continue;const n=d.length/rep;let same=true;for(let r=1;r<rep&&same;r++)same=eqRange(d,0,r*n,n);
    if(same&&n>=16*KB){logical=n;if(rep===2)R(1,"r_mirror",human(n));else R(1,"r_mirror4",String(rep));break;}}
  const v=d.subarray(0,logical);
  if(logical!==d.length)A.strs=A.strs.filter(x=>x.off<logical);A.groups=classifyStrings(A.strs);
  // A BIOS chip saved under an EC name (e.g. chip 2 of a two-chip board): a UEFI firmware volume
  // header (_FVH at +0x28 of a 4 KB block). The EC checks below would only produce false alarms.
  for(let o=0;o+0x2C<=v.length;o+=0x1000)if(v[o+0x28]===0x5F&&v[o+0x29]===0x46&&v[o+0x2A]===0x56&&v[o+0x2B]===0x48){
    A.biosChip=o;R(1,"r_bios_chip",hx(o,4));A.logical=logical;A.blocks=[];return A;}
  // size
  const fs=FAM_SIZES[det.fam]||[];
  if(STD.has(logical)){R(0,"r_size_ok",human(logical),fs.length&&fs.includes(logical/KB)&&det.fam!=="8051"?" ("+t("fam_"+det.fam).split(" (")[0]+")":"");}
  else R(1,"r_size_odd",human(logical));
  if(fs.length&&logical<Math.min(...fs)*KB)R(1,"r_size_small",human(logical),fs.map(x=>x+" KB").join(" / "));
  // used data
  let used=0,last=-1;for(let i=0;i<v.length;i++)if(v[i]!==0xFF){used++;last=i;}
  A.used=used;A.lastData=last;const pct=Math.round(100*used/v.length);
  if(pct<3)R(2,"r_used_low",String(pct));else if(pct<8)R(1,"r_used_low",String(pct));else R(-1,"r_used",String(pct));
  if(!STD.has(logical)&&last>=v.length-16)R(1,"r_truncated");
  // boot block
  if(allSame(v,0,4*KB,0xFF)||allSame(v,0,4*KB,0x00)){if(det.fam!=="mec"&&det.fam!=="npce")R(2,"r_boot_blank");}
  // 4K block survey
  const nb=Math.floor(v.length/(4*KB));let zero=0,pat=0,patEx="",ffMid=0;let firstCode=-1,lastCode=-1;
  const blk=[];for(let b=0;b<nb;b++){const s=b*4*KB,e=s+4*KB;let k="code";
    if(allSame(v,s,e,0xFF))k="ff";else if(allSame(v,s,e,0x00))k="00";
    else{for(const L of [1,2,4,8,16]){let ok=true;for(let i=s+L;i<e&&ok;i++)if(v[i]!==v[i-L])ok=false;if(ok){k="pat";if(!patEx)patEx=[...v.subarray(s,s+Math.min(L,4))].map(x=>x.toString(16).toUpperCase().padStart(2,"0")).join(" ")+(L>4?" …":"");break;}}}
    blk.push(k);if(k==="00")zero++;if(k==="pat")pat++;if(k==="code"){if(firstCode<0)firstCode=b;lastCode=b;}}
  for(let b=firstCode;b>=0&&b<=lastCode;b++)if(blk[b]==="ff")ffMid++;
  A.blocks=blk;
  if(zero>nb*0.25)R(1,"r_zero_blocks",String(zero),String(nb));
  if(pat>0)R(pat>2?2:1,"r_pattern",String(pat),patEx);
  if(ffMid>Math.max(4,(lastCode-firstCode)*0.35))R(1,"r_ffhole",String(ffMid));
  // stuck data bit (bad clip contact): look only at real data bytes
  {const ones=new Array(8).fill(0);let n=0;for(let i=0;i<v.length;i++){const c=v[i];if(c===0xFF||c===0x00)continue;n++;for(let b=0;b<8;b++)if(c&(1<<b))ones[b]++;}
    if(n>2000)for(let b=0;b<8;b++){if(ones[b]===0){R(2,"r_stuck",String(b),"0");break;}if(ones[b]===n){R(2,"r_stuck",String(b),"1");break;}}}
  // randomness (sample of data bytes)
  {const nz=[];for(let i=0;i<v.length;i++)if(v[i]!==0xFF)nz.push(v[i]);const e=nz.length>4096?entropy(Uint8Array.from(nz)):0;A.entropy=e;
    if(e>7.85)R(det.fam==="mec"?1:2,"r_entropy",e.toFixed(2));}
  // family-specific structure
  if(det.fam==="ite"){if(det.ite>=0)R(0,"r_sig_ok",hx(det.ite,4));else{const l=findIteSigLoose(v,4*KB);if(l>=0)R(2,"r_sig_bad",hx(l,4));else R(2,"r_sig_missing");}}
  if(det.fam==="ite"||det.fam==="ene"||det.fam==="8051"){const tgt=startJump(v);
    const ok=tgt>2&&tgt<v.length&&!allSame(v,tgt,Math.min(v.length,tgt+16),0xFF)&&!allSame(v,tgt,Math.min(v.length,tgt+16),0x00);
    if(ok)R(0,"r_reset_ok",hx(tgt,4));else R(2,"r_reset_bad",tgt>=0?hx(tgt,4):hx(v[0],2)+" "+hx(v[1],2)+" "+hx(v[2],2));}
  if(det.fam==="npce"&&det.npcx>=0)R(0,"r_npcx_ok",hx(det.npcx,4));
  if(det.fam==="mec"&&det.mec>=0)R(0,"r_mec_ok",hx(det.mec,4),det.mecTag);
  if(!det.fam)R(1,"r_chip_unknown");
  if(A.groups.ver.length)R(-1,"r_ver",A.groups.ver.slice(0,3).map(s=>s.text.trim()).join(" · "));else R(1,"r_nover");
  if(det.fam)R(-1,"r_nocksum");
  A.logical=logical;return A;}

// ---------- EC inside a BIOS image ----------
function findInBios(B){const d=B.data,out=[];const seen=new Set();
  if(B.ifd&&B.ifd.valid){const r=B.ifd.regions.find(x=>x.name==="EC"&&x.used);if(r&&!allSame(d,r.base,Math.min(d.length,r.end),0xFF)){out.push({off:r.base,len:r.size,how:"IFD EC region"});seen.add(r.base);}}
  let p=0;while(out.length<4){const i=findIteSig(d,p);if(i<0)break;const base=i&~0xFFF;
    if(!seen.has(base)){let len=128*KB;if(base+256*KB<=d.length&&!allSame(d,base+128*KB,base+132*KB,0xFF)&&find(d,[0x85,0x12,0x5A,0x5A],base+128*KB,base+256*KB)<0&&d[base]===0x02&&((d[base+1]<<8)|d[base+2])>=128*KB)len=256*KB;
      len=Math.min(len,d.length-base);out.push({off:base,len,how:"ITE signature"});seen.add(base);}p=i+16;}
  {let q=0;while(out.length<4){const i=find(d,NPCX,q);if(i<0)break;const base=i&~0xFFF;if(!seen.has(base)&&!(B.ifd&&B.ifd.valid&&B.ifd.regions.some(r=>r.used&&r.name!=="EC"&&r.name!=="BIOS"&&r.base<=base&&base<r.end))){const len=Math.min(128*KB,d.length-base);out.push({off:base,len,how:"Nuvoton header"});seen.add(base);}q=i+4;}}
  for(const tg of ["PHCM","CSMS"]){let q=0;while(out.length<4){const i=find(d,bytes(tg),q);if(i<0)break;q=i+4;if(i%0x1000)continue;if(!seen.has(i)){out.push({off:i,len:Math.min(256*KB,d.length-i),how:"Microchip MEC header ("+tg+")"});seen.add(i);}}}
  return out;}

// ---------- UI ----------
let ROOT=null,A=null,B=null;
const LVL=[["good","PASS"],["sus","WARN"],["bad","FAIL"]];
function card(h){return "<div class=card>"+h+"</div>";}
function dropBox(id,label,fileLabel){return "<div class='ecdrop' id='"+id+"'><b>"+esc(label)+"</b><br><span class=mono id='"+id+"n'>"+esc(fileLabel||t("none"))+"</span></div>";}
function view(){if(!ROOT)return;const rtl=lang==="ar";ROOT.setAttribute("dir",rtl?"rtl":"ltr");ROOT.setAttribute("lang",lang);
  let h="<div class='flex' style='justify-content:space-between'><div class=tabhelp style='flex:1'>"+esc(t("help"))+"</div><div><button onclick='ECDEC.toggleLang()'>"+esc(t("lang"))+"</button><button onclick='ECDEC.toggleTheme()'>"+esc(t("theme"))+"</button></div></div>";
  h+=dropBox("ecA",t("drop"),A&&(A.name+" ("+human(A.size)+")"));
  if(A)h+=report(A);
  h+="<h3>"+esc(t("cmp"))+"</h3>"+dropBox("ecB",t("dropB"),B&&(B.name+" ("+human(B.size)+")"));
  if(A&&B)h+=compare(A,B);else if(A)h+="<p class=sub>"+esc(t("cmpNone"))+"</p>";
  ROOT.innerHTML=h;wire("ecA",f=>loadFile(f,"A"));wire("ecB",f=>loadFile(f,"B"));
  const fl=$("#ecfilter");if(fl)fl.oninput=()=>{const q=fl.value.toLowerCase();ROOT.querySelectorAll("#ecall tr[data-s]").forEach(r=>{r.style.display=r.dataset.s.includes(q)?"":"none";});};}
const $=s=>document.querySelector(s);
function wire(id,cb){const el=$("#"+id);if(!el)return;const inp=document.createElement("input");inp.type="file";inp.style.display="none";inp.onchange=e=>{if(e.target.files[0])cb(e.target.files[0]);};el.appendChild(inp);
  el.onclick=()=>inp.click();["dragover","dragenter"].forEach(ev=>el.addEventListener(ev,e=>{e.preventDefault();el.classList.add("hot");}));
  ["dragleave","drop"].forEach(ev=>el.addEventListener(ev,e=>{e.preventDefault();el.classList.remove("hot");}));
  el.addEventListener("drop",e=>{if(e.dataTransfer.files[0])cb(e.dataTransfer.files[0]);});}
async function loadFile(f,slot){const r=await analyzeEC(f.name,new Uint8Array(await f.arrayBuffer()));if(slot==="A")A=r;else B=r;view();}
/* plain "Programmable: YES / NO" line from the shared EC chip table (ec_chips_db.js) */
function progRow(det){const DB=window.ECCHIPS;const r=DB&&det&&det.chip?DB.find(det.chip):null;
  const link=" <a href='index.html#ec"+(r?"/"+encodeURIComponent(r.id):"")+"' target=_blank>"+esc(t("ecref"))+" →</a>";
  if(!r)return "<tr><th>"+esc(t("prog"))+"</th><td>"+esc(t("progNone"))+link+"</td></tr>";
  const p=DB.prog(r,lang);
  return "<tr><th>"+esc(t("prog"))+"</th><td><b class='badge "+(p.yes?"PASS":"WARN")+"'>"+esc(p.short)+"</b> "+esc(p.text)+link+"</td></tr>";}
function famName(det){return det&&det.fam?t("fam_"+det.fam):t("unknown");}
function report(A){const[lk,cls]=LVL[Math.max(0,A.level)];
  let h="<div class='card ecverdict "+cls+"b'><div class=flex><span class='badge "+cls+"' style='font-size:16px;padding:4px 14px'>"+esc(t(lk))+"</span><b>"+esc(t(lk+"L"))+"</b></div>";
  h+="<ul class=plist>";for(const r of A.reasons.filter(x=>x.lvl>=1).sort((a,b)=>b.lvl-a.lvl))h+="<li><span class='badge "+(r.lvl===2?"FAIL":"WARN")+"'>"+(r.lvl===2?"✗":"!")+"</span> "+esc(t(r.key,...r.a))+"</li>";
  for(const r of A.reasons.filter(x=>x.lvl===0))h+="<li><span class='badge PASS'>✓</span> "+esc(t(r.key,...r.a))+"</li>";
  for(const r of A.reasons.filter(x=>x.lvl===-1))h+="<li><span class='badge INFO'>i</span> "+esc(t(r.key,...r.a))+"</li>";
  h+="</ul><div class=note>"+esc(t("honest"))+"</div></div>";
  const det=A.det||{};
  h+=card("<table><tr><th>"+esc(t("chip"))+"</th><td><b>"+esc(famName(det))+"</b>"+(det.chip?" · <span class=mono>"+esc(det.chip)+"</span>":"")+" <span class=sub>("+esc(t("conf"))+": "+esc(t(det.conf||"lo"))+")</span></td></tr>"
   +progRow(det)
   +"<tr><th>"+esc(t("size"))+"</th><td>"+esc(human(A.size))+" <span class=sub>("+A.size+" bytes)</span></td></tr>"
   +(A.used!==undefined?"<tr><th>"+esc(t("used"))+"</th><td>"+esc(human(A.used))+" · last data "+hx(A.lastData,6)+"</td></tr>":"")
   +"<tr><th>"+esc(t("sha"))+"</th><td class=mono style='word-break:break-all'>"+esc(A.sha)+"</td></tr></table>"+blockMap(A));
  if(A.groups){let g="<h3>"+esc(t("strs"))+"</h3><table>";
    for(const k of ["ver","board","vendor","date"]){const L=A.groups[k];if(!L.length)continue;g+="<tr><th>"+esc(t(k))+"</th><td>"+L.slice(0,12).map(s=>"<span class='pill mono' title='"+hx(s.off,6)+"'>"+esc(s.text.trim())+"</span>").join("")+"</td></tr>";}
    g+="</table><details><summary>"+esc(t("all"))+" ("+A.strs.length+")</summary><input class=inp id=ecfilter placeholder='"+esc(t("filter"))+"' style='margin:6px 0;width:100%'><div style='max-height:340px;overflow:auto'><table id=ecall>";
    for(const s of A.strs.slice(0,1500))g+="<tr data-s='"+esc(s.text.toLowerCase())+"'><td class=mono>"+hx(s.off,6)+"</td><td class=mono>"+esc(s.text)+"</td></tr>";
    h+=card(g+"</table></div></details>");}
  return h;}
function blockMap(A){if(!A.blocks||!A.blocks.length)return "";const col={code:"var(--accent)",ff:"var(--panel2)","00":"var(--warn)",pat:"var(--fail)"};
  return "<div class=ecmap title='4 KB blocks'>"+A.blocks.map((k,i)=>"<i style='background:"+col[k]+"' title='"+hx(i*4096,6)+" "+k+"'></i>").join("")+"</div><div class=note><i class=ecsw style='background:var(--accent)'></i>code <i class=ecsw style='background:var(--panel2)'></i>FF <i class=ecsw style='background:var(--warn)'></i>00 <i class=ecsw style='background:var(--fail)'></i>pattern</div>";}
function compare(A,B){const a=A.d.subarray(0,A.logical||A.size),b=B.d.subarray(0,B.logical||B.size);const n=Math.min(a.length,b.length);let diff=Math.abs(a.length-b.length);const ranges=[];let i=0;
  while(i<n){if(a[i]!==b[i]){const s=i;while(i<n&&a[i]!==b[i]){diff++;i++;}if(ranges.length&&s-ranges[ranges.length-1][1]<16)ranges[ranges.length-1][1]=i;else ranges.push([s,i]);}else i++;}
  const vA=new Set(((A.groups||{}).ver||[]).map(s=>s.text.trim())),vB=new Set(((B.groups||{}).ver||[]).map(s=>s.text.trim()));
  let h="<div class=card><table><tr><th></th><th>"+esc(A.name)+"</th><th>"+esc(B.name)+"</th></tr>"
   +"<tr><th>"+esc(t("chip"))+"</th><td>"+esc(famName(A.det))+"</td><td>"+esc(famName(B.det))+"</td></tr>"
   +"<tr><th>"+esc(t("size"))+"</th><td>"+esc(human(A.size))+"</td><td>"+esc(human(B.size))+"</td></tr>"
   +"<tr><th></th><td><span class='badge "+LVL[Math.max(0,A.level)][1]+"'>"+esc(t(LVL[Math.max(0,A.level)][0]))+"</span></td><td><span class='badge "+LVL[Math.max(0,B.level)][1]+"'>"+esc(t(LVL[Math.max(0,B.level)][0]))+"</span></td></tr>"
   +"<tr><th>"+esc(t("ver"))+"</th><td>"+esc([...vA].slice(0,4).join(" · ")||"–")+"</td><td>"+esc([...vB].slice(0,4).join(" · ")||"–")+"</td></tr></table>";
  if(diff===0&&a.length===b.length)h+="<p><span class='badge PASS'>✓</span> "+esc(t("identical"))+"</p>";
  else{h+="<p><span class='badge WARN'>≠</span> "+esc(t("differ",String(diff),(100*diff/Math.max(a.length,b.length)).toFixed(2),String(ranges.length)))+"</p>";
    const same=vA.size&&vA.size===vB.size&&[...vA].every(x=>vB.has(x));h+="<p class=sub>"+esc(t(same?"sameVer":"diffVer"))+"</p>";
    h+="<b>"+esc(t("firstDiff"))+"</b><pre>"+ranges.slice(0,20).map(([s,e])=>hx(s,6)+" .. "+hx(e-1,6)+"  ("+(e-s)+" bytes)").join("\n")+"</pre>";
    const oA=[...vA].filter(x=>!vB.has(x)),oB=[...vB].filter(x=>!vA.has(x));
    if(oA.length||oB.length)h+="<table><tr><th>"+esc(t("onlyA"))+"</th><td class=mono>"+esc(oA.slice(0,6).join(" · ")||"–")+"</td></tr><tr><th>"+esc(t("onlyB"))+"</th><td class=mono>"+esc(oB.slice(0,6).join(" · ")||"–")+"</td></tr></table>";}
  return h+"</div>";}

// card on the BIOS "Analyze & Test" tab when a full image holds an EC part
function biosCard(Bios){const v0=document.getElementById("view0");if(!v0||!Bios||!Bios.data)return;const L=findInBios(Bios);
  const box=document.createElement("div");box.className="card";box.id="ecinbios";
  if(!L.length){box.innerHTML="<span class=sub>"+esc(t("inBiosNone"))+"</span>";}
  else{let h="<b>"+esc(t("inBios"))+"</b><table>";L.forEach((x,i)=>{h+="<tr><td class=mono>"+hx(x.off,8)+" · "+esc(human(x.len))+"</td><td>"+esc(x.how)+"</td><td><button onclick='ECDEC.fromBios("+i+")'>"+esc(t("decodeIt"))+"</button><button onclick='ECDEC.saveBios("+i+")'>"+esc(t("saveIt"))+"</button></td></tr>";});box.innerHTML=h+"</table>";}
  BIOSHITS=L;BIOSREF=Bios;const old=document.getElementById("ecinbios");if(old)old.remove();v0.appendChild(box);}
let BIOSHITS=[],BIOSREF=null;
function part(i){const x=BIOSHITS[i];return{name:BIOSREF.name.replace(/\.[^.]+$/,"")+"_EC_"+x.off.toString(16).toUpperCase()+".bin",data:BIOSREF.data.slice(x.off,x.off+x.len)};}
async function fromBios(i){const p=part(i);A=await analyzeEC(p.name,p.data);view();if(window.select)window.select(window.EC_TAB_INDEX);}
function saveBios(i){const p=part(i);if(typeof window.saveFile==="function")window.saveFile(p.data,p.name);else{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([p.data]));a.download=p.name;a.click();}}
function toggleLang(){lang=lang==="ar"?"en":"ar";try{localStorage.setItem("kblang",lang);}catch(e){}view();if(BIOSREF)biosCard(BIOSREF);const tb=document.querySelectorAll(".tab")[window.EC_TAB_INDEX];if(tb)tb.textContent=t("tab");}
function toggleTheme(){document.body.classList.toggle("light");try{localStorage.setItem("kbtheme",document.body.classList.contains("light")?"light":"dark");}catch(e){}}
function init(el){ROOT=el;view();}
window.ECDEC={init,analyzeEC,findInBios,biosCard,fromBios,saveBios,toggleLang,toggleTheme,tabName:()=>t("tab")};
})();
