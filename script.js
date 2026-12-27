import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";

import { getFirestore, collection, getDocs, doc, getDoc, setDoc, addDoc, query, orderBy, limit, startAfter, getCountFromServer, where, runTransaction as fsTransaction } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";





import { getDatabase, ref, set, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";



let perPage = 20;
let currentCat = 'all';
let currentPage = 1;
let totalProductsCount = 0;
let lastVisible = null;
let pageCursors = {};

let isSearching = false;
let searchResults = [];

const firebaseConfig = {
   apiKey: "AIzaSyBRZ86_UnSvgPBEImKCr1D4gDyZISvlf0U",
  authDomain: "subodh-dukan.firebaseapp.com",
  projectId: "subodh-dukan",
  storageBucket: "subodh-dukan.firebasestorage.app",
  messagingSenderId: "368451643879",
  appId: "1:368451643879:web:ee91ef9d797b480bd4b542"
};
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const rtdb = getDatabase(app);

const MY_WHATSAPP = "918618265898";
let products = [];
let filtered = [];
let productCache = {};

// ===== 10 MINUTE CACHE START for read =====
let pageCache = {};
try{ pageCache = JSON.parse(localStorage.getItem("sd_page_cache") || "{}"); }catch(e){}
function cacheSave(){ try{ localStorage.setItem("sd_page_cache", JSON.stringify(pageCache)); }catch(e){} }
function cacheGet(key){
  let e = pageCache[key];
  if(!e) return null;
  if(Date.now() - e.t > 600000){ delete pageCache[key]; cacheSave(); return null; }
  return JSON.parse(JSON.stringify(e));
}
function cacheSet(key, data){
  pageCache[key] = { t: Date.now(), ...JSON.parse(JSON.stringify(data)) };
  cacheSave();
}
// ===== 10 MINUTE CACHE END =====

// Dukan close Band karne ke 
async function checkShopOpen(){
  try{
    const snap = await getDoc(doc(db, "settings", "shop"));
    if(snap.exists() && snap.data().open == false){
      document.getElementById("shopClosedBanner").style.display="flex";
    } else {
      document.getElementById("shopClosedBanner").style.display="none";
    }
  }catch(e){ console.log(e); }
}
checkShopOpen();


window.adjW = (id, delta, e, reset=false) => {
  if(e) e.stopPropagation();
  let p = filtered.find(x=>x.id===id) || products.find(x=>x.id===id);
  if(!p) return;
  if(!p._baseGram){
    p._baseGram = (parseFloat(p.qty)||1)*1000;
    p._basePrice = Number(p.price);
  }
  if(reset){ p._currGram = p._baseGram; }
  else { p._currGram = Math.max(100, (p._currGram || p._baseGram) + delta); }
  p.price = Math.round(p._basePrice / (p._baseGram/1000)); p._currKg = Math.round(p._currGram/100)/10;
  p.displayQty = p._currGram >= 1000? (p._currGram/1000).toFixed(p._currGram%1000==0?0:1)+'kg' : p._currGram+'g';
  
  if(cart[id]){
  cart[id] = p._currKg;
  localStorage.setItem("sd_cart", JSON.stringify(cart));
}
  
  
  render(filtered);
  calc();
}

let cart = JSON.parse(localStorage.getItem("sd_cart") || "{}");
let _isOrdering = false;

//  start CODE -back cart 0 

let _keepCart = false;
function clearFullCart(){
  if(_keepCart) return; // Signup pe ja rahe ho to mat hatao
  cart = {};
  localStorage.removeItem("sd_cart");

}

// back hoga tab khali hoga, Signup pe jayega tab nahi


//window.addEventListener('pagehide', clearFullCart);
//window.addEventListener('beforeunload', clearFullCart);

window.addEventListener('pageshow', (e)=>{
  if(e.persisted) render(filtered);
});

//  CODE END back cart 0

let villageCharges = {};

let deliveryConfig = { maxKm: 5 };

function getVillageCharge(){
  try{
    let cust = JSON.parse(localStorage.getItem("customer") || "{}");
    let vil = (cust.village || "Bandua").toLowerCase().trim();
    for(let k in villageCharges){
      if(k.toLowerCase().trim() === vil) return Number(villageCharges[k] || 0);
    }
    return 0;
  }catch(e){ return 0; }
}

async function loadVillageCharges(){
  try{
    const snap = await getDoc(doc(db, "settings", "villages"));
    if(snap.exists() && snap.data().list){
           villageCharges = {};
     
      snap.data().list.forEach(v=>{
        villageCharges[v.name] = Number(v.charge || 0);
      });
    }
  }catch(e){}
  calc();
}
loadVillageCharges();

//let _userDistance = 0;

window._dCharge = 0;





async function load(){
 try{
    let baseCollection = collection(db, "products");
    let countQuery = baseCollection;
    let firstQ = null;

    if (currentCat !== 'all') {
      countQuery = query(baseCollection, where("cat", "==", currentCat));
      firstQ = query(baseCollection, where("cat", "==", currentCat), orderBy("name"), limit(perPage));
    } else {
      firstQ = query(baseCollection, orderBy("name"), limit(perPage));
    }

    let cachedFirst = cacheGet(currentCat + "_1"); // Pehla page cache me hai kya
    const [snapSet, snapMax, countSnap, snap] = await Promise.all([
      getDoc(doc(db, "settings", "delivery")).catch(()=>null),
      getDoc(doc(db, "settings", "maxKm")).catch(()=>null),
      cachedFirst ? Promise.resolve(null) : getCountFromServer(countQuery),
      cachedFirst ? Promise.resolve(null) : getDocs(firstQ)
    ]);

    if(snapSet && snapSet.exists()){
      let d = snapSet.data();
      if(d.perMeter) d.perMeter = parseFloat(d.perMeter);
      if(d.base) d.base = parseFloat(d.base);
      deliveryConfig = {...deliveryConfig, ...d};
    }
    if(snapMax && snapMax.exists()){
      deliveryConfig.maxKm = snapMax.data().km;
    }

   
   
       if(cachedFirst){
      // Cache se pehla page, read zero
      totalProductsCount = cachedFirst.total;
      products = cachedFirst.items;
      lastVisible = null;
    }else{
      totalProductsCount = countSnap.data().count;
      products = snap.docs.map(d=>({id:d.id, ...d.data()}));
      lastVisible = snap.docs[snap.docs.length-1];
      pageCursors[2] = lastVisible;
      cacheSet(currentCat + "_1", { items: products, total: totalProductsCount }); // Pehla page yaad rakho
    }

    if(products.length==0){
      document.getElementById("grid").innerHTML = "No products in Firebase - Add products first";
      return;
    }
    filtered = [...products];
    render(filtered);
    calc();
    applyCatVisibility();
  }catch(e){
    console.error(e);
    document.getElementById("grid").innerHTML = "Error: "+e.message;
  }
}








function render(list){
  if(!list) list = filtered;
  filtered = list;
    list.forEach(p=>{ productCache[p.id]=p; });
  
  window.currentPage = window.currentPage || 1;
  currentPage = window.currentPage;
  let pageList = filtered;
let total = Math.ceil(totalProductsCount/perPage);
  let h="";
  
 
  pageList.forEach((p)=>{
    let realId = p.id;
    
    let isOut = p.available === 'no' || (p.stock !== undefined && p.stock !== '' && Number(p.stock) <= 0);
    
  let qty = cart[realId]||0;

    
 
 
 
let btn = isOut ? `<button disabled style="width:82px; min-width:82px; max-width:82px; height:28px; margin-left:auto; flex-shrink:0;
background:#ffe5e5; color:#d00; border:1.5px solid #d00; border-radius:8px; font-size:12px; font-weight:700; white-space:nowrap; display:flex; align-items:center; justify-content:center; padding:0;">Out of stock</button>`: qty==0? `<button class="addBtn" onclick="changeQ('${realId}',1)">+ Add</button>`: `<div class="qtyBox"><button onclick="changeQ('${realId}',-1)">-</button><span>${qty}</span><button onclick="changeQ('${realId}',1)">+</button></div>`;
 
 
  
  
    let isKg = p.qty && p.qty.toLowerCase().includes('kg');
    let weightBar = "";
    if(isKg){
      let show = p.displayQty || p.qty;
   weightBar = `<div style="display:flex;gap:2px;justify-content:center;align-items:center;height:26px;white-space:nowrap"><button onclick="adjW('${realId}',-100,event)" style="padding:2px 4px;font-size:8px;border:1px solid #bbb;border-radius:8px">-100g</button><button onclick="adjW('${realId}',-1000,event)" style="padding:2px 4px;font-size:8px;border:1px solid #bbb;border-radius:8px">-1kg</button><button onclick="adjW('${realId}',0,event,true)" style="padding:2px 5px;font-size:8px;border:1px solid #7a0c1a;border-radius:8px;background:#e8f5e9;font-weight:800">${show}</button><button onclick="adjW('${realId}',100,event)" style="padding:2px 4px;font-size:8px;border:1px solid #bbb;border-radius:8px">+100g</button><button onclick="adjW('${realId}',1000,event)" style="padding:2px 4px;font-size:8px;border:1px solid #bbb;border-radius:8px">+1kg</button></div>`;
    } else {
      weightBar = `<div style="height:26px"></div>`;
    }
   
 
h+=`<div class="card" style="display:flex;flex-direction:column;justify-content:space-between;height:295px"><div style="display:flex;flex-direction:column"><div style="height:120px;width:100%;background:#f0f2f5;border-radius:16px;display:flex;align-items:center;justify-content:center;overflow:hidden;">${p.img && !p.img.includes('placeholder') && !p.img.includes('via.') ? `<img loading="lazy" src="${p.img}" onclick="zoomImg('${p.img}')" style="height:120px;width:100%;object-fit:contain">` : ``}</div><h3 style="height:36px;overflow:hidden;margin:6px 0;font-size:14px;line-height:18px">${p.name}</h3>${weightBar}</div><div class="pricerow" style="display:flex;flex-direction:column;align-items:flex-end;gap:6px"><span class="price" style="align-self:flex-start">₹${p.price}${qty>0 ? `<div style="font-size:11px;color:#7a0c1a">Total: ₹${Math.round(p.price*qty)}</div>` : `<div style="height:14px"></div>`}</span>${btn}</div></div>`;
 
  });
  
  
  
  document.getElementById("grid").innerHTML = h || "No products";
 
  if(total==0) total=1;
  

  let ph=`<button class="page-btn" onclick="window.goPrev()" ${window.currentPage==1?'disabled':''}>Prev</button>`;
let startPage = Math.max(1, window.currentPage - 1);
let endPage = Math.min(total, startPage + 2);
if(endPage - startPage < 2){ startPage = Math.max(1, endPage - 2); }
for(let i=startPage; i<=endPage; i++){
  
  
  ph+=`<button class="page-btn ${i==window.currentPage?'active':''}" onclick="window.goPage(${i})">${i}</button>`;
}
ph+=`<button class="page-btn" onclick="window.goNext(${total})" ${window.currentPage==total?'disabled':''}>Next</button>`;
  

  document.querySelector(".pagination").innerHTML = "";
}
window.render = render;


window.goPage=async(n)=>{
  if(isSearching){
    window.currentPage=n; currentPage=n;
    render(searchResults.slice((n-1)*perPage, n*perPage));
    return;
  }
  // Dekha hua page cache se do, read zero
let cachedPage = cacheGet(currentCat + "_" + n);
if(cachedPage){
  window.currentPage = n; currentPage = n;
  totalProductsCount = cachedPage.total;
  products = cachedPage.items;
  filtered = [...products];
  render(filtered);
  return;
}
// Pichla page cache me hai to wahi se aage badho
if(n > 1 && !pageCursors[n]){
  let prev = cacheGet(currentCat + "_" + (n-1));
  if(prev && prev.items.length){
    let cs = await getDoc(doc(db, "products", prev.items[prev.items.length-1].id));
    if(cs.exists()) pageCursors[n] = cs;
  }
}
  
  
  // end Dekha hua page cache se do, read zero
  
  
  
  let base = collection(db, "products");
  let makeQ = (cursor)=> currentCat=='all'
    ? (cursor ? query(base, orderBy("name"), startAfter(cursor), limit(perPage)) : query(base, orderBy("name"), limit(perPage)))
    : (cursor ? query(base, where("cat","==",currentCat), orderBy("name"), startAfter(cursor), limit(perPage)) : query(base, where("cat","==",currentCat), orderBy("name"), limit(perPage)));
  if(n>1 && !pageCursors[n]){
    let cursor = null;
    for(let p=1; p<n; p++){
      if(pageCursors[p+1]){ cursor = pageCursors[p+1]; continue; }
      let s = await getDocs(makeQ(cursor));
      if(s.docs.length===0) break;
      cursor = s.docs[s.docs.length-1];
      pageCursors[p+1] = cursor;
    }
  }
  const snap = await getDocs(makeQ(n==1 ? null : pageCursors[n]));
  if(snap.docs.length===0) return;
  window.currentPage=n; currentPage=n;
  products = snap.docs.map(d=>({id:d.id,...d.data()}));
  lastVisible = snap.docs[snap.docs.length-1];
  pageCursors[n+1]=lastVisible;
    cacheSet(currentCat + "_" + n, { items: products, total: totalProductsCount }); // Page yaad rakho
  
  filtered=[...products];
  render(filtered);
}



window.goNext=async(total)=>{
  if(window.currentPage<total){
    await window.goPage(window.currentPage+1);
  }
}





window.goPrev=async()=>{ if(window.currentPage>1) await window.goPage(window.currentPage-1); }





window.changeQ = (id, d) => {
    let sp = productCache[id] || filtered.find(x=>x.id===id) || products.find(x=>x.id===id);
  if(d > 0 && sp && sp.stock !== undefined && sp.stock !== '' && (cart[id]||0) >= Number(sp.stock)){
    alert('Sirf ' + sp.stock + ' bacha hai');
    return;
  }
  
  let p2 = filtered.find(x=>x.id===id); if(p2 && p2.qty && p2.qty.toLowerCase().includes('kg')){ if(d<0){ p2._currGram=(p2._currGram||1000)-1000; if(p2._currGram<=0){ delete cart[id]; } else { p2._currKg=Math.round(p2._currGram/100)/10; p2.displayQty=p2._currKg+'kg'; cart[id]=p2._currKg; } } else { if(!cart[id]){ cart[id]=p2._currKg||1; } else { p2._currGram=(p2._currGram||1000)+1000; p2._currKg=Math.round(p2._currGram/100)/10; p2.displayQty=p2._currKg+'kg'; cart[id]=p2._currKg; } } localStorage.setItem("sd_cart",JSON.stringify(cart)); render(filtered); calc(); return; } let q=(cart[id]||0)+d;

  if(q<=0) delete cart[id]; else cart[id]=q;
  localStorage.setItem("sd_cart",JSON.stringify(cart));
  render(filtered); calc();
}


 
 
 window.calc=()=>{
  let total=0;
   
  
  
  for(let id in cart){
    let prod = productCache[id] || products.find(x=>x.id===id) || filtered.find(x=>x.id===id) ;
 
   
    if(prod){
      total+= Math.round(Number(prod.price)*cart[id]);
    }
  }
  let items = Object.keys(cart).length;

    let dCharge = getVillageCharge();
  
  window._billTotal = total;
  window._dCharge = dCharge;
  

  if(items==0){
    if(dCharge > 0){
      document.getElementById("tot").innerHTML=`Total ₹0<br><small>Delivery ${dCharge} | Add item</small>`;
    } else {
      document.getElementById("tot").innerHTML=`Total ₹0<br><small>0 items</small>`;
    }
  } else {
    let gt = total + dCharge;
    document.getElementById("tot").innerHTML=`Total ₹${Math.round(gt)}<br><small>${Math.round(total)}+Delivery ${dCharge}</small>`;
  }
  document.getElementById("cnt").innerText=items+" items";
}


// Category ON/OFF 
async function applyCatVisibility(){
  // ON/OFF cache se, 7 read bache
  let cachedCats = cacheGet("cats");
  if(cachedCats){
  
    for(let c in cachedCats.states){
      if(!cachedCats.states[c]){
        document.querySelectorAll(`.cats button`).forEach(btn=>{
          if(btn.getAttribute('onclick')?.includes(`'${c}'`)) btn.style.display = 'none';
        });
      }
    }
    return;
  }
  // end ON/OFF cache se


const CATS = ['worship','grocery','beauty','stationary','daily','electrical','hardware'];
 
 //  FORE READ 10 MINAT Category cache hai to Firebase se 7 baar mat puchho
let catCached = cacheGet("cats");
if(catCached){
  for(let c of CATS){
    // Jo category band hai, uska button chhupa do
    if(!catCached.states[c]){
      document.querySelectorAll(`.cats button`).forEach(btn=>{
        if(btn.getAttribute('onclick')?.includes(`'${c}'`)) btn.style.display = 'none';
      });
    }
  }
  return; // Cache mil gaya, aage mat badho
}
let catStates = {}; 
//FORE READ 10 MINAT Naya jawab yahan jama hoga
 
 
 
 
  for(let c of CATS){
    try{
      let snap = await getDoc(doc(db, "settings", "cat_"+c));
      let active = snap.exists()? snap.data().active : true;
      catStates[c] = active; // Is category ka ON/OFF yaad rakho
      if(!active){
        document.querySelectorAll(`.cats button`).forEach(btn=>{
          if(btn.getAttribute('onclick')?.includes(`'${c}'`)){
            btn.style.display = 'none';
          }
        });
      }
    }catch(e){}
  }

cacheSet("cats", { states: catStates }); // 10 minute ke liye save kar do
  
} 



window.filterC = async (c, btn) => {
  document.querySelectorAll('.cats button').forEach(b=>b.classList.remove('active'));
  if(btn) btn.classList.add('active');
  currentCat = c;
  window.currentPage = 1;
  currentPage = 1;
  lastVisible = null;
  pageCursors = {};

  // Dekhi hui category cache se do, read zero
  isSearching = false;
  let cachedCat = cacheGet(c + "_1");
  if(cachedCat){
    totalProductsCount = cachedCat.total;
    products = cachedCat.items;
    filtered = [...products];
    render(filtered);
    return;
  }
  // end Dekhi hui category cache se do, read zero



  let base = collection(db, "products");
  let countQ = c=='all'? base : query(base, where("cat","==",c));
  const countSnap = await getCountFromServer(countQ);
  totalProductsCount = countSnap.data().count;

  let q;
  if(c == 'all'){
    q = query(base, orderBy("name"), limit(perPage));
  } else {
    
    q = query(base, where("cat", "==", c), orderBy("name"), limit(perPage));
  }
  const snap = await getDocs(q);
  products = snap.docs.map(d=>({id:d.id,...d.data()}));
  lastVisible = snap.docs[snap.docs.length-1];
  pageCursors[2]=lastVisible;
    // Category yaad rakho
    cacheSet(c + "_1", { items: products, total: totalProductsCount }); // Category yaad rakho
  
  filtered = [...products];
  render(filtered);
}







//new search start - SERVER SEARCH

let searchTimer = null;
window.searchP = async () => {
  let q = document.getElementById("search").value.toLowerCase().trim();
  if(searchTimer) clearTimeout(searchTimer);
  if(q==""){
        isSearching = false;
    searchResults = [];
    currentPage = 1;
    pageCursors = {};
    
    window.currentPage = 1;
    await load(); 
    return;
  }

  searchTimer = setTimeout(async ()=>{
    
        // Wahi shabd dobara, cache se jawab, read zero
    let cachedSearch = cacheGet("search_" + q);
    if(cachedSearch){
      filtered = cachedSearch.items;
      totalProductsCount = cachedSearch.items.length;
      window.currentPage = 1;
      currentPage = 1;
      isSearching = true;
      searchResults = [...cachedSearch.items];
      render(filtered.slice(0, perPage));
      return;
    }
    // end cache se jawab
    
    
    const base = collection(db, "products");
    let result = [];
    let seen = {};
    let newSearchOK = false;
    try{
      // 1. Naam se - naya tareeka
      const snap1 = await getDocs(query(base, where("nameLower", ">=", q), where("nameLower", "<=", q + "\uf8ff"), orderBy("nameLower"), limit(20)));
      snap1.forEach(d => {
        if(!seen[d.id]){ seen[d.id]=1; result.push({id:d.id, ...d.data()}); }
      });
      newSearchOK = true;

      // 2. Keywords se
      try{
        const snap2 = await getDocs(query(base, where("keywords", "array-contains", q), limit(20)));
        snap2.forEach(d => {
          if(!seen[d.id]){ seen[d.id]=1; result.push({id:d.id, ...d.data()}); }
        });
      }catch(e){}

      // 3. Category se
      try{
        const snap3 = await getDocs(query(base, where("cat", "==", q), limit(20)));
        snap3.forEach(d => {
          if(!seen[d.id]){ seen[d.id]=1; result.push({id:d.id, ...d.data()}); }
        });
      }catch(e){}

    }catch(e){ console.log("New search fail, purana chalega:", e.message); }

    // SAFETY - Agar naya search fail ho gaya ya kuch nahi mila, to purana wala chalao
    // Taaki customer ko kabhi khali na dikhe
    if(!newSearchOK || result.length === 0){
      try{
        const snapOld = await getDocs(query(base, limit(100)));
        let all = snapOld.docs.map(d=>({id:d.id,...d.data()}));
        let oldResult = all.filter(p=>{
          let name = (p.nameLower || p.name || "").toLowerCase();
          let kw = (p.keywords || []).join(" ").toLowerCase();
          let cat = (p.cat || "").toLowerCase();
          return name.includes(q) || kw.includes(q) || cat.includes(q);
        });
        // Purana wala tabhi lo jab usme kuch mila ho
        if(oldResult.length > 0) result = oldResult;
      }catch(e){}
    }

    if(result.length > 0) cacheSet("search_" + q, { items: result }); // Jawab yaad rakho
    filtered = result; 
    totalProductsCount = result.length;
    window.currentPage = 1;
        currentPage = 1;
    isSearching = true;
    searchResults = [...result];
    
    render(filtered.slice(0, perPage));
  }, 300);
}

// new search end




const MY_UPI_ID = "subopradhan4@ybl";
const MY_SHOP_NAME = "Bandua  Store";

window.removeCartItem = (id) => {
  delete cart[id];
  localStorage.setItem("sd_cart", JSON.stringify(cart));
  render(filtered);
  calc();
  window.viewC();
};

window.viewC = async () => {
  for (let id in cart) {
    if (!productCache[id]) {
      try {
        let snap = await getDoc(doc(db, "products", id));
        if (snap.exists()) productCache[id] = { id: snap.id, ...snap.data() };
      } catch(e) {}
    }
  }
  calc();
  let ids = Object.keys(cart).filter(id => productCache[id]);
  let old = document.getElementById('cartModal');
let oldScroll = old ? old.querySelector('div').scrollTop : null;
if (old) old.remove();

let h = `<div id="cartModal" onclick="if(event.target===this)this.remove()" style="position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:flex-end;touch-action:none;overscroll-behavior:none">
  
 <div style="background:#fff;width:100%;max-height:85vh;overflow:auto;overscroll-behavior:contain;touch-action:pan-y;border-radius:20px 20px 0 0;padding:16px">
  <div style="display:flex;justify-content:space-between;align-items:center">
  <h3 style="margin:0">🛒 My Cart (${ids.length} item)</h3>
  <button onclick="document.getElementById('cartModal').remove()" style="border:0;background:#eee;border-radius:50%;width:32px;height:32px;font-size:18px">×</button>
  </div><hr>`;

  if (ids.length == 0) {
    h += `<p style="text-align:center;padding:30px">Cart khali hai, pehle item Add karo</p>`;
  } else {
    ids.forEach(id => {
      let p = productCache[id];
      h += `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid #eee">
      <div style="flex:1"><b>${p.name}</b><br><small>₹${Math.round(p.price)} x ${cart[id]} = ₹${Math.round(p.price * cart[id])}</small></div>
      <div style="display:flex;gap:6px;align-items:center">
      <button onclick="changeQ('${id}',-1);viewC()" style="width:30px;height:30px">-</button>
      <b>${cart[id]}</b>
      <button onclick="changeQ('${id}',1);viewC()" style="width:30px;height:30px">+</button>
      <button onclick="removeCartItem('${id}')" style="width:34px;height:30px;background:#ffe5e5;border:1px solid #f99;border-radius:8px;color:#d00;font-size:16px;font-weight:900">✕</button>
      </div></div>`;
    });
    let gt = (window._billTotal || 0) + (window._dCharge || 0);
    h += `<h3 style="text-align:right">Total ₹${Math.round(gt)}<br><small>Item ₹${Math.round(window._billTotal || 0)} + Delivery ₹${window._dCharge || 0}</small></h3>
    <button onclick="document.getElementById('cartModal').remove();order()" style="width:100%;padding:14px;background:#7a0c1a;color:#fff;border:0;border-radius:12px;font-size:17px;font-weight:800">Order Now</button>`;
  }
  h += `</div></div>`;
  document.body.insertAdjacentHTML('beforeend', h);

 
 let cm=document.querySelector('#cartModal > div');
if(cm){
  cm.style.overscrollBehavior='contain';
  cm.scrollTop = oldScroll !== null ? oldScroll : cm.scrollHeight;
}
document.documentElement.style.overscrollBehavior='none';
  
};

window.MY_WHATSAPP = window.MY_WHATSAPP || "8618265898";






function addToCart(id){
  cart[id] = (cart[id]||0) + 1;
  let cust = JSON.parse(localStorage.getItem("customer") || "{}");
  let m = cust.phone || "guest";
  set(ref(rtdb, "carts/"+m), cart);
  localStorage.setItem("sd_cart", JSON.stringify(cart));
  render(filtered);
  calc();
}

window.order = async () => {
    if (_isOrdering) return;
 
   
 
 
  _isOrdering = true;
  
  document.getElementById('orderLoader').style.display = 'flex';
  // Pehle Signup check
  let custCheck = JSON.parse(localStorage.getItem("customer") || "{}");
  if(!custCheck.name || !custCheck.phone || custCheck.phone.length < 10){
    _keepCart = true;
        _isOrdering = false;
    
    document.getElementById('orderLoader').style.display = 'none';
    
    location.href = 'signup.html';
    return;
  }






 

  

   await loadVillageCharges();
 
  calc();
  let cust = JSON.parse(localStorage.getItem("customer") || "{}");
  let name = cust.name || "Customer";
  let mobile = cust.phone || "";
  let village = cust.village || "BANDUA";
  if(!mobile || mobile.length < 10){
    mobile = prompt("Mobile Number likhiye:", "");
       
    if(!mobile || mobile.length < 10){ document.getElementById('orderLoader').style.display = 'none'; _isOrdering = false; return; }
    
    cust.phone = mobile;
    localStorage.setItem("customer", JSON.stringify(cust));
  }


  let cleanWA = (window.MY_WHATSAPP+"").replace(/\D/g,'');
  if(cleanWA.length == 10) cleanWA = "91" + cleanWA;

let allItems = [];
let allMap = {};
for(let id in cart){
  let p = productCache[id] || products.find(x=>x.id===id) || filtered.find(x=>x.id===id);
  if(p){ allItems.push(p); allMap[p.id]=p; }
}
  
  
  if(!allItems.length){ document.getElementById('orderLoader').style.display = 'none'; alert("Sorry! Pahle item add kijiye"); _isOrdering = false; return; }

   try{
    await fsTransaction(db, async (t)=>{
      let rows = [];
      for(let p of allItems){
        let snap = await t.get(doc(db, "products", p.id));
        let data = snap.exists() ? snap.data() : {};
        if(data.stock !== undefined && data.stock !== ''){
          if(Number(data.stock) < cart[p.id]) throw new Error(data.name + ' sirf ' + data.stock + ' bacha hai');
          rows.push({ref: doc(db, "products", p.id), left: Number(data.stock) - cart[p.id]});
        }
      }
     
    });
  }catch(e){
    document.getElementById('orderLoader').style.display = 'none';
    _isOrdering = false;
    alert(e.message);
    return;
  }
  
  let dateTime = new Date().toLocaleString('en-IN');
  

  let msg = `*🛒 BANDUA STORE ORDER*\n*Date: ${dateTime}*\n📞 Admin No: +${cleanWA}\n\n*Name- ${name}*\n*Mobile no- ${mobile}*\n*Village- ${village}*\n\n`;
  let grandTotal = 0;
  allItems.forEach(p=>{
    let amt = Math.round(p.price*cart[p.id]);
    grandTotal += amt;
    msg += `🔹 *${p.name}* x ₹${Math.round(p.price)} x ${cart[p.id]} = ₹${amt}\n`;
  });
  msg += `\n*Total Item : ${Object.keys(cart).length}*\n*Total: ₹${grandTotal}*\n*Delivery: ₹${window._dCharge}*\n*Grand Total: ₹${grandTotal + (window._dCharge||0)}*\n*Delivery Time: ${window.deliveryFinalTime}*\n*THANKS 🙏*\n\n`;

  
  
  // BS01 bill


 
 
  let orderId = 'BS01';
  try{
    let counterRef = doc(db, "settings", "orderCounter2");
let n = await fsTransaction(db, async (t)=>{
  let snap = await t.get(counterRef);
  let cur = snap.exists() ? (snap.data().count || 0) : 0;
  let next = cur + 1;
  while(true){
    let checkId = 'BS' + String(next).padStart(2,'0');
    let old = await t.get(doc(db, "orders", checkId));
    if(!old.exists()) break;
    next = next + 1;
  }
  t.set(counterRef, { count: next });
  return next;
});
    if(n > 100000){ n = 1; }
    orderId = 'BS' + String(n).padStart(2,'0');
    // backup - phone me bhi save rakho
    localStorage.setItem('lastBS', n);
  }catch(e){
    document.getElementById('orderLoader').style.display = 'none';
    _isOrdering = false;
       alert('Net slow hai, dobara tray kijye.');
    return;
  }





let orderData = {
  orderId: orderId,
  cart: cart,
  allItems: allItems,
  allMap: allMap,
  msg: msg,
  total: grandTotal,
  dCharge: window._dCharge||0,
  grand: grandTotal + (window._dCharge||0),
  customer: cust,
  name: name, mobile: mobile, village: village,
  
  deliveryTime: window.deliveryFinalTime,
  time: dateTime,
  createdAt: new Date(),
  status: 'new'
};


try{
  await fsTransaction(db, async (t)=>{
    let rows = [];
    for(let p of allItems){
      let snap = await t.get(doc(db, "products", p.id));
      let data = snap.exists() ? snap.data() : {};
      if(data.stock !== undefined && data.stock !== ''){
        if(Number(data.stock) < cart[p.id]) throw new Error(data.name + ' sirf ' + data.stock + ' bacha hai');
        rows.push({ref: doc(db, "products", p.id), left: Number(data.stock) - cart[p.id]});
      }
    }
    rows.forEach(r=> t.update(r.ref, {stock: r.left}));
    t.set(doc(db, "orders", orderId), orderData);
  });
}catch(e){
  document.getElementById('orderLoader').style.display = 'none';
  _isOrdering = false;
  alert('Order nahi hua, dobara try kijye');
  return;
}




// for telegram 

try{
   fetch("https://api.telegram.org/bot9245990422:AAEc7eW4hXCtnZnfRTMOsxY_5RaoDmCMrv4/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: "5116765160",
          text: "Order No: " + orderId + "\n" + msg.replaceAll("*","").replace("Mobile no- ", "Mobile no- +91")
    }),
    keepalive: true
}).catch(()=>{});
}catch(e){}

// for telegram end



localStorage.setItem('lastOrder', JSON.stringify(orderData));


// --- khatam ---




  // cart clear pehle
  let mobileForClear = mobile;
  cart={};
  set(ref(rtdb, "carts/"+mobileForClear), {});
  localStorage.removeItem("sd_cart");
 
 
  render(allItems);
  calc();


document.getElementById('orderLoader').style.display = 'none';
_isOrdering = false;
  window.location.href = 'bill.html?id=' + orderId;
}
   
   

window.zoomImg = (src)=>{
  document.getElementById("zoomedImg").src = src;
  document.getElementById("imgZoomModal").style.display="flex";
}
window.closeZoom = ()=>{
  document.getElementById("imgZoomModal").style.display="none";
}

// ===== PACKET SE ITEM PADHO START =====
// Customer ab 2311 item nahi padhta, sirf 10 packet padhta hai
// Rate aur stock ki alag list har baar fresh padhta hai,
// isliye rate/stock badlo to turant dikhega, button nahi dabana
let allProducts = [];
let currentList = [];

function applyFreshList(fresh){
  if(!fresh) return;
  allProducts.forEach(p=>{
    let f = fresh[p.id];
    if(f === undefined) return;
    if(typeof f === 'number'){ p.stock = f; }
    else {
      if(f.price !== undefined) p.price = f.price;
      if(f.stock !== undefined) p.stock = f.stock;
      if(f.available !== undefined) p.available = f.available;
    }
  });
}

async function loadCatalog(){
  if(allProducts.length) return;
  const metaSnap = await getDoc(doc(db, "catalog", "meta"));
  if(!metaSnap.exists()) throw new Error("Packet nahi bana hai, admin me button dabao");
  let meta = metaSnap.data();

  let saved = null;
  try{ saved = JSON.parse(localStorage.getItem("sd_catalog") || "null"); }catch(e){}

  if(saved && saved.version === meta.version && saved.items && saved.items.length){
    allProducts = saved.items; // Phone me rakha hai, read zero
  } else {
    let parts = [];
    for(let i=0;i<meta.chunks;i++){
      parts.push(getDoc(doc(db, "catalog", "chunk_"+i)));
    }
    let snaps = await Promise.all(parts);
    allProducts = [];
    snaps.forEach(s=>{ if(s.exists()) allProducts = allProducts.concat(s.data().items || []); });
    try{ localStorage.setItem("sd_catalog", JSON.stringify({version:meta.version, items:allProducts})); }catch(e){}
  }

  // Rate/stock ki fresh list, sirf 2 read
  try{
    let [stockSnap, overSnap] = await Promise.all([
      getDoc(doc(db, "catalog", "stock")),
      getDoc(doc(db, "catalog", "override"))
    ]);
    if(stockSnap.exists()) applyFreshList(stockSnap.data().map);
    if(overSnap.exists()) applyFreshList(overSnap.data().map);
  }catch(e){}

  allProducts.forEach(p=>{ productCache[p.id] = p; });
}

let shownCount = 20;
let _loadingMore = false;

function showPage(n){
  window.currentPage = 1; currentPage = 1;
  shownCount = perPage;
  totalProductsCount = currentList.length;
  products = currentList.slice(0, shownCount);
  filtered = [...products];
  render(filtered);
  calc();
}



window.addEventListener('scroll', ()=>{
   if(document.getElementById('cartModal')) return;
 
  if(_loadingMore) return;
  if(shownCount >= currentList.length) return;
  if(window.innerHeight + window.scrollY < document.body.offsetHeight - 600) return;
  _loadingMore = true;

  // Gol-gol ghumao
  document.querySelector(".pagination").innerHTML =
    '<div style="display:flex;justify-content:center;padding:20px 0 90px">' +
    '<div style="width:36px;height:36px;border:4px solid #ddd;border-top:4px solid #7a0c1a;border-radius:50%;animation:spin 0.8s linear infinite"></div></div>';

  setTimeout(()=>{
    shownCount += perPage;
    products = currentList.slice(0, shownCount);
    filtered = [...products];
    render(filtered);
    document.querySelector(".pagination").innerHTML = "";
    calc();
    _loadingMore = false;
  }, 400);
});



load = async ()=>{
  try{
    let [snapSet, snapMax] = await Promise.all([
      getDoc(doc(db, "settings", "delivery")).catch(()=>null),
      getDoc(doc(db, "settings", "maxKm")).catch(()=>null)
    ]);
    if(snapSet && snapSet.exists()){
      let d = snapSet.data();
      if(d.perMeter) d.perMeter = parseFloat(d.perMeter);
      if(d.base) d.base = parseFloat(d.base);
      deliveryConfig = {...deliveryConfig, ...d};
    }
    if(snapMax && snapMax.exists()) deliveryConfig.maxKm = snapMax.data().km;

    await loadCatalog();
    isSearching = false;
    currentList = currentCat=='all' ? [...allProducts] : allProducts.filter(p=>p.cat===currentCat);
    showPage(1);
    applyCatVisibility();
  }catch(e){
    console.error(e);
    document.getElementById("grid").innerHTML = "Error: " + e.message;
  }
};

window.goPage = async (n)=>{
  await loadCatalog();
  showPage(n);
};

window.filterC = async (c, btn)=>{
  document.querySelectorAll('.cats button').forEach(b=>b.classList.remove('active'));
  if(btn) btn.classList.add('active');
  currentCat = c;
  isSearching = false;
  await loadCatalog();
  currentList = c=='all' ? [...allProducts] : allProducts.filter(p=>p.cat===c);
  showPage(1);
};

window.searchP = async ()=>{
  let q = document.getElementById("search").value.toLowerCase().trim();
  if(searchTimer) clearTimeout(searchTimer);
  if(q==""){ isSearching=false; currentCat='all'; await load(); return; }
  searchTimer = setTimeout(async ()=>{
    await loadCatalog();
    let words = q.split(/\s+/);
    
     
        let qNo = q.replace(/\s+/g, "");
    currentList = allProducts.filter(p=>{
      let hay = ((p.nameLower||p.name||"") + " " + (p.keywords||[]).join(" ") + " " + (p.cat||"")).toLowerCase();
      let hayNo = hay.replace(/\s+/g, "");
      return words.every(w=>hay.includes(w)) || hayNo.includes(qNo);
    });
    
    
    isSearching = true;
    searchResults = [...currentList];
    showPage(1);
  }, 300);
};
// ===== PACKET SE ITEM PADHO END =====


load();

// srart Admin se Delivery Time control


window.deliveryFinalTime="6:00pm";
(async()=>{
  try{
  const snap = await getDoc(doc(db,"settings","delivery"));
  if(snap.exists()){
    let t = snap.data().deliveryTime;
    if(t){
      window.deliveryFinalTime=t;
      document.getElementById("deliveryLoc").innerText="🚚 DELIVERY: "+t;
      document.getElementById("deliveryLoc").style.fontWeight="900";
    }
  }

 }catch(e){}
})();

// end

new MutationObserver(()=>{
  document.body.style.overflow =
    document.getElementById('cartModal') ? 'hidden' : '';
}).observe(document.body,{childList:true});


let _cartStartY = 0;
document.addEventListener('touchstart', e=>{
  _cartStartY = e.touches[0].clientY;
}, {passive:true});



document.addEventListener('touchmove', e=>{
  let inner = document.querySelector('#cartModal > div');
  if(!inner) return;
  let y = e.touches[0].clientY;
  let dy = y - _cartStartY;
  _cartStartY = y;
  if(!inner.contains(e.target)){ e.preventDefault(); return; }
  if(dy > 0 && inner.scrollTop <= 0) e.preventDefault();
  if(dy < 0 && inner.scrollTop + inner.clientHeight >= inner.scrollHeight - 1) e.preventDefault();
}, {passive:false});


