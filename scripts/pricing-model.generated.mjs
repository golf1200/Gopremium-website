/* AUTO-GENERATED - do not edit. Regenerate: GoPremium platform  node data/gen-pricing-module.cjs
 * Pricing Engine v3.3 · generated 2026-11-29 15:24:24 (Asia/Bangkok) · hash 19146f364608
 * Source: platform assets/pricing-v3-bands.js + assets/pricing-engine.js (included verbatim below).
 * Rule: China supplier = v3.1 · Thai supplier: 100←China 500, 300←China 1,000, 500 = Thai 300 −2%,
 *       1,000 = Thai 500 −3% · floor after 6% expenses: 15% (< ฿500,000), 13% (≥ ฿500,000).
 * v3.3 Dynamic Currency: yuan rate = Yahoo Finance CNYTHB=X + 0.30 · China cost = sheet total − old yuan part + ¥ × rate.
 * Docs: platform docs/PRICING-V3.3.md
 */
/* Shared cost bands for Pricing Engine v3.1 and New NPD. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory();
 else root.GoPremiumPricingBands=factory();
})(globalThis,function(){
 return [
  {max:20,  mult:2.50,name:"ต่ำกว่า 20฿",  d:[0,0.13,0.20,0.29]},
  {max:35,  mult:2.40,name:"20–35฿",       d:[0,0.14,0.22,0.33]},
  {max:50,  mult:2.25,name:"35–50฿",       d:[0,0.14,0.22,0.32]},
  {max:300, mult:1.68,name:"50–300฿",      d:[0,0.09,0.13,0.18]},
  {max:500, mult:1.55,name:"300–500฿",     d:[0,0.07,0.10,0.13]},
  {max:800, mult:1.47,name:"500–800฿",     d:[0,0.05,0.07,0.09]},
  {max:1000,mult:1.40,name:"800–1,000฿",   d:[0,0.03,0.05,0.06]},
  {max:1e9, mult:1.35,name:"เกิน 1,000฿",   d:[0,0.02,0.03,0.03]}
];;
});

/* GoPremium Pricing Engine v3.3 (Golf 29/11/2026) - the one place the selling-price rule lives.
   v3.3 = v3.2 pricing unchanged + Dynamic Currency for every China cost:
     yuan rate = Yahoo Finance CNYTHB=X + 0.30 THB (FX_ADD)
     China cost in THB = cost total from the sheet - (yuan part at the old sheet rate) + yuan x live rate
     (logo, packing and shipping are already in baht and stay as they are; a row with no yuan cost is untouched)
   Used by: PLATFORM-clickup.html (Pricing Engine, P&L, Price Engine for Sales, NPD Quotation),
   assets/npd-lab/npd-selling-price.js (New NPD) and scripts/reprice-sales-snapshot.cjs.

   China supplier (and anything not known to be Thai) = v3.1 unchanged:
     unit price = cost x band markup x (1 - quantity discount of the ordered tier)
   Thai supplier sells cheaper by borrowing a higher China tier:
     100 pcs  -> China 500-pcs rate
     300 pcs  -> China 1,000-pcs rate
     500 pcs  -> Thai 300-pcs rate - 2%
     1,000 pcs -> Thai 500-pcs rate - 3% (compounded: 0.98 x 0.97)
   Margin floor (profit after expenses, default 6% = sales commission 3% + defect 3%):
     deal total below 500,000 THB -> 15%
     deal total 500,000 THB or more -> may go down to 13%, as long as the deal still totals 500,000 THB
   Bands and quantity discounts: assets/pricing-v3-bands.js (Pricing Book v3.1, unchanged). */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./pricing-v3-bands'));
 else root.GoPremiumPricing=factory(root.GoPremiumPricingBands);
})(typeof globalThis!=='undefined'?globalThis:this,function(bands){
 'use strict';
 const QS=[100,300,500,1000];
 const FLOOR=0.15,FLOOR_BIG=0.13,DEAL_BIG=500000,EXPENSE=0.06;
 const THAI_REF=[2,3,3,3];                    // which China tier each Thai tier borrows
 const THAI_EXTRA=[1,1,0.98,0.98*0.97];       // extra multiplier on top of the borrowed rate
 const THAI_HOW=['ใช้เรท 500 ชิ้นของจีน','ใช้เรท 1,000 ชิ้นของจีน','เรท 300 ชิ้นของไทย −2%','เรท 500 ชิ้นของไทย −3%'];

 function isThai(country){return /^\s*(ไทย|thai|thailand|th)\s*$/i.test(String(country||''));}
 function band(cost){for(const b of bands){if(cost<b.max)return b;}return bands[bands.length-1];}
 function tierIndex(qty){qty=Number(qty);return qty>=1000?3:qty>=500?2:qty>=300?1:0;}
 /* Unrounded list price per unit for tier qi (0..3). */
 function listUnit(cost,qi,country){
  const b=band(cost);
  if(!isThai(country))return cost*b.mult*(1-b.d[qi]);
  return cost*b.mult*(1-b.d[THAI_REF[qi]])*THAI_EXTRA[qi];
 }
 function how(cost,qi,country){
  const b=band(cost);
  if(isThai(country))return THAI_HOW[qi];
  return 'Markup '+b.mult+'× · '+(b.d[qi]?'ส่วนลดเรท '+QS[qi].toLocaleString('en-US')+' ชิ้น −'+Math.round(b.d[qi]*100)+'%':'เรทเต็ม');
 }
 /* Floors for a unit cost at a quantity, given the (rounded) list price and the expense rate. */
 function floors(cost,qty,list,expense){
  const v=expense==null?EXPENSE:expense;
  const f15=Math.ceil(cost/(1-v-FLOOR)-1e-9);
  const f13=Math.max(Math.ceil(DEAL_BIG/qty-1e-9),Math.ceil(cost/(1-v-FLOOR_BIG)-1e-9));
  const bigDeal=Math.max(list,f15)*qty>=DEAL_BIG;
  // At 13% the deal must still total 500,000 THB; otherwise the 15% floor stays.
  const floor=bigDeal?Math.min(f15,f13):f15;
  return {floor,f15,f13,bigDeal,floorRate:bigDeal&&f13<f15?FLOOR_BIG:FLOOR};
 }
 /* Full quote for one tier: cost per unit, tier index, supplier country, options {expense, qty}. */
 function quote(cost,qi,country,opt){
  opt=opt||{};
  const qty=opt.qty||QS[qi],v=opt.expense==null?EXPENSE:opt.expense;
  const list=Math.round(listUnit(cost,qi,country));
  const f=floors(cost,qty,list,v);
  const price=Math.max(list,f.floor);
  const rev=price*qty,tcogs=cost*qty,expense=rev*v,profit=rev-tcogs-expense;
  return {qty,list,price,clamped:price>list,floor:f.floor,floorRate:f.floorRate,bigDeal:f.bigDeal,
   thai:isThai(country),band:band(cost),how:how(cost,qi,country),rev,tcogs,expense,profit,margin:rev?profit/rev:0};
 }
 /* ---- v3.3 Dynamic Currency ---- */
 const FX_SOURCE='Yahoo Finance CNYTHB=X',FX_ADD=0.30,FX_OLD=5;   // FX_OLD = rate the sheet used when a row has none
 const r2=(x)=>Math.round(x*100)/100;
 /* Yahoo mid-market rate -> the yuan rate we cost China goods at. */
 function fxRate(mid){mid=Number(mid);return mid>0?r2(mid+FX_ADD):null;}
 /* China cost per unit in THB at the live rate.
    row: {yuan, baht (yuan part in THB from the sheet), rate (sheet rate), total (sheet cost total)}.
    Returns the sheet total unchanged when there is no yuan cost or no live rate. */
 function chinaCost(row,rate){
  row=row||{};const y=Number(row.yuan),t=Number(row.total),R=Number(rate);
  if(!(y>0)||!(R>0))return t>0?t:null;
  const oldRate=Number(row.rate)>0?Number(row.rate):FX_OLD;
  const oldBaht=Number(row.baht)>0?Number(row.baht):y*oldRate;
  const rest=t>0?Math.max(0,t-oldBaht):0;                       // logo + packing + shipping (THB)
  return r2(rest+y*R);
 }
 return {version:'3.3',QS,FLOOR,FLOOR_BIG,DEAL_BIG,EXPENSE,THAI_REF,THAI_EXTRA,bands,isThai,band,tierIndex,listUnit,how,floors,quote,
  FX_SOURCE,FX_ADD,FX_OLD,fxRate,chinaCost};
});

const ENGINE = globalThis.GoPremiumPricing;
export const MODEL_VERSION = 'v3.3';
export const MODEL_HASH = '19146f364608';
export const QTY_STEPS = ENGINE.QS;
export const isThai = ENGINE.isThai;

/** Selling price per unit. qi: 0=100, 1=300, 2=500, 3=1,000 pcs. country: 'ไทย' | 'จีน' (default China). */
export function priceAt(cost, qi, country = 'จีน') {
  if (!(cost > 0)) return null;
  return ENGINE.quote(cost, qi, country).price;
}
/* ---- v3.3 Dynamic Currency ---- */
export const FX_ADD = ENGINE.FX_ADD;
export const fxRate = ENGINE.fxRate;
export const chinaCost = ENGINE.chinaCost;
/** Rate snapshot taken when this module was generated (fallback when Yahoo is unreachable at build). */
export const FX_SNAPSHOT = {"mid":5.0963,"add":0.3,"rate":5.4,"src":"Yahoo Finance CNYTHB=X","at":"2026-11-29T08:17:19.770Z"};
/** Live yuan rate at build time: Yahoo Finance CNYTHB=X + 0.30. Never throws; returns the snapshot on failure. */
export async function liveFx() {
  try {
    const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/CNYTHB=X?range=5d&interval=1d', { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const j = await r.json();
    const mid = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta && j.chart.result[0].meta.regularMarketPrice;
    if (mid > 0) { const m = Math.round(mid * 10000) / 10000; return { mid: m, add: FX_ADD, rate: fxRate(m), src: 'Yahoo Finance CNYTHB=X', at: new Date().toISOString(), live: true }; }
  } catch { /* fall back */ }
  return Object.assign({}, FX_SNAPSHOT, { live: false });
}
export function marginAt(cost, qi, country = 'จีน') {
  if (!(cost > 0)) return null;
  return ENGINE.quote(cost, qi, country).margin;
}

/* self-check: the engine must reproduce the vectors it was generated with */
if (ENGINE.chinaCost({ yuan: 5.5, baht: 27.5, total: 35.5 }, 5.4) !== 37.7) throw new Error('[pricing-model.generated] chinaCost mismatch - regenerate from the platform');
const GOLDEN = [[1.5,[4,3,3,3],[3,3,3,3]],[7.4,[19,16,15,13],[15,13,13,12]],[11,[28,24,22,20],[22,20,19,19]],[19.99,[50,43,40,35],[40,35,35,34]],[20.01,[48,41,37,32],[37,32,32,31]],[25,[60,52,47,40],[47,40,39,38]],[34.99,[84,72,66,56],[66,56,55,53]],[35.01,[79,68,61,54],[61,54,52,51]],[42,[95,81,74,64],[74,64,63,61]],[49.39,[111,96,87,76],[87,76,74,72]],[50.01,[84,76,73,69],[73,69,68,65]],[57,[96,87,83,79],[83,79,77,75]],[85,[143,130,124,117],[124,117,115,111]],[90,[151,138,132,124],[132,124,122,118]],[180,[302,275,263,248],[263,248,243,236]],[299,[502,457,437,412],[437,412,404,392]],[380,[589,548,530,512],[530,512,502,487]],[420,[651,605,586,566],[586,566,555,538]],[675,[992,943,923,903],[923,903,885,858]],[962.5,[1348,1307,1280,1267],[1280,1267,1241,1204]],[1200,[1620,1588,1571,1571],[1571,1571,1540,1494]],[1376,[1858,1820,1802,1802],[1802,1802,1766,1713]]];
for (const [cost, cn, th] of GOLDEN) {
  for (let qi = 0; qi < 4; qi++) {
    for (const [country, expect] of [['จีน', cn[qi]], ['ไทย', th[qi]]]) {
      const got = ENGINE.quote(cost, qi, country).price;
      if (got !== expect) throw new Error('[pricing-model.generated] engine mismatch: cost ' + cost + ' tier ' + ENGINE.QS[qi] + ' ' + country + ' expected ' + expect + ' got ' + got + ' - regenerate from the platform');
    }
  }
}
