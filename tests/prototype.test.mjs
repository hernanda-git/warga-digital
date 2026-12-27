import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as ipl from "../src/lib/kas-rt-ipl.ts";
const require = createRequire(import.meta.url);
function load(relative, aliases = {}) {
  const source = readFileSync(new URL(relative, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }, fileName: relative });
  const mod = { exports: {} };
  new Function("module", "exports", "require", outputText)(mod, mod.exports, id => Object.hasOwn(aliases, id) ? aliases[id] : require(id));
  return mod.exports;
}
const design = load("../src/app/prototype/design.ts");
const views = load("../src/app/prototype/views.tsx", {
  "./design": design, "@/lib/kas-rt-ipl": ipl, "@/lib/kas-rt-utils": { formatRupiah: n => "Rp"+n },
  "next/link": { __esModule: true, default: ({ children, prefetch, ...props }) => createElement("a", props, children) }
});
const render = (Component, props) => renderToStaticMarkup(createElement(Component, props));
const house = { houseId: "fixture-house", blokRumah: "Z99" };
const receipt = { id:"fixture-receipt", title:"Fixture IPL", amount:240000, date:"2026-12-05", type:"income", details:"Periode IPL: November, Desember" };
function loader({ houseLookup = async () => house, overrideLookup = async () => [1,2,3,4,5,6,7,8,9,10], receipts = async () => [receipt] } = {}) {
  return load("../src/app/prototype/data.ts", {
    "server-only": {}, "@/lib/business-calendar": { getBusinessDate: () => ({year:2026}) },
    "@/lib/kas-rt-ipl": ipl, "@/app/ipl/data": {getUserIplHouse:houseLookup, fetchIplTransactions:receipts, fetchIplOverrideMonths:overrideLookup}
  }).loadPrototypeIpl;
}
test("variants and screens use a strict allowlist, including inherited names",()=>{
  for (const v of ["a","b","c"]) assert.equal(design.isVariant(v),true);
  for (const v of ["d","__proto__","constructor","A","../a"]) assert.equal(design.isVariant(v),false);
  assert.equal(design.isScreen("kas-rt"),true); assert.equal(design.isScreen("admin"),false);
});
test("cash is separate from covered months in every design, using the shared allocator", async()=>{
  const data = await loader()("fixture-user");
  assert.equal(data.totalPaid,240000);
  assert.equal(data.months.filter(m=>m.status==="credited").length,10);
  for (const variant of ["a","b","c"]) {
    const html=render(views.IplView,{variant,data});
    assert.match(html,/Rp240000/); assert.match(html,/12\/12/);
    assert.match(html,/2 lunas dibayar · 10 ditanggung penyesuaian/);
    assert.equal((html.match(/data-status="credited"/g)||[]).length,10);
  }
});
test("no active primary house never reads ledger or manufactures debt",async()=>{
  const fail=()=>{throw new Error("must not read")};
  const data=await loader({houseLookup:async()=>null, receipts:fail, overrideLookup:fail})("fixture-user");
  assert.equal(data.totalPaid,null); assert.equal(data.months,null);
  assert.match(render(views.IplView,{variant:"a",data}),/Rumah belum terhubung/);
  assert.doesNotMatch(render(views.IplView,{variant:"a",data}),/data-status="unpaid"|Rp0/);
});
test("failed adjustment preserves actual cash and receipts; unknown is not unpaid",async()=>{
  const data=await loader({overrideLookup:async()=>{throw Error("fixture")}})("fixture-user");
  assert.equal(data.months,null); assert.equal(data.totalPaid,240000);
  const html=render(views.IplView,{variant:"b",data});
  assert.match(html,/Status bulanan tidak bisa dimuat/); assert.match(html,/Fixture IPL/);
  assert.doesNotMatch(html,/data-status="unpaid"/);
});
test("real partial receipt displays outstanding installment, not a fabricated total debt",async()=>{
  const data=await loader({overrideLookup:async()=>[1],receipts:async()=>[{...receipt, amount:60000,details:""}]})("fixture-user");
  const html=render(views.IplView,{variant:"c",data});
  assert.match(html,/Sisa Rp60000/); assert.match(html,/data-status="partial"/);
});
test("verified empty ledger has zero paid and actual unpaid months",async()=>{
 const data=await loader({overrideLookup:async()=>[],receipts:async()=>[]})("fixture-user");
 const html=render(views.IplView,{variant:"a",data});
 assert.match(html,/Rp0/); assert.equal((html.match(/data-status="unpaid"/g)||[]).length,12);
});
test("Kas write navigation requires existing permission; preview has no write form",()=>{
 const props={variant:"a",hero:null,transactions:[],total:0,categories:[],blocks:[],filters:{type:"all",category:"",block:"",startDate:"",endDate:""}};
 assert.doesNotMatch(render(views.KasView,{...props,canSubmit:false}),/href="\/kas-rt\/new"/);
 const html=render(views.KasView,{...props,canSubmit:true});
 assert.match(html,/href="\/kas-rt\/new"/); assert.match(html,/method="get"/);
 assert.doesNotMatch(html,/method="post"/i);
});
test("server auth runs before any read, rejects unsupported routes and scopes data to session",async()=>{
 let session = null; let reads = 0; const userIds=[];
 const page=load("../src/app/prototype/[variant]/[[...screen]]/page.tsx",{
   "next/navigation": { notFound:()=>{throw Error("not found")} },
   "@/app/landing/data": { requireAuth:async()=>{if(!session)throw Error("auth required");return session;},fetchLandingProfile:async()=>({headerProfile:{name:"User"}}),fetchLandingArticles:async()=>({articles:[],error:null}), fetchLandingJualan:async()=>[], fetchLandingJasa:async()=>[] },
   "@/app/kas-rt/data": {fetchKasRtCommunityInfo:async()=>{reads++;return "Fixture";},fetchKasRtPermissions:async()=>({canSubmitTransaction:false})},
   "../../design":design, "../../data":{loadPrototypeIpl:async id=>{userIds.push(id);return {year:2026,house:null}}}, "../../views":views,
 }).default;
 const params=(variant,screen)=>({params:Promise.resolve({variant,screen}),searchParams:Promise.resolve({})});
 await assert.rejects(page(params("a",["ipl"])),/auth required/);
 assert.equal(reads,0);
 session={userId:"fixture-user"};
 await assert.rejects(page(params("constructor",["ipl"])),/not found/);
 await assert.rejects(page(params("a",["ipl","extra"])),/not found/);
 assert.equal(reads,0);
 for(const v of ["a","b","c"]) await page(params(v,["ipl"]));
 assert.deepEqual(userIds,["fixture-user","fixture-user","fixture-user"]);
});

test("login redirects only to allowlisted prototype paths",()=>{
 assert.equal(design.prototypeLoginDestination("/prototype"),"/prototype");
 assert.equal(design.prototypeLoginDestination("/prototype/b/kas-rt?type=expense"),"/prototype/b/kas-rt?type=expense");
 for(const input of ["https://evil.test","//evil.test","/prototype//evil.test","/prototype/a/../../landing","/prototype/constructor","/prototype/a/unknown","/prototype\\evil.test","/prototype/a/%2f%2fevil.test"]) assert.equal(design.prototypeLoginDestination(input),null,input);
});
