/* Pricing Engine v3.4 · updated 2026-12-12 (Asia/Bangkok) from v3.3 module (hash 19146f364608) · approved by Golf 12/12/2026
 * Source of truth: platform assets/pricing-v3-bands.js + assets/pricing-engine.js (to be regenerated with
 *   node data/gen-pricing-module.cjs once the platform engine is on v3.4; this file must then match it).
 * Rule v3.4: China supplier = v3.1 table unchanged · Thai supplier = own table (1.26x to 1.53x, qty discount 1% to 9%)
 *   · expenses 4.5% (sales commission 1.5% + defect 3%) · floor China 18% (deal >= 500,000 THB: 15% with Management approval)
 *   · floor Thai 15% (deal >= 500,000 THB: 13% with Management approval) · over 1,000 pcs = 1,000-pcs rate.
 * v3.3 Dynamic Currency unchanged: yuan rate = Yahoo Finance CNYTHB=X + 0.30.
 * Docs: platform docs/PRICING-DECISIONS.md (v3.4) · website docs/PRICING-V3.4.md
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

/* Thai-supplier cost bands, Pricing Engine v3.4 (Golf 12/12/2026). Same band edges as China. */
const GoPremiumPricingBandsTH=[
  {max:20,  mult:1.53,name:"ต่ำกว่า 20฿",  d:[0,0.04,0.06,0.09]},
  {max:35,  mult:1.46,name:"20–35฿",       d:[0,0.03,0.06,0.08]},
  {max:50,  mult:1.42,name:"35–50฿",       d:[0,0.03,0.05,0.07]},
  {max:300, mult:1.34,name:"50–300฿",      d:[0,0.02,0.03,0.05]},
  {max:500, mult:1.31,name:"300–500฿",     d:[0,0.02,0.03,0.04]},
  {max:800, mult:1.29,name:"500–800฿",     d:[0,0.01,0.02,0.03]},
  {max:1000,mult:1.27,name:"800–1,000฿",   d:[0,0.01,0.01,0.02]},
  {max:1e9, mult:1.26,name:"เกิน 1,000฿",   d:[0,0.01,0.01,0.01]}
];

/* GoPremium Pricing Engine v3.4 (Golf 12/12/2026) - the one place the selling-price rule lives.
   unit price = cost x band markup x (1 - quantity discount of the ordered tier), list rounded to whole baht
   China supplier (and anything not known to be Thai): Pricing Book v3.1 table, unchanged.
   Thai supplier: its own table (GoPremiumPricingBandsTH).
   Tiers: <300 pcs full markup, 300, 500, 1,000; 1,000 pcs and over (1,500 / 2,000 / 3,000 / 5,000) use the 1,000 rate.
   Expenses 4.5% of sales = sales commission 1.5% + defect 3%.
   Margin floor (profit after expenses): China 18%, Thai 15%. The selling price never goes below it.
   Deal of 500,000 THB or more: price stays as above; needsApproval = true and mgmtFloor = the lowest price
   Management may approve (China 15% / Thai 13%, as long as the deal still totals 500,000 THB).
   lowProfit = profit per order below 3,000 THB (warning only). */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./pricing-v3-bands'),require('./pricing-v3-bands-th'));
 else root.GoPremiumPricing=factory(root.GoPremiumPricingBands,GoPremiumPricingBandsTH);
})(typeof globalThis!=='undefined'?globalThis:this,function(bands,bandsTH){
 'use strict';
 const QS=[100,300,500,1000];
 const EXPENSE=0.045,COMMISSION=0.015,DEFECT=0.03,DEAL_BIG=500000,LOW_PROFIT=3000;
 const FLOORS={CN:{normal:0.18,big:0.15},TH:{normal:0.15,big:0.13}};
 const FLOOR=FLOORS.TH.normal,FLOOR_BIG=FLOORS.TH.big;      // kept for older callers (Thai values)

 function isThai(country){return /^\s*(ไทย|thai|thailand|th)\s*$/i.test(String(country||''));}
 function table(country){return isThai(country)?bandsTH:bands;}
 function band(cost,country){for(const b of table(country)){if(cost<b.max)return b;}const t=table(country);return t[t.length-1];}
 function tierIndex(qty){qty=Number(qty);return qty>=1000?3:qty>=500?2:qty>=300?1:0;}
 /* Unrounded list price per unit for tier qi (0..3). */
 function listUnit(cost,qi,country){const b=band(cost,country);return cost*b.mult*(1-b.d[qi]);}
 function how(cost,qi,country){
  const b=band(cost,country);
  return (isThai(country)?'ซัพไทย · ':'ซัพจีน · ')+'Markup '+b.mult+'× · '+(b.d[qi]?'ส่วนลดเรท '+QS[qi].toLocaleString('en-US')+' ชิ้น −'+Math.round(b.d[qi]*100)+'%':'เรทเต็ม');
 }
 /* Floors for a unit cost at a quantity, given the (rounded) list price, the expense rate and the supplier country. */
 function floors(cost,qty,list,expense,country){
  const v=expense==null?EXPENSE:expense,F=isThai(country)?FLOORS.TH:FLOORS.CN;
  const fNormal=Math.ceil(cost/(1-v-F.normal)-1e-9);
  const fBig=Math.max(Math.ceil(DEAL_BIG/qty-1e-9),Math.ceil(cost/(1-v-F.big)-1e-9));
  const bigDeal=Math.max(list,fNormal)*qty>=DEAL_BIG;
  return {floor:fNormal,f15:fNormal,f13:fBig,fNormal,fBig,bigDeal,floorRate:F.normal,
   mgmtFloor:bigDeal?Math.min(fNormal,fBig):null,mgmtFloorRate:bigDeal&&fBig<fNormal?F.big:F.normal};
 }
 /* Full quote for one tier: cost per unit, tier index, supplier country, options {expense, qty}. */
 function quote(cost,qi,country,opt){
  opt=opt||{};
  const qty=opt.qty||QS[qi],v=opt.expense==null?EXPENSE:opt.expense;
  const list=Math.round(listUnit(cost,qi,country));
  const f=floors(cost,qty,list,v,country);
  const price=Math.max(list,f.floor);
  const rev=price*qty,tcogs=cost*qty,expense=rev*v,profit=rev-tcogs-expense;
  return {qty,list,price,clamped:price>list,floor:f.floor,floorRate:f.floorRate,bigDeal:f.bigDeal,
   needsApproval:f.bigDeal,mgmtFloor:f.mgmtFloor,mgmtFloorRate:f.mgmtFloorRate,lowProfit:profit<LOW_PROFIT,
   thai:isThai(country),band:band(cost,country),how:how(cost,qi,country),rev,tcogs,expense,profit,margin:rev?profit/rev:0};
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
  return {version:'3.4',QS,FLOOR,FLOOR_BIG,FLOORS,DEAL_BIG,LOW_PROFIT,EXPENSE,COMMISSION,DEFECT,bands,bandsTH,isThai,band,tierIndex,listUnit,how,floors,quote,
  FX_SOURCE,FX_ADD,FX_OLD,fxRate,chinaCost};
});

const ENGINE = globalThis.GoPremiumPricing;
export const MODEL_VERSION = 'v3.4';
export const MODEL_HASH = 'v34-20261212';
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
const GOLDEN = [[1.5,[4,3,3,3],[2,2,2,2]],[7.4,[19,16,15,13],[11,11,11,10]],[11,[28,24,22,20],[17,16,16,15]],[19.99,[50,43,40,35],[31,29,29,28]],[20.01,[48,41,37,32],[29,28,27,27]],[25,[60,52,47,40],[37,35,34,34]],[34.99,[84,72,66,56],[51,50,48,47]],[35.01,[79,68,61,54],[50,48,47,46]],[42,[95,81,74,64],[60,58,57,55]],[49.39,[111,96,87,76],[70,68,67,65]],[50.01,[84,76,73,69],[67,66,65,64]],[57,[96,87,83,79],[76,75,74,73]],[85,[143,130,124,117],[114,112,110,108]],[90,[151,138,132,124],[121,118,117,115]],[180,[302,275,263,248],[241,236,234,229]],[299,[502,457,437,412],[401,393,389,381]],[380,[589,548,530,512],[498,488,483,478]],[420,[651,605,586,566],[550,539,534,528]],[675,[992,943,923,903],[871,862,853,845]],[962.5,[1348,1307,1280,1267],[1222,1210,1210,1198]],[1200,[1620,1588,1571,1571],[1512,1497,1497,1497]],[1376,[1858,1820,1802,1802],[1734,1716,1716,1716]]];
for (const [cost, cn, th] of GOLDEN) {
  for (let qi = 0; qi < 4; qi++) {
    for (const [country, expect] of [['จีน', cn[qi]], ['ไทย', th[qi]]]) {
      const got = ENGINE.quote(cost, qi, country).price;
      if (got !== expect) throw new Error('[pricing-model.generated] engine mismatch: cost ' + cost + ' tier ' + ENGINE.QS[qi] + ' ' + country + ' expected ' + expect + ' got ' + got + ' - regenerate from the platform');
    }
  }
}
