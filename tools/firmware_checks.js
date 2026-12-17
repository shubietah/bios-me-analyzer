// Run with node tools/firmware_checks.js after building the offline page.
const fs=require("fs"), vm=require("vm");
const html=fs.readFileSync(__dirname+"/../web/biosme_web.html","utf8");
const ctx=vm.createContext({BP:{tab(){},card(){}},TextEncoder,TextDecoder,console,document:{},navigator:{},location:{},setTimeout});
ctx.window=ctx;
for(const [,code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)){
  new vm.Script(code);
  if(code.includes("// ---------- helpers ----------")){
    vm.runInContext(code.slice(0,code.indexOf("function buildTabs()"))+
    code.slice(code.indexOf("function validMePair"),code.indexOf("async function doTransplant")),ctx);
  }else if(code.includes("window.ME_LINKS=")||code.includes("window.ME_LINKS_META=")||code.includes("function meLinkKeys("))vm.runInContext(code,ctx);
}
vm.runInContext(`
      const ok=(v,msg)=>{if(!v)throw Error(msg)};
      const d=new Uint8Array(4096), w=new DataView(d.buffer);
      const put=(at,t)=>d.set(new TextEncoder().encode(t),at);
      put(0,"$CPD");d[4]=1;d[10]=16;put(12,"FTPR");
      put(128,"$BL2");d[136]=2;
      put(4064,"$PSP");d[4072]=4;
      ok(firmwareEvidence(d).map(x=>x.tag).join()==="$CPD,$BL2","directory bounds");
      const count=ME_LINKS.length;
      for(const e of ME_LINKS){
        const v=e.v.split(".").map(Number), g=e.f.match(/^[A-Z]+/)[0];
        const r=BP.meLatest(g,v[0],v[1],v,{});
        ok(!r.best && !r.current,"unknown SKU");
        for(const i of r.links||[])ok(i.v.split(".").slice(0,2).every((n,j)=>+n===v[j]) && i.f.match(/^[A-Z]+/)[0]===g,"branch "+i.v+" "+g+" "+v);
      }
      ok(BP.meLatest("CSME",16,99,[16,99,0,1],{}).none,"fallback");
      for(const h of [32,33,99]){
        d.fill(0);put(0,"$FPT");d[4]=1;d[8]=h;d[10]=32;put(32,"FTPR");
        w.setUint32(40,256,true);w.setUint32(44,1024,true);
        put(320,"$MN2");d[328]=16;d[330]=1;d[334]=1;
        const a={data:d,me:parseME(d),meBase:0}, old=d.slice();
        const r=repair(a,"me-checksum",{});
        ok(d.every((x,i)=>x===old[i]),"original");
        ok(r.changed===(h!==99),h+" "+r.log);
        if(h!==99){
          ok(parseME(r.data).checksumOk,"checksum");
          ok(d.every((x,i)=>x===r.data[i]||(h===32?i===11:i>=16&&i<20)),"diff");
          const b={...a,data:r.data,me:parseME(r.data)};
          ok(validMePair(a,b),"same branch");
          b.me.version[1]++;ok(!validMePair(a,b),"cross branch");
        }
      }
      console.log(count+" catalog rows checked, synthetic checks passed");
`,ctx);
vm.runInContext(`(async()=>{
  const log={insertAdjacentHTML(){}};
  document.getElementById=id=>id==="bp-buildlog"?log:{checked:false,remove(){}};
  const src=new Uint8Array(65536), update=src.slice(), view=new DataView(update.buffer);
  update.set(new TextEncoder().encode("_FVH"),40);
  view.setUint32(32,65536,true);update[48]=72;update[65535]=234;
  let sum=0;for(let j=0;j<72;j+=2)sum+=view.getUint16(j,true);
  view.setUint16(50,-sum,true);
  CUR={data:src,size:src.length,name:"test.bin"};
  BP.pick=async()=>[{name:"update.bin",buf:update.buffer}];
  BP.biosRange=()=>[0,src.length]; BP.base=()=>"test";
  let saves=0;BP.save=async out=>{ok(out.every((b,i)=>b===update[i]),"payload");saves++;};
  await BP.buildPick();ok(saves===1,log.textContent);
  update[50]^=1; await BP.buildPick();ok(saves===1 && !BP._built && log.textContent.includes("blocked"),log.textContent);
  ok(src.every(b=>!b),"original modified");console.log("BIOS builder checks passed");
})()`,ctx).catch(e=>{console.error(e);process.exitCode=1});
