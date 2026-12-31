const $=s=>document.querySelector(s);
let token=localStorage.getItem("nova_token")||"";
let user=null;
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n);
async function api(url,options={}){const headers={"Content-Type":"application/json",...(options.headers||{})};if(token)headers.Authorization="Bearer "+token;const r=await fetch(url,{...options,headers});const data=await r.json().catch(()=>({error:"Unexpected server response."}));if(!r.ok)throw new Error(data.error||"Request failed.");return data;}
function msg(id,text){$(id).textContent=text||"";}
function toast(text){const el=$("#toast");el.textContent=text;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),3500);}
function showAuth(){ $("#auth-panel").classList.remove("hidden");$("#dashboard").classList.add("hidden");$("#admin-panel").classList.add("hidden");$("#signout").classList.add("hidden");$("#hero-balance").textContent="Virtual demo funds"; }
function showDashboard(){ $("#auth-panel").classList.add("hidden");$("#dashboard").classList.remove("hidden");$("#signout").classList.remove("hidden");$("#holder").textContent=user.name;$("#balance").textContent=money(user.balance);$("#hero-balance").textContent=money(user.balance);loadAdmin(); }
function cell(row,value){const td=document.createElement("td");td.textContent=value==null?"":String(value);row.appendChild(td);return td;}
async function loadAdmin(){
 const panel=$("#admin-panel");
 try{
  const d=await api("/api/admin/overview");
  panel.classList.remove("hidden");
  $("#admin-users-count").textContent=d.users;$("#admin-leads-count").textContent=d.leads;$("#admin-orders-count").textContent=d.orders;
  const users=$("#admin-users");users.replaceChildren();
  (d.recentUsers||[]).forEach(u=>{const tr=document.createElement("tr");cell(tr,u.name);cell(tr,u.email);cell(tr,money(u.balance));cell(tr,u.created_at);users.appendChild(tr);});
  if(!users.children.length){const tr=document.createElement("tr");cell(tr,"No users yet.");users.appendChild(tr);}
  const leads=$("#admin-leads");leads.replaceChildren();
  (d.recentLeads||[]).forEach(l=>{const tr=document.createElement("tr");const contact=document.createElement("td");contact.textContent=l.name+" · "+l.email;tr.appendChild(contact);cell(tr,l.message);const status=document.createElement("td");const select=document.createElement("select");["NEW","CONTACTED","CLOSED"].forEach(v=>{const o=document.createElement("option");o.value=v;o.textContent=v;o.selected=v===l.status;select.appendChild(o);});select.addEventListener("change",async()=>{try{await api("/api/admin/leads/"+l.id,{method:"PATCH",body:JSON.stringify({status:select.value})});toast("Enquiry status updated.");}catch(e){toast(e.message);}});status.appendChild(select);tr.appendChild(status);cell(tr,l.created_at);leads.appendChild(tr);});
  if(!leads.children.length){const tr=document.createElement("tr");cell(tr,"No enquiries yet.");leads.appendChild(tr);}
  const audit=$("#admin-audit");audit.replaceChildren();
  (d.audit||[]).forEach(a=>{const div=document.createElement("div");div.className="order";const span=document.createElement("span");span.textContent=a.action+" — "+a.detail;const small=document.createElement("small");small.textContent=a.created_at;div.append(span,small);audit.appendChild(div);});
  if(!audit.children.length)audit.textContent="No activity recorded.";
 }catch(e){panel.classList.add("hidden");if(e.message!=="Admin access required.")msg("#admin-msg","");}
}
async function refresh(){if(!token){showAuth();return;}try{const d=await api("/api/me");user=d.user;showDashboard();await Promise.all([loadQuotes(),loadOrders()]);}catch{token="";localStorage.removeItem("nova_token");showAuth();}}
function saveSession(d){token=d.token;user=d.user;localStorage.setItem("nova_token",token);refresh();toast("Signed in to your demo account.");}
$("#login-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{saveSession(await api("/api/login",{method:"POST",body:JSON.stringify(Object.fromEntries(f))}));}catch(err){msg("#login-msg",err.message);}});
$("#register-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{saveSession(await api("/api/register",{method:"POST",body:JSON.stringify(Object.fromEntries(f))}));}catch(err){msg("#register-msg",err.message);}});
$("#signout").addEventListener("click",()=>{token="";user=null;localStorage.removeItem("nova_token");showAuth();toast("Signed out.");});
$("#admin-refresh").addEventListener("click",loadAdmin);
async function loadQuotes(){const d=await api("/api/quotes");$("#quotes").innerHTML=d.quotes.map(q=>'<div class="quote"><small>'+q.symbol+'</small><strong>'+Number(q.price).toFixed(q.price>100?2:4)+'</strong><small>'+(d.live?"EXNESS DEMO":"SIMULATED")+'</small></div>').join("");$("#market-source").textContent=d.live?"Exness MT5 demo feed · updated "+new Date(d.updatedAt).toLocaleTimeString():"Simulated fallback · waiting for MT5 demo feed";$("#symbol").innerHTML=d.quotes.map(q=>'<option value="'+q.symbol+'">'+q.symbol+'</option>').join("");}
async function loadOrders(){const d=await api("/api/orders");$("#orders").innerHTML=d.orders.length?d.orders.map(o=>'<div class="order"><span><b>'+o.side+' '+o.symbol+'</b><br>'+o.quantity+' @ '+Number(o.price).toFixed(4)+' · '+o.status+'</span>'+(o.status==="OPEN"?'<button data-close="'+o.id+'">Close</button>':"")+'</div>').join(""):"No demo orders yet.";$("#orders").querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",async()=>{try{await api("/api/orders/"+b.dataset.close+"/close",{method:"POST"});await refresh();toast("Demo position closed.");}catch(e){toast(e.message);}}));}
$("#order-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const d=await api("/api/orders",{method:"POST",body:JSON.stringify({symbol:f.get("symbol"),side:f.get("side"),quantity:Number(f.get("quantity"))})});msg("#order-msg",d.notice);await refresh();}catch(err){msg("#order-msg",err.message);}});
$("#lead-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const d=await api("/api/leads",{method:"POST",body:JSON.stringify(Object.fromEntries(f))});msg("#lead-msg",d.message);e.currentTarget.reset();}catch(err){msg("#lead-msg",err.message);}});
refresh();
loadQuotes().catch(()=>{});
setInterval(()=>loadQuotes().catch(()=>{}),5000);
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("/service-worker.js").catch(()=>{}));
