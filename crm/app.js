/* Kleer CRM. Local-first: everything lives in this browser's localStorage. */
(function(){
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>'$'+Math.round(n||0).toLocaleString();
const pct=n=>isFinite(n)?Math.round(n*100)+'%':'n/a';
const uid=()=>Math.random().toString(36).slice(2,10);
const today=()=>new Date().toISOString().slice(0,10);
const days=(a,b)=>Math.round((new Date(b)-new Date(a))/864e5);
const addMonths=(d,m)=>{const x=new Date(d+'T12:00');x.setMonth(x.getMonth()+m);return x.toISOString().slice(0,10)};
const fmtDate=d=>d?new Date(d+'T12:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'';
const streetOf=a=>String(a||'').replace(/^\d+\s+/,'').replace(/\b(Ct|Dr|Ln|Rd|St|Cir|Pl)\b\.?$/i,m=>m).trim();

const HORIZON=8;const horizonLabel=()=>new Date(addMonths(today(),HORIZON)+'T12:00').toLocaleString('en-US',{month:'short',year:'numeric'});
const DEFAULT_SETTINGS={rebookMonths:12,targets:{avgTicket:250,jobsPerDay:3,repeatRate:0.4,phoneCapture:1,reviewRate:0.25,postsPerWeek:3,businessCut:0.1}};

const TABLES=['customers','jobs','streets','posts','accounts','activities'];
const API=window.KLEER_BOOKING_URL,TK='kleer-crm-token',CK='kleer-crm-cache',PK='kleer-crm-pending';
let token=localStorage.getItem(TK)||'';
let fresh=false;let S=null,synced={},pending=[],pendingSettings=null,timer=null,flushing=false,loadError='';
try{pending=JSON.parse(localStorage.getItem(PK))||[]}catch(e){}
const blank=()=>({customers:[],jobs:[],streets:[],posts:[],accounts:[],settings:JSON.parse(JSON.stringify(DEFAULT_SETTINGS))});
function setStatus(t){const el=document.getElementById('sync');if(el)el.textContent=t}
function api(body){return fetch(API,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body)}).then(r=>r.json())}
function snapshot(){synced={settings:JSON.stringify(S.settings)};TABLES.forEach(t=>{synced[t]={};S[t].forEach(r=>synced[t][r.id]=JSON.stringify(r))})}
function adopt(r){
  S={customers:r.customers||[],jobs:r.jobs||[],streets:r.streets||[],posts:r.posts||[],accounts:r.accounts||[],activities:r.activities||[],
     settings:Object.assign(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),r.settings||{}),user:r.user,sheetUrl:r.sheetUrl};
  S.settings.targets=Object.assign({},DEFAULT_SETTINGS.targets,S.settings.targets||{});
  S.importedFrom=S.settings.importedFrom||'';
  // Edits made offline go on top of what the server sent.
  pending.forEach(op=>{const rows=S[op.t];if(!rows)return;const i=rows.findIndex(x=>x.id===(op.del||op.rec.id));if(op.del){if(i>=0)rows.splice(i,1)}else if(i>=0)rows[i]=op.rec;else rows.push(op.rec)});
  snapshot();
  if(pending.length){synced={settings:synced.settings};TABLES.forEach(t=>synced[t]={});pending=[];save()}
  localStorage.setItem(CK,JSON.stringify(S));
}
function save(){
  if(!S)return;
  TABLES.forEach(t=>{const cur={};S[t].forEach(r=>{cur[r.id]=1;const j=JSON.stringify(r);if(synced[t][r.id]!==j){pending.push({t,rec:JSON.parse(j)});synced[t][r.id]=j}});
    Object.keys(synced[t]).forEach(id=>{if(!cur[id]){pending.push({t,del:id});delete synced[t][id]}})});
  const sj=JSON.stringify(S.settings);if(sj!==synced.settings){const prev=JSON.parse(synced.settings||'{}'),cur=JSON.parse(sj),d={};Object.keys(cur).forEach(k=>{if(JSON.stringify(cur[k])!==JSON.stringify(prev[k]))d[k]=cur[k]});pendingSettings=Object.assign(pendingSettings||{},d);synced.settings=sj}
  localStorage.setItem(CK,JSON.stringify(S));localStorage.setItem(PK,JSON.stringify(pending));
  if(pending.length||pendingSettings){setStatus('Saving...');clearTimeout(timer);timer=setTimeout(flush,700)}
}
async function flush(){
  if(flushing||(!pending.length&&!pendingSettings))return;
  flushing=true;
  const ops=pending.splice(0),settings=pendingSettings;pendingSettings=null;
  const last={};ops.forEach(o=>last[o.t+':'+(o.del||o.rec.id)]=o);
  let failed=false;
  try{
    const r=await api({type:'crm_save',token,ops:Object.values(last),settings});
    if(r.expired){pending=ops.concat(pending);return signOut()}
    if(!r.ok)throw new Error(r.error);
    setStatus('Saved');
  }catch(e){failed=true;pending=ops.concat(pending);if(settings)pendingSettings=Object.assign({},settings,pendingSettings||{});setStatus('Offline, will retry')}
  finally{flushing=false;localStorage.setItem(PK,JSON.stringify(pending))}
  if(pending.length||pendingSettings){clearTimeout(timer);timer=setTimeout(flush,failed?8000:300)}
}
async function load(){
  try{
    const r=await api({type:'crm_load',token});
    if(r.expired)return signOut();
    if(!r.ok)throw new Error(r.error||'Could not load');
    adopt(r);fresh=true;loadError='';setStatus(r.imported?`Pulled ${r.imported} new jobs from the Finances sheet`:'Up to date');
  }catch(e){loadError=e.message;setStatus('Offline: showing the last copy on this device')}
}
function signOut(){localStorage.removeItem(TK);localStorage.removeItem(CK);localStorage.removeItem(PK);token='';S=null;pending=[];render()}

/* ---------- derived numbers ---------- */
function stats(){
  const done=S.jobs.filter(j=>j.status==='done');
  const byC={};done.forEach(j=>(byC[j.cid]=byC[j.cid]||[]).push(j));
  const custs=S.customers.map(c=>{
    const js=(byC[c.id]||[]).sort((a,b)=>a.date<b.date?-1:1);
    const last=js.length?js[js.length-1].date:'';
    const upcoming=S.jobs.find(j=>j.cid===c.id&&j.status==='scheduled'&&j.date>=today());
    return {...c,jobs:js,count:js.length,spent:js.reduce((s,j)=>s+(+j.amount||0),0),last,due:last?addMonths(last,S.settings.rebookMonths):'',upcoming};
  });
  const active=custs.filter(c=>c.count>0);
  const rev=done.reduce((s,j)=>s+(+j.amount||0),0);
  const workDays=new Set(done.map(j=>j.date)).size;
  const repeat=active.filter(c=>new Set(c.jobs.map(j=>j.date)).size>1).length;
  const byMonth={};done.forEach(j=>{const m=j.date.slice(0,7);byMonth[m]=(byMonth[m]||0)+(+j.amount||0)});
  return {done,custs,active,rev,workDays,repeat,byMonth,avg:done.length?rev/done.length:0};
}
function townStats(st){
  const t={};
  st.done.forEach(j=>{const c=S.customers.find(x=>x.id===j.cid);if(!c)return;const k=c.town||'Unknown';
    (t[k]=t[k]||{town:k,jobs:0,rev:0,cids:new Set(),streets:{}});t[k].jobs++;t[k].rev+=+j.amount||0;t[k].cids.add(c.id);
    const s=streetOf(c.address);t[k].streets[s]=(t[k].streets[s]||0)+1});
  S.streets.forEach(s=>{(t[s.town]=t[s.town]||{town:s.town,jobs:0,rev:0,cids:new Set(),streets:{}})});
  return Object.values(t).map(x=>{
    const list=S.streets.filter(s=>s.town===x.town);
    const open=list.filter(s=>!s.hit).length;
    const avg=x.jobs?x.rev/x.jobs:st.avg;
    return {...x,customers:x.cids.size,avg,listed:list.length,knocked:list.length-open,open,priority:Math.round(avg*open)};
  });
}

/* ---------- "what am I doing wrong" engine ---------- */
function insights(st){
  const out=[],T=S.settings.targets,n=st.active.length;
  if(!n){out.push({sev:'warn',t:'No jobs logged yet',d:'Add a customer and log a job to start seeing insights.'});return out}
  const repeatRate=st.repeat/n;
  if(repeatRate<T.repeatRate)out.push({sev:'bad',t:`Only ${st.repeat} of ${n} customers have booked you twice`,d:`Repeat rate ${pct(repeatRate)}. Every one-time customer means paying to win a new one next season.`,fix:`Open Customers and filter "Due to rebook". Call that list before your May 1 start and offer a spring and fall plan.`});
  const noPhone=st.active.filter(c=>!c.phone);
  if(noPhone.length)out.push({sev:'bad',t:`${noPhone.length} customers have no phone number on file`,d:`That is ${pct(noPhone.length/n)} of your customers you cannot call to rebook or ask for a review.`,fix:'Rule for the crew: no job is marked done without a phone and a first name. Knock and leave a door hanger at these addresses in spring.'});
  const noName=st.active.filter(c=>!c.name);
  if(noName.length)out.push({sev:'warn',t:`${noName.length} customers have no name`,d:'Texts that start with a first name get answered. These do not have one.'});
  const jpd=st.done.length/Math.max(st.workDays,1);
  if(jpd<T.jobsPerDay)out.push({sev:'warn',t:`${jpd.toFixed(1)} jobs per work day`,d:`${st.done.length} jobs over ${st.workDays} days. Your target is ${T.jobsPerDay}.`,fix:'Stack jobs by street. Your best days were on one street (see Areas). Book neighbors back to back.'});
  const months=Object.keys(st.byMonth).sort();
  if(months.length){
    const [y]=months[0].split('-');const dead=[];
    for(let m=5;m<=10;m++){const k=`${y}-${String(m).padStart(2,'0')}`;if(!st.byMonth[k]&&k<today().slice(0,7))dead.push(new Date(k+'-15').toLocaleString('en-US',{month:'long'}))}
    if(dead.length)out.push({sev:'bad',t:`$0 booked in ${dead.join(', ')}`,d:'The season stopped well before the weather did.',fix:'Pre-book fall cleanings in July while you are on site, and offer a fall add-on (gutters, screens) to every spring customer.'});
  }
  const cut=st.done.reduce((s,j)=>s+(+j.business||0),0);
  if(st.rev&&cut/st.rev<T.businessCut)out.push({sev:'warn',t:`The business kept ${money(cut)} of ${money(st.rev)} (${pct(cut/st.rev)})`,d:'Almost everything went to payouts, so nothing builds up for the truck, ads or gear.',fix:`Set a fixed business cut per job. At ${pct(T.businessCut)} it would have been ${money(st.rev*T.businessCut)}.`});
  const unsplit=st.done.filter(j=>(+j.business||0)+(+j.declan||0)+(+j.ryan||0)+(+j.other||0)<(+j.amount||0)-1);
  if(unsplit.length)out.push({sev:'warn',t:`${unsplit.length} jobs have money that was never split`,d:unsplit.slice(0,6).map(j=>`${j.ref||fmtDate(j.date)}: ${money(j.amount-((+j.business||0)+(+j.declan||0)+(+j.ryan||0)+(+j.other||0)))} unassigned`).join(' / ')});
  const small=st.done.filter(j=>+j.amount<100);
  if(small.length)out.push({sev:'warn',t:`${small.length} jobs under $100`,d:`Average job is ${money(st.avg)}. Small jobs eat a trip for little money.`,fix:'Set a trip minimum (your strategy note says $75 to $150) and upsell screens and sills on small homes.'});
  const g=S.accounts.find(a=>/google/i.test(a.platform));
  const reviews=g?+g.reviews||0:0;
  if(reviews/n<T.reviewRate)out.push({sev:'bad',t:`${reviews} Google reviews from ${n} customers`,d:`Review rate ${pct(reviews/n)}. Reviews are what make a stranger pick you over Fish Window Cleaning.`,fix:'Social tab has a review ask list. Text 5 a day from it.'});
  const asked=S.customers.filter(c=>c.reviewAsked).length;
  if(!asked)out.push({sev:'warn',t:'No review requests logged',d:'Mark each customer as asked from the Social tab so you can see who is left.'});
  const staleQuotes=S.jobs.filter(j=>j.status==='quote'&&days(j.date,today())>5);
  if(staleQuotes.length)out.push({sev:'bad',t:`${staleQuotes.length} quotes with no answer for 5+ days`,d:'Most lost quotes are never followed up, not turned down.',fix:'Call each one today. Open Customers and filter "Quotes".'});
  const posts=S.posts.filter(p=>days(p.date,today())<=30).length;
  if(posts<T.postsPerWeek*4)out.push({sev:'warn',t:`${posts} social posts in the last 30 days`,d:`Target is ${T.postsPerWeek} a week. See the Social tab for what to post.`});
  const dense=townStats(st).flatMap(t=>Object.entries(t.streets).map(([s,c])=>({s,c,town:t.town}))).filter(x=>x.c>=4).sort((a,b)=>b.c-a.c);
  if(dense.length)out.push({sev:'good',t:'Street density',d:dense.slice(0,4).map(x=>`${x.s}, ${x.town}: ${x.c} homes`).join(' / '),fix:'One yes on a street turns into four or five. Lead every canvass from a street where you already have a job.'});
  return out;
}

/* ---------- views ---------- */
const views={};
function kpi(v,l){return `<div class="kpi"><b>${v}</b><span>${l}</span></div>`}
function flags(list){return list.map(f=>`<div class="flag ${f.sev}"><div><b>${esc(f.t)}</b><p>${esc(f.d)}</p>${f.fix?`<p class="fix">Fix: ${esc(f.fix)}</p>`:''}</div></div>`).join('')}

views.home=()=>{
  const st=stats(),ins=insights(st);
  const due=st.active.filter(c=>c.due&&c.due<=addMonths(today(),HORIZON)&&!c.upcoming);
  const last=st.done.map(j=>j.date).sort().pop();
  const upcoming=S.jobs.filter(j=>j.status==='scheduled'&&j.date>=today()).sort((a,b)=>a.date<b.date?-1:1);
  return `<h1>Today</h1><p class="sub">${esc(S.importedFrom?('Season data: '+S.importedFrom+'. '):'')}Everything below is computed from your own jobs.</p>
  <div class="kpis">
    ${kpi(st.active.length,'customers')}
    ${kpi(st.done.length,'jobs done')}
    ${kpi(money(st.rev),'revenue')}
    ${kpi(money(st.avg),'average job')}
    ${kpi(pct(st.repeat/Math.max(st.active.length,1)),'repeat customers')}
    ${kpi(due.length,'due to rebook by '+horizonLabel())}
  </div>
  <div class="src">Last job logged ${fmtDate(last)||'never'}.</div>
  ${todayWork()}
  <h2>What you are doing wrong</h2>${flags(ins.filter(f=>f.sev!=='good'))||'<div class="empty">Nothing flagged.</div>'}
  <h2>What is working</h2>${flags(ins.filter(f=>f.sev==='good'))||'<div class="empty">Not enough data yet.</div>'}
  <div class="grid2">
    <div><h2>Upcoming jobs</h2>${upcoming.length?tableJobs(upcoming):'<div class="empty">Nothing scheduled. Log one from a customer.</div>'}</div>
    <div><h2>Revenue by month</h2>${monthBars(st)}</div>
  </div>`;
};
function monthBars(st){
  const ms=Object.keys(st.byMonth).sort();if(!ms.length)return '<div class="empty">No revenue yet.</div>';
  const max=Math.max(...Object.values(st.byMonth));
  return `<div class="card">${ms.map(m=>`<div class="row" style="margin:6px 0"><span style="width:44px" class="score">${new Date(m+'-15').toLocaleString('en-US',{month:'short'})}</span><div class="bar" style="flex:1"><i style="width:${st.byMonth[m]/max*100}%"></i></div><span style="width:70px;text-align:right">${money(st.byMonth[m])}</span></div>`).join('')}</div>`;
}
function tableJobs(js){
  return `<div class="tbl"><table><tr><th>Date</th><th>Customer</th><th>Status</th><th class="n">Amount</th></tr>${js.map(j=>{const c=S.customers.find(x=>x.id===j.cid)||{};return `<tr class="click" data-cust="${c.id}"><td>${fmtDate(j.date)}</td><td>${esc(c.name||c.address)}</td><td><span class="pill">${j.status}</span></td><td class="n">${money(j.amount)}</td></tr>`}).join('')}</table></div>`;
}

let custFilter='all',custQ='',custSort='last';
views.customers=()=>{
  const st=stats();let list=st.custs;
  const q=custQ.toLowerCase();
  if(q)list=list.filter(c=>[c.name,c.phone,c.address,c.town,c.email,c.notes].join(' ').toLowerCase().includes(q));
  const soon=addMonths(today(),HORIZON);
  const F={all:()=>true,due:c=>c.due&&c.due<=soon&&!c.upcoming,nophone:c=>!c.phone,top:c=>c.spent>=300,quotes:c=>S.jobs.some(j=>j.cid===c.id&&j.status==='quote'),commercial:c=>c.type==='commercial'};
  list=list.filter(F[custFilter]);
  const sorters={last:(a,b)=>(b.last||'').localeCompare(a.last||''),spent:(a,b)=>b.spent-a.spent,town:(a,b)=>(a.town+a.address).localeCompare(b.town+b.address),name:(a,b)=>(a.name||'~').localeCompare(b.name||'~')};
  list.sort(sorters[custSort]);
  const chip=(k,l)=>`<button class="sm ${custFilter===k?'':'ghost'}" data-filter="${k}">${l}</button>`;
  return `<h1>Customers</h1><p class="sub">${st.active.length} paying customers, ${S.customers.length-st.active.length} leads or quotes. Click a row to open it.</p>
  <div class="row"><input type="search" id="q" placeholder="Search name, phone, street, town" value="${esc(custQ)}"><button id="addCust">Add customer</button></div>
  <div class="row">${chip('all','All')}${chip('due','Due to rebook')}${chip('quotes','Open quotes')}${chip('nophone','No phone')}${chip('top','$300+')}${chip('commercial','Commercial')}
  <select id="sort"><option value="last">Sort: last clean</option><option value="spent">Sort: spent</option><option value="town">Sort: town and street</option><option value="name">Sort: name</option></select></div>
  ${list.length?`<div class="tbl"><table><tr><th>Name</th><th>Address</th><th>Town</th><th>Phone</th><th class="n">Jobs</th><th class="n">Spent</th><th>Last clean</th><th>Rebook</th></tr>
  ${list.map(c=>`<tr class="click" data-cust="${c.id}"><td>${c.name?esc(c.name):'<span class="pill warn">no name</span>'}</td><td>${mapLink(c,c.address||'')}</td><td>${esc(c.town)}</td><td>${c.phone?`<a href="tel:${esc(c.phone.replace(/[^\d]/g,''))}" style="color:var(--accent)">${esc(c.phone)}</a>`:'<span class="pill bad">missing</span>'}</td><td class="n">${c.count}</td><td class="n">${money(c.spent)}</td><td>${fmtDate(c.last)}</td><td>${c.upcoming?`<span class="pill good">booked ${fmtDate(c.upcoming.date)}</span>`:c.due?`<span class="pill ${c.due<=soon?'warn':''}">${fmtDate(c.due)}</span>`:''}</td></tr>`).join('')}</table></div>`:'<div class="empty">No customers match.</div>'}`;
};

views.areas=()=>{
  const st=stats(),ts=townStats(st);
  const ranked=[...ts].filter(t=>t.open).sort((a,b)=>b.priority-a.priority);
  const perf=[...ts].filter(t=>t.jobs).sort((a,b)=>b.rev-a.rev);
  const maxRev=Math.max(1,...perf.map(t=>t.rev));
  const streetsAll=ts.flatMap(t=>Object.entries(t.streets).map(([s,c])=>({s,c,town:t.town}))).sort((a,b)=>b.c-a.c).slice(0,12);
  const weak=perf.filter(t=>t.jobs<=3);
  return `<h1>Areas</h1><p class="sub">Where your money comes from, where to knock next, and where you are thin.</p>
  <h2>Hit these next</h2>
  <p class="score">Priority = average job in that town x streets on your list you have not knocked. Towns with no jobs yet use your overall average (${money(st.avg)}).</p>
  ${ranked.length?`<div class="tbl"><table><tr><th>#</th><th>Town</th><th class="n">Avg job</th><th class="n">Streets left</th><th class="n">Potential</th><th>Next streets</th></tr>
  ${ranked.map((t,i)=>`<tr><td>${i+1}</td><td>${esc(t.town)}</td><td class="n">${money(t.avg)}${t.jobs?'':' <span class="pill">est.</span>'}</td><td class="n">${t.open} of ${t.listed}</td><td class="n">${money(t.priority)}</td><td class="score">${S.streets.filter(s=>s.town===t.town&&!s.hit).slice(0,4).map(s=>esc(s.street)).join(', ')}</td></tr>`).join('')}</table></div>`:'<div class="empty">Every listed street is knocked. Add streets below.</div>'}
  <div class="grid2">
  <div><h2>Where the money came from</h2><div class="card">${perf.map(t=>`<div style="margin:8px 0"><div class="row" style="margin:0;justify-content:space-between"><b>${esc(t.town)}</b><span class="score"><b>${money(t.rev)}</b> / ${t.jobs} jobs / avg ${money(t.avg)}</span></div><div class="bar"><i style="width:${t.rev/maxRev*100}%"></i></div></div>`).join('')}</div></div>
  <div><h2>Best streets</h2><div class="tbl"><table><tr><th>Street</th><th>Town</th><th class="n">Homes</th></tr>${streetsAll.map(x=>`<tr><td>${esc(x.s)}</td><td>${esc(x.town)}</td><td class="n">${x.c}</td></tr>`).join('')}</table></div>
  ${weak.length?`<h2>Thin areas</h2><div class="card score">${weak.map(t=>`<b>${esc(t.town)}</b>: ${t.jobs} job${t.jobs>1?'s':''}, avg ${money(t.avg)}`).join('<br>')}<p>High average tickets with few jobs (Novi especially) mean the demand is there and you have not worked it. One canvass day there is worth several in town.</p></div>`:''}
  </div></div>
  <h2>Canvassing checklist</h2><p class="score">Click a street to mark it knocked. Green = done.</p>
  ${[...new Set(S.streets.map(s=>s.town))].map(town=>`<div class="card"><div class="row" style="justify-content:space-between"><b>${esc(town)}</b><span class="score">${S.streets.filter(s=>s.town===town&&s.hit).length} of ${S.streets.filter(s=>s.town===town).length} knocked</span></div><div class="streets">${S.streets.filter(s=>s.town===town).map(s=>`<span class="street ${s.hit?'hit':''}" data-street="${s.id}">${esc(s.street)}</span>`).join('')}</div></div>`).join('')}
  <div class="row"><input id="newTown" placeholder="Town"><input id="newStreet" placeholder="Street or neighborhood"><button id="addStreet">Add to checklist</button></div>`;
};

views.improve=()=>{
  const st=stats(),T=S.settings.targets,n=Math.max(st.active.length,1);
  const g=S.accounts.find(a=>/google/i.test(a.platform));
  const posts30=S.posts.filter(p=>days(p.date,today())<=30).length;
  const cut=st.rev?st.done.reduce((s,j)=>s+(+j.business||0),0)/st.rev:0;
  const M=[
    ['Average job',money(st.avg),money(T.avgTicket),st.avg/T.avgTicket,'Sell the Full package first. Add screens, sills and tracks as line items.'],
    ['Jobs per work day',(st.done.length/Math.max(st.workDays,1)).toFixed(1),T.jobsPerDay,(st.done.length/Math.max(st.workDays,1))/T.jobsPerDay,'Book by street. Two crews on big days.'],
    ['Repeat customers',pct(st.repeat/n),pct(T.repeatRate),(st.repeat/n)/T.repeatRate,'Offer a spring and fall plan at every job. Rebook before you leave the driveway.'],
    ['Phone on file',pct(st.active.filter(c=>c.phone).length/n),pct(T.phoneCapture),(st.active.filter(c=>c.phone).length/n)/T.phoneCapture,'No phone, no done. Make it the crew rule.'],
    ['Google reviews per customer',pct((g?+g.reviews||0:0)/n),pct(T.reviewRate),((g?+g.reviews||0:0)/n)/T.reviewRate,'Text the review link the same evening as the job.'],
    ['Posts per week (last 30 days)',(posts30/4.3).toFixed(1),T.postsPerWeek,(posts30/4.3)/T.postsPerWeek,'One before and after per job day covers it.'],
    ['Business cut of revenue',pct(cut),pct(T.businessCut),cut/T.businessCut,'Fixed percent off the top of every job before payouts.']
  ];
  M.sort((a,b)=>a[3]-b[3]);
  return `<h1>Get better at</h1><p class="sub">Your numbers against your targets, weakest first. Change targets in the Data tab.</p>
  <div class="tbl"><table><tr><th>Skill</th><th class="n">You</th><th class="n">Target</th><th style="width:28%">Progress</th><th>How to move it</th></tr>
  ${M.map(m=>{const r=Math.max(0,Math.min(1,m[3]||0));const cls=r>=1?'good':r>=.6?'warn':'bad';return `<tr><td><b>${m[0]}</b></td><td class="n">${m[1]}</td><td class="n">${m[2]}</td><td><div class="bar"><i style="width:${r*100}%;background:var(--${cls})"></i></div></td><td class="score">${m[4]}</td></tr>`}).join('')}</table></div>
  <h2>Crew payouts this season</h2>${payouts(st)}`;
};
/* ---------- Goals: first-month targets for a $100K summer ---------- */
const SEASON_GOAL=100000,GOAL_TICKET=275;
const MONTH_PLAN=[10000,22000,22000,20000,16000,10000];
const seasonStart=()=>S.settings.seasonStart||'2027-05-01';
function goalData(){
  const start=seasonStart(),end=addMonths(start,1),sEnd=addMonths(start,MONTH_PLAN.length);
  const inM=d=>d>=start&&d<end,inS=d=>d>=start&&d<sEnd,live=j=>j.status==='scheduled'||j.status==='done';
  const log=S.settings.goalLog||{};
  const dm=S.jobs.filter(j=>j.status==='done'&&inM(j.date));
  const rev=dm.reduce((s,j)=>s+(+j.amount||0),0);
  const booked=S.jobs.filter(j=>live(j)&&inS(j.date)).reduce((s,j)=>s+(+j.amount||0),0);
  const wd=new Set(dm.map(j=>j.date)).size;
  const prior=new Set(S.jobs.filter(j=>j.status==='done'&&j.date<start).map(j=>j.cid));
  const rebooked=new Set(S.jobs.filter(j=>live(j)&&inS(j.date)&&prior.has(j.cid)).map(j=>j.cid)).size;
  const plan=new Set(S.jobs.filter(j=>live(j)&&inS(j.date)&&+j.repeat>0).map(j=>j.cid)).size;
  const newC=S.customers.filter(c=>c.created&&inM(c.created)&&!prior.has(c.id)&&S.jobs.some(j=>j.cid===c.id&&live(j))).length;
  const quoted=S.jobs.filter(j=>inM(j.date)&&['quote','scheduled','done','lost'].includes(j.status));
  const won=quoted.filter(live).length;
  const comm=new Set(S.jobs.filter(j=>live(j)&&inS(j.date)&&(custOf(j).type==='commercial')).map(j=>j.cid)).size;
  const g=S.accounts.find(a=>/google/i.test(a.platform));
  const posts=S.posts.filter(p=>inM(p.date)).length;
  const dmC=dm.map(custOf);
  const full=dmC.filter(c=>c.phone&&c.name).length;
  const paid=dm.filter(j=>j.invoice==='paid').length;
  const hit=S.streets.filter(s=>s.hit).length;
  const past=S.customers.filter(c=>prior.has(c.id)&&c.phone).length;
  const r=(v,t)=>t?v/t:0;
  const G=[
    ['Money','Finish '+money(MONTH_PLAN[0])+' of jobs this month',money(rev),money(MONTH_PLAN[0]),r(rev,MONTH_PLAN[0]),'Month one of the $100K plan below.'],
    ['Money','Book '+money(30000)+' of work on the calendar for the season',money(booked),money(30000),r(booked,30000),'Scheduled or done jobs dated inside the season. A full calendar early is what makes June and July hit.'],
    ['Money','Finish '+Math.round(MONTH_PLAN[0]/GOAL_TICKET)+' jobs',dm.length,Math.round(MONTH_PLAN[0]/GOAL_TICKET),r(dm.length,Math.round(MONTH_PLAN[0]/GOAL_TICKET)),Math.round(MONTH_PLAN[0]/GOAL_TICKET)+' jobs at $275 is month one. '+Math.ceil(SEASON_GOAL/GOAL_TICKET)+' jobs gets the season.'],
    ['Money','Average job of '+money(GOAL_TICKET)+' or more',money(dm.length?rev/dm.length:0),money(GOAL_TICKET),r(dm.length?rev/dm.length:0,GOAL_TICKET),'Last season averaged $219. Sell the Full package first and add screens, tracks and sills as line items.'],
    ['Money','3 jobs per work day',(wd?dm.length/wd:0).toFixed(1),3,r(wd?dm.length/wd:0,3),'Last season was 1.5. Book neighbors back to back and use the Route button.'],
    ['Past customers','Text every past customer the spring message',+log.texted||0,past,r(+log.texted||0,past),'Every past customer with a phone. The April text blast does this in one sitting, before the season opens.','texted'],
    ['Past customers','Rebook 40 past customers for this season',rebooked,40,r(rebooked,40),'Last season nobody booked twice. A past customer costs nothing to win.'],
    ['Past customers','Put 25 customers on a repeat plan',plan,25,r(plan,25),'Jobs set to repeat. Each one books the next visit by itself.'],
    ['New customers','Win 40 new customers',newC,40,r(newC,40),'Customers added this month with a booked or finished job.'],
    ['New customers','Give 60 quotes',quoted.length,60,r(quoted.length,60),'Jobs dated this month that got past the request stage.'],
    ['New customers','Close half of your quotes',pct(r(won,quoted.length)),'50%',r(r(won,quoted.length),0.5),'Answer every quote on day 2 and day 5. Today lists them.'],
    ['New customers','Knock every street on the canvass list',hit,S.streets.length,r(hit,S.streets.length),'Areas tab. Start with streets where you already have a customer.'],
    ['New customers','Hang 1,000 door hangers',+log.hangers||0,1000,r(+log.hangers||0,1000),'Five around every job you finish. Type the running count here.','hangers'],
    ['New customers','Sign 3 commercial accounts',comm,3,r(comm,3),'Commercial customers with work booked this season. Storefronts repeat monthly.'],
    ['Reviews and social','Reach 30 Google reviews',g?+g.reviews||0:0,30,r(g?+g.reviews||0:0,30),'You have 7. Text the review link the evening of every job. Update the count in Social.'],
    ['Reviews and social','Post 12 times',posts,12,r(posts,12),'Three a week. Log each one in Social.'],
    ['Reviews and social','Before and after photos on 20 jobs',dm.filter(j=>j.photos).length,20,r(dm.filter(j=>j.photos).length,20),'Tick Photos on the job. These are your posts and your ads.'],
    ['Running it right','Phone and first name on every finished job',pct(r(full,dm.length)),'100%',dm.length?r(full,dm.length):0,'20 customers last season had no phone. No phone, no done.'],
    ['Running it right','Every finished job paid',pct(r(paid,dm.length)),'100%',dm.length?r(paid,dm.length):0,'Mark invoices paid on the job. Unpaid ones show on Today.'],
    ['Running it right','Second crew hired and trained',log.crew2?'Yes':'No','Yes',log.crew2?1:0,'364 jobs is too many for one crew. Two crews at two jobs a day covers it.','crew2']
  ];
  return {G,start,end,sEnd};
}
views.goals=()=>{
  const {G,start,sEnd}=goalData();
  const hitN=G.filter(x=>x[4]>=1).length;
  const label=new Date(start+'T12:00').toLocaleString('en-US',{month:'long',year:'numeric'});
  const months=MONTH_PLAN.map((t,i)=>{const m=addMonths(start,i).slice(0,7);const a=S.jobs.filter(j=>j.status==='done'&&j.date.slice(0,7)===m).reduce((s,j)=>s+(+j.amount||0),0);return {m,t,a}});
  const done=months.reduce((s,x)=>s+x.a,0);
  const groups=[...new Set(G.map(x=>x[0]))];
  let n=0;
  return `<h1>Goals</h1><p class="sub">20 goals for ${label}, the first month of the season, built to put the summer on track for ${money(SEASON_GOAL)}. Progress fills in from your jobs, customers, streets and posts.</p>
  <div class="kpis">${kpi(hitN+' of 20','goals hit')}${kpi(money(done),'of '+money(SEASON_GOAL)+' this season')}${kpi(pct(done/SEASON_GOAL),'of the way there')}</div>
  <div class="row" style="margin:12px 0"><label class="score">Season starts <input type="date" id="seasonStart" value="${start}"></label></div>
  ${groups.map(gr=>`<h2>${gr}</h2><div class="tbl"><table><tr><th style="width:34px">#</th><th>Goal</th><th class="n">Now</th><th class="n">Goal</th><th style="width:22%">Progress</th></tr>
  ${G.filter(x=>x[0]===gr).map(x=>{n++;const p=Math.max(0,Math.min(1,x[4]||0));const cls=p>=1?'good':p>=.5?'warn':'bad';
    const now=x[6]==='crew2'?`<label class="score"><input type="checkbox" data-glog="crew2" ${x[2]==='Yes'?'checked':''}> ${x[2]}</label>`:x[6]?`<input type="number" min="0" data-glog="${x[6]}" value="${x[2]}" style="width:90px;text-align:right">`:esc(x[2]);
    return `<tr><td class="score">${n}</td><td><b>${esc(x[1])}</b><div class="score">${esc(x[5])}</div></td><td class="n">${now}</td><td class="n">${esc(x[3])}</td><td><div class="bar"><i style="width:${p*100}%;background:var(--${cls})"></i></div></td></tr>`}).join('')}</table></div>`).join('')}
  <h2>The ${money(SEASON_GOAL)} plan</h2>
  <p class="sub">${Math.ceil(SEASON_GOAL/GOAL_TICKET)} jobs at a ${money(GOAL_TICKET)} average. Last season was 101 jobs at $219.</p>
  <div class="tbl"><table><tr><th>Month</th><th class="n">Target</th><th class="n">Done</th><th style="width:30%">Progress</th></tr>
  ${months.map(x=>{const p=Math.min(1,x.a/x.t);return `<tr><td>${new Date(x.m+'-15').toLocaleString('en-US',{month:'long',year:'numeric'})}</td><td class="n">${money(x.t)}</td><td class="n">${money(x.a)}</td><td><div class="bar"><i style="width:${p*100}%;background:var(--${p>=1?'good':p>=.5?'warn':'bad'})"></i></div></td></tr>`}).join('')}
  <tr><td><b>Season</b></td><td class="n"><b>${money(SEASON_GOAL)}</b></td><td class="n"><b>${money(done)}</b></td><td></td></tr></table></div>`;
};
function payouts(st){
  const sum=k=>st.done.reduce((s,j)=>s+(+j[k]||0),0);
  return `<div class="kpis">${kpi(money(sum('declan')),'Declan')}${kpi(money(sum('ryan')),'Ryan (Mos)')}${kpi(money(sum('other')),'Helpers')}${kpi(money(sum('business')),'Business')}</div>`;
}

views.social=()=>{
  const st=stats();
  const lastPost=S.posts.map(p=>p.date).sort().pop();
  const big=[...st.done].sort((a,b)=>b.amount-a.amount).slice(0,3).map(j=>S.customers.find(c=>c.id===j.cid)).filter(Boolean);
  const dense=townStats(st).flatMap(t=>Object.entries(t.streets).map(([s,c])=>({s,c,town:t.town}))).filter(x=>x.c>=4).sort((a,b)=>b.c-a.c);
  const unposted=S.jobs.filter(j=>j.status==='done'&&j.photos&&!j.posted).length;
  const asks=st.active.filter(c=>c.phone&&!c.reviewAsked&&!c.reviewLeft).sort((a,b)=>(b.last||'').localeCompare(a.last||''));
  const needs=[];
  S.accounts.forEach(a=>{
    if(/google/i.test(a.platform)&&a.note)needs.push(`Google: ${a.note}`);
    if(a.platform==='Instagram'&&(!a.lastPost))needs.push('Instagram has never posted. Start with 9 before and after posts so the grid looks real on day one.');
    if(a.platform==='Facebook'&&a.lastPost&&days(a.lastPost,today())>30)needs.push(`Facebook has been quiet for ${days(a.lastPost,today())} days. Post your spring opening date and the booking link.`);
    if(a.platform==='TikTok'&&/no account/i.test(a.note))needs.push('No TikTok. Squeegee pulls and before and after reveals are the format that travels for window cleaners.');
  });
  if(!st.done.some(j=>j.photos))needs.push('No job is marked with photos. Every job: one before and one after from the same spot. Tick "photos" when you log it.');
  if(unposted)needs.push(`${unposted} jobs have photos that were never posted.`);
  const tpl='Hi {name}, thanks for having Kleer Window out. If you were happy with the windows, a quick Google review would mean a lot to a small local crew: {link}';
  return `<h1>Social</h1><p class="sub">What your accounts need, what to post, and who to ask for a review.</p>
  <h2>What your social needs</h2>${needs.length?needs.map(n=>`<div class="flag"><div><b>${esc(n)}</b></div></div>`).join(''):'<div class="empty">Nothing flagged.</div>'}
  <h2>Accounts</h2><div class="tbl"><table><tr><th>Platform</th><th>Handle</th><th class="n">Followers</th><th class="n">Reviews</th><th>Last post</th><th>Source</th><th></th></tr>
  ${S.accounts.map(a=>`<tr><td>${esc(a.platform)}</td><td>${esc(a.handle)}</td><td class="n">${esc(a.followers)}</td><td class="n">${esc(a.reviews)}${a.rating?' ('+esc(a.rating)+')':''}</td><td>${fmtDate(a.lastPost)||'none'}</td><td class="score">${esc(a.source)}</td><td><button class="sm ghost" data-acct="${a.id}">Update</button></td></tr>`).join('')}</table></div>
  <h2>Post ideas from your real jobs</h2><div class="card">
  ${dense.slice(0,3).map(x=>`<p><b>"${x.c} homes on ${esc(x.s)}."</b> <span class="score">A street shot with every house you cleaned on ${esc(x.s)}, ${esc(x.town)}. Neighbors trust neighbors.</span></p>`).join('')}
  ${big.map(c=>`<p><b>Big job: ${esc(c.address)}, ${esc(c.town)}.</b> <span class="score">If you have photos, this is your best before and after. Caption it with the town, never the house number.</span></p>`).join('')}
  <p><b>Spring opening.</b> <span class="score">"Cleanings start May 1. Book online at kleerwindow.com." Post it March 1, April 1 and April 25.</span></p>
  <p><b>Meet the crew.</b> <span class="score">Declan, Mos and the helpers on the truck. Local faces beat logos.</span></p></div>
  <h2>Post log <button class="sm" id="addPost" style="margin-left:8px">Log a post</button></h2>
  ${S.posts.length?`<div class="tbl"><table><tr><th>Date</th><th>Platform</th><th>What</th><th class="n">Views</th><th class="n">Leads</th></tr>${[...S.posts].sort((a,b)=>b.date.localeCompare(a.date)).map(p=>`<tr><td>${fmtDate(p.date)}</td><td>${esc(p.platform)}</td><td>${p.link?`<a style="color:var(--accent)" href="${esc(p.link)}" target="_blank" rel="noopener">${esc(p.kind||'post')}</a>`:esc(p.kind)}</td><td class="n">${esc(p.views)}</td><td class="n">${esc(p.leads)}</td></tr>`).join('')}</table></div><p class="src">Last post ${fmtDate(lastPost)}.</p>`:'<div class="empty">No posts logged yet. Log each one here to see what actually brings leads.</div>'}
  <h2>Review ask list (${asks.length})</h2><p class="score">Most recent customers first. Copy the text, send it from your phone, then mark asked. Never offer anything in exchange for a review, Google removes those.</p>
  <div class="row"><input id="reviewLink" placeholder="Paste your Google review link once" value="${esc(S.settings.reviewLink||'')}" style="flex:1"></div>
  ${asks.length?`<div class="tbl"><table><tr><th>Name</th><th>Phone</th><th>Last clean</th><th></th></tr>${asks.slice(0,25).map(c=>`<tr><td>${esc(c.name||c.address)}</td><td>${esc(c.phone)}</td><td>${fmtDate(c.last)}</td><td style="white-space:nowrap"><button class="sm ghost" data-copy="${c.id}">Copy text</button> <button class="sm" data-asked="${c.id}">Mark asked</button></td></tr>`).join('')}</table></div>`:'<div class="empty">Everyone with a phone has been asked.</div>'}
  <template id="tpl">${esc(tpl)}</template>`;
};

views.settings=()=>{
  const T=S.settings.targets;
  return `<h1>Data</h1><p class="sub">Everything saves to your private Google Sheet and syncs between you and Mos.</p>
  <div class="card"><div class="row"><button id="exp">Download backup (.json)</button><button class="ghost" id="expCsv">Customers to CSV</button><label class="btn" style="background:transparent;color:var(--text);border:1px solid var(--line)">Restore backup<input type="file" id="imp" accept=".json" hidden></label></div>
  <p class="src">${esc(S.importedFrom?('Started from: '+S.importedFrom):'')}</p></div>
  <h2>Targets</h2><div class="card"><div class="grid2">
  ${[['avgTicket','Average job ($)',1],['jobsPerDay','Jobs per work day',1],['repeatRate','Repeat customers (%)',100],['phoneCapture','Phone on file (%)',100],['reviewRate','Reviews per customer (%)',100],['postsPerWeek','Posts per week',1],['businessCut','Business cut (%)',100]].map(([k,l,m])=>`<label class="score">${l}<input type="number" data-target="${k}" data-mult="${m}" value="${+(T[k]*m).toFixed(2)}"></label>`).join('')}
  <label class="score">Rebook after (months)<input type="number" id="rebook" value="${S.settings.rebookMonths}"></label></div></div>
  <h2>Account</h2><div class="card"><p class="score">Signed in as <b>${esc(S.user||'')}</b>. ${S.sheetUrl?`<a style="color:var(--accent)" href="${esc(S.sheetUrl)}" target="_blank" rel="noopener">Open the data sheet</a>`:''}</p>
  <p class="score">New rows Mos adds to the Finances sheet show up here the next time the CRM loads.</p><button class="ghost" id="signout">Sign out on this device</button></div>`;
};


/* ---------- built-in spreadsheet ---------- */
let sheetMode='customers',sheetQ='';
const SHEET_COLS={
  customers:[['name','Name',150],['address','Address',190],['town','Town',110],['phone','Phone',130],['email','Email',190],['type','Type',100,['residential','commercial']],['source','Found us via',120],['notes','Notes',220]],
  jobs:[['date','Date',130,'date'],['time','Time',95,'time'],['cid','Customer',230,'cust'],['status','Status',105,['request','quote','scheduled','done','lost']],['crew','Crew',110],['amount','Amount',85,'num'],['pkg','Package',110,['','Full','Standard','Basic','Gutters','Siding','Commercial']],['business','Business',85,'num'],['declan','Declan',80,'num'],['ryan','Ryan',80,'num'],['other','Helpers',80,'num'],['notes','Notes',200]]
};
// Apple Maps link: the confirmed pin when the website has one for this same address, else the written address.
const STATE_END=/\b(MI|OH|IL|IA|Michigan|Ohio|Illinois|Iowa)\b\.?(\s+\d{5}(-\d{4})?)?$/i;
const fullAddr=c=>{const a=[c.address,c.town].map(x=>String(x||'').trim()).filter(Boolean).join(', ');return a&&!STATE_END.test(a)?a+', '+(c.pinState||'MI'):a};
const mapsUrl=c=>{if(!c||!/\d/.test(c.address||''))return '';const q=encodeURIComponent(fullAddr(c));return c.pin&&c.pinFor===c.address?`https://maps.apple.com/?ll=${encodeURIComponent(c.pin)}&q=${q}`:`https://maps.apple.com/?q=${q}`};
const mapLink=(c,text,cls)=>{const u=mapsUrl(c);return u?`<a class="${cls||'maplink'}" href="${esc(u)}" target="_blank" rel="noopener" title="Open in Apple Maps">${esc(text)}</a>`:esc(text)};
const custLabel=c=>c?[c.name,[c.address,c.town].filter(Boolean).join(', ')].filter(Boolean).join(' | '):'';
function cell(tbl,r,[k,,w,kind]){
  const v=r[k]??'';const a=`data-tbl="${tbl}" data-id="${r.id}" data-k="${k}" style="width:${w}px"`;
  if(Array.isArray(kind))return `<select class="cell" ${a}>${kind.map(o=>`<option ${o===v?'selected':''}>${o}</option>`).join('')}</select>`;
  if(kind==='cust')return `<input class="cell" list="custList" ${a} value="${esc(custLabel(S.customers.find(c=>c.id===v)))}">`;
  return `<input class="cell" ${a} type="${kind==='date'?'date':kind==='time'?'time':kind==='num'?'number':'text'}" value="${esc(v)}">`;
}
views.sheet=()=>{
  const st=stats(),q=sheetQ.toLowerCase(),cols=SHEET_COLS[sheetMode];
  let rows;
  if(sheetMode==='customers'){
    const info={};st.custs.forEach(c=>info[c.id]=c);
    rows=[...S.customers].filter(c=>!q||[c.name,c.address,c.town,c.phone,c.email,c.notes].join(' ').toLowerCase().includes(q)).sort((a,b)=>(a.town+a.address).localeCompare(b.town+b.address)).map(c=>({r:c,extra:`<td class="n score">${info[c.id]?.count||0}</td><td class="score">${fmtDate(info[c.id]?.last)}</td>`}));
  }else{
    rows=[...S.jobs].filter(j=>{if(!q)return true;const c=S.customers.find(x=>x.id===j.cid);return [custLabel(c),j.status,j.notes,j.date].join(' ').toLowerCase().includes(q)}).sort((a,b)=>b.date.localeCompare(a.date)).map(j=>({r:j,extra:''}));
  }
  const tab=(k,l,n)=>`<button class="sm ${sheetMode===k?'':'ghost'}" data-sheet="${k}">${l} (${n})</button>`;
  return `<h1>Sheet</h1><p class="sub">Type straight into any cell. It saves on its own and Mos sees it on his phone. No Google Sheet needed.</p>
  <div class="row">${tab('customers','Customers',S.customers.length)}${tab('jobs','Jobs',S.jobs.length)}<input type="search" id="sheetQ" placeholder="Filter rows" value="${esc(sheetQ)}"><button id="addRow">Add ${sheetMode==='customers'?'customer':'job'}</button></div>
  <div class="tbl sheet"><table><tr>${cols.map(c=>`<th>${c[1]}</th>`).join('')}${sheetMode==='customers'?'<th class="n">Jobs</th><th>Last clean</th>':''}<th></th></tr>
  ${rows.map(({r,extra})=>`<tr>${cols.map(c=>`<td>${cell(sheetMode,r,c)}</td>`).join('')}${extra}<td><button class="sm ghost" data-delrow="${r.id}" title="Delete row">Delete</button></td></tr>`).join('')||`<tr><td colspan="12" class="empty">No rows.</td></tr>`}</table></div>
  <datalist id="custList">${S.customers.map(c=>`<option value="${esc(custLabel(c))}">`).join('')}</datalist>
  ${sheetMode==='customers'?`<h2>Add a batch</h2><div class="card"><p class="score">Copy rows from Excel, Google Sheets or your phone's notes and paste them here, one customer per line. Columns in this order: Name, Address, Town, Phone, Email. Anyone already in the CRM (same address and town, or same phone) is skipped.</p>
  <textarea id="paste" rows="5" style="width:100%" placeholder="Name, Address, Town, Phone, Email (one customer per line)"></textarea><div class="row" style="margin-top:8px"><button id="doPaste">Add these customers</button><span class="score" id="pasteMsg"></span></div></div>`:''}`;
};
function sheetEdit(el){
  const tbl=el.dataset.tbl,rec=S[tbl].find(x=>x.id===el.dataset.id);if(!rec)return;
  const k=el.dataset.k;let v=el.value.trim();
  if(k==='cid'){
    let c=S.customers.find(x=>custLabel(x)===v);
    if(!c&&v){c={id:uid(),name:'',phone:'',email:'',address:v,town:'',type:'residential',source:'',notes:'',reviewAsked:'',reviewLeft:false,created:today()};S.customers.push(c)}
    v=c?c.id:'';
  }
  if(['amount','business','declan','ryan','other'].includes(k))v=+v||0;
  if(k==='status'&&tbl==='jobs'){applyStatus(rec,v);save();return render()}
  rec[k]=v;save();
  el.classList.add('saved');setTimeout(()=>el.classList.remove('saved'),900);
}
function pasteCustomers(text){
  const norm=p=>String(p||'').replace(/\D/g,'').slice(-10);
  let added=0,skipped=0;
  text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean).forEach(line=>{
    const f=(line.includes('\t')?line.split('\t'):line.split(/\s*,\s*/)).map(x=>x.trim());
    if(/^name$/i.test(f[0]))return;
    const [name='',address='',town='',phone='',email='']=f;
    if(!name&&!address&&!phone)return;
    const dup=S.customers.some(c=>(address&&(c.address+'|'+c.town).toLowerCase()===(address+'|'+town).toLowerCase())||(norm(phone).length===10&&norm(c.phone)===norm(phone)));
    if(dup){skipped++;return}
    S.customers.push({id:uid(),name,phone,email,address,town,type:'residential',source:'',notes:'',reviewAsked:'',reviewLeft:false,created:today()});added++;
  });
  save();return {added,skipped};
}

/* ---------- dialogs ---------- */
function openDlg(html,onSubmit){
  const f=$('#dlgForm');f.innerHTML=html+`<div class="actions"><button value="cancel" class="ghost" formnovalidate>Cancel</button><button value="ok">Save</button></div>`;
  const d=$('#dlg');d.returnValue='';
  d.onclose=()=>{if(d.returnValue==='ok'){onSubmit(Object.fromEntries(new FormData(f)),f);save();render()}};
  d.showModal();
}
const field=(n,l,v='',t='text')=>`<label>${l}<input name="${n}" type="${t}" value="${esc(v)}"></label>`;
function custDialog(id){
  const c=S.customers.find(x=>x.id===id)||{id:uid(),name:'',phone:'',email:'',address:'',town:'',type:'residential',source:'',notes:'',reviewAsked:'',reviewLeft:false,created:today(),_new:true};
  const js=S.jobs.filter(j=>j.cid===c.id).sort((a,b)=>b.date.localeCompare(a.date));
  openDlg(`<h1 style="font-size:20px">${c._new?'New customer':esc(c.name||c.address)}</h1>
  ${field('name','Name',c.name)}${field('phone','Phone',c.phone,'tel')}${field('email','Email',c.email,'email')}
  <div class="grid2">${field('address','Address',c.address)}${field('town','Town',c.town)}</div>
  ${mapsUrl(c)?`<div class="row" style="margin:0">${mapLink(c,'Open in Apple Maps','sm btn ghostlink')}${c.pin&&c.pinFor===c.address?'<span class="pill good">exact house confirmed</span>':''}</div>`:''}
  <div class="grid2"><label>Type<select name="type"><option ${c.type==='residential'?'selected':''}>residential</option><option ${c.type==='commercial'?'selected':''}>commercial</option></select></label>${field('source','How they found you',c.source)}</div>
  <label>Notes<textarea name="notes" rows="2">${esc(c.notes)}</textarea></label>
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="reviewLeft" ${c.reviewLeft?'checked':''}> Left a Google review</label>
  ${c._new?'':`<h2 style="margin:8px 0 0">Jobs <button type="button" class="sm" id="addJob">Log job</button></h2>${js.length?js.map(j=>`<div class="row score" style="margin:0"><span style="width:100px">${fmtDate(j.date)}</span><span class="pill">${j.status}</span><b>${money(j.amount)}</b><span>${esc(j.ref||'')} ${esc(j.pkg||'')}</span><button type="button" class="sm ghost" data-editjob="${j.id}">Edit</button></div>`).join(''):'<div class="empty">No jobs yet.</div>'}
  <h2 style="margin:8px 0 0">Timeline</h2><div class="row" style="margin:0"><select id="actKind"><option value="note">Note</option><option value="call">Call</option><option value="text">Text</option><option value="task">Follow-up</option></select><input id="actText" placeholder="What happened or what to do" style="flex:1"><input id="actDue" type="date" title="Due date for a follow-up"><button type="button" class="sm" id="actAdd">Add</button></div><div id="timeline"></div>`}`,
  v=>{Object.assign(c,{name:v.name.trim(),phone:v.phone.trim(),email:v.email.trim(),address:v.address.trim(),town:v.town.trim(),type:v.type,source:v.source,notes:v.notes,reviewLeft:!!v.reviewLeft});if(c._new){delete c._new;S.customers.push(c)}});
  if(!c._new)mountTimeline(c);
  const aj=$('#addJob');if(aj)aj.onclick=()=>{$('#dlg').close('cancel');jobDialog(c.id)};
  document.querySelectorAll('[data-editjob]').forEach(b=>b.onclick=()=>{$('#dlg').close('cancel');jobDialog(c.id,b.dataset.editjob)});
}
/* ---------- jobs: quotes, invoices, recurring rounds, follow-ups ---------- */
const STAGES=[['request','Requests'],['quote','Quote sent'],['scheduled','Scheduled'],['done','Done'],['lost','Lost']];
const ADDONS=['Full package','Standard package','Basic package','Screens','Tracks','Sills','Gutters','Siding','Hard water stains'];
const addDays=(d,n)=>{const x=new Date(d+'T12:00');x.setDate(x.getDate()+n);return x.toISOString().slice(0,10)};
const itemsOf=j=>{try{const a=JSON.parse(j.items||'[]');return Array.isArray(a)?a:[]}catch(e){return []}};
const itemsTotal=items=>items.reduce((s,i)=>s+(+i.qty||0)*(+i.price||0),0);
const custOf=j=>S.customers.find(c=>c.id===j.cid)||{};
const firstName=c=>(c.name||'there').split(/\s|&/)[0];
function task(cid,jid,text,due){S.activities.push({id:uid(),cid,jid,date:today(),kind:'task',text,due,done:false})}
function logAct(cid,jid,text){S.activities.push({id:uid(),cid,jid,date:today(),kind:'note',text,due:'',done:false})}

// Everything that should happen automatically when a job moves stage.
function applyStatus(j,next){
  const prev=j.status;if(prev===next)return;
  j.status=next;
  const c=custOf(j);
  logAct(j.cid,j.id,`Job ${fmtDate(j.date)} moved from ${prev||'new'} to ${next}`);
  if(next==='quote'){
    task(j.cid,j.id,`Follow up on the ${money(j.amount)} quote`,addDays(today(),2));
    task(j.cid,j.id,`Second follow-up on the ${money(j.amount)} quote, then mark it won or lost`,addDays(today(),5));
  }
  if(next!=='quote')S.activities.filter(a=>a.jid===j.id&&a.kind==='task'&&!a.done&&/quote/.test(a.text)).forEach(a=>a.done=true);
  if(next==='done'){
    if(!c.reviewLeft)task(j.cid,j.id,`Ask ${c.name||'them'} for a Google review`,addDays(today(),1));
    if(+j.repeat>0&&!j.spawned){
      const n={...j,id:uid(),ref:'',src:'',status:'scheduled',date:addMonths(j.date,+j.repeat),invoice:'',invoiceDate:'',paidDate:'',photos:false,posted:false,spawned:false,notes:''};
      S.jobs.push(n);j.spawned=true;
      logAct(j.cid,n.id,`Next visit booked automatically for ${fmtDate(n.date)} (every ${j.repeat} months)`);
    }
  }
}

function jobDialog(cid,jid,preset){
  const base={id:uid(),cid:cid||'',ref:'',src:'',date:today(),time:'',crew:'',status:'scheduled',amount:0,business:0,declan:0,ryan:0,other:0,pkg:'',photos:false,posted:false,notes:'',items:'[]',invoice:'',invoiceDate:'',paidDate:'',repeat:'',spawned:false,_new:true};
  const j=S.jobs.find(x=>x.id===jid)||Object.assign(base,preset||{});
  const c=custOf(j);
  let items=itemsOf(j);
  openDlg(`<h1 style="font-size:20px">${j._new?'New job':'Job'}${c.name||c.address?': '+esc(c.name||c.address):''}</h1>
  ${mapsUrl(c)?`<div class="row" style="margin:0"><span class="score">${esc([c.address,c.town].filter(Boolean).join(', '))}</span>${mapLink(c,'Open in Apple Maps','sm btn ghostlink')}</div>`:''}
  ${j.cid?'':`<label>Customer (pick one, or type a new name or address)<input name="cust" list="dlgCust" required></label><datalist id="dlgCust">${S.customers.map(x=>`<option value="${esc(custLabel(x))}">`).join('')}</datalist>`}
  <div class="grid2">${field('date','Date',j.date,'date')}${field('time','Start time',j.time,'time')}</div>
  <div class="grid2"><label>Stage<select name="status">${STAGES.map(([k,l])=>`<option value="${k}" ${j.status===k?'selected':''}>${l}</option>`).join('')}</select></label>${field('crew','Crew',j.crew)}</div>
  <div class="grid2"><label>Repeats<select name="repeat">${[['','One time'],['3','Every 3 months'],['4','Every 4 months'],['6','Every 6 months (spring and fall)'],['12','Every year']].map(([v,l])=>`<option value="${v}" ${String(j.repeat||'')===v?'selected':''}>${l}</option>`).join('')}</select></label>
  <label>Invoice<select name="invoice">${[['','Not invoiced'],['sent','Invoice sent, unpaid'],['paid','Paid']].map(([v,l])=>`<option value="${v}" ${(j.invoice||'')===v?'selected':''}>${l}</option>`).join('')}</select></label></div>
  <h2 style="margin:6px 0 0">Line items</h2>
  <div class="row" style="margin:0;gap:4px">${ADDONS.map(a=>`<button type="button" class="sm ghost" data-addon="${esc(a)}">+ ${esc(a)}</button>`).join('')}</div>
  <div id="items"></div><button type="button" class="sm ghost" id="addItem">+ Blank line</button>
  <div class="grid2">${field('amount','Total ($)',j.amount,'number')}<label>Package<select name="pkg">${['','Full','Standard','Basic','Gutters','Siding','Commercial'].map(x=>`<option ${j.pkg===x?'selected':''}>${x}</option>`).join('')}</select></label></div>
  <details><summary class="score">Crew pay split</summary><div class="grid2">${field('business','Business cut',j.business,'number')}${field('declan','Declan',j.declan,'number')}${field('ryan','Ryan',j.ryan,'number')}${field('other','Helpers',j.other,'number')}</div></details>
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="photos" ${j.photos?'checked':''}> Took before and after photos</label>
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="posted" ${j.posted?'checked':''}> Posted them</label>
  <label>Notes<textarea name="notes" rows="2">${esc(j.notes)}</textarea></label>
  <div class="row" style="margin:0"><button type="button" class="sm ghost" id="printQuote">Print quote</button><button type="button" class="sm ghost" id="printInv">Print invoice</button>${j._new?'':'<button type="button" class="sm ghost" id="delJob" style="margin-left:auto">Delete job</button>'}</div>`,
  v=>{
    if(!j.cid){
      let cu=S.customers.find(x=>custLabel(x)===v.cust.trim());
      if(!cu){cu={id:uid(),name:v.cust.trim(),phone:'',email:'',address:'',town:'',type:'residential',source:'',notes:'',reviewAsked:'',reviewLeft:false,created:today()};S.customers.push(cu)}
      j.cid=cu.id;
    }
    const wasNew=j._new;delete j._new;
    const prev=wasNew?'':j.status;
    Object.assign(j,{date:v.date,time:v.time,crew:v.crew.trim(),repeat:v.repeat,pkg:v.pkg,amount:+v.amount||0,business:+v.business||0,declan:+v.declan||0,ryan:+v.ryan||0,other:+v.other||0,photos:!!v.photos,posted:!!v.posted,notes:v.notes,items:JSON.stringify(items.filter(i=>i.desc||+i.price))});
    if(v.invoice!==(j.invoice||'')){j.invoice=v.invoice;if(v.invoice==='sent'&&!j.invoiceDate)j.invoiceDate=today();if(v.invoice==='paid')j.paidDate=today()}
    if(wasNew){S.jobs.push(j);j.status=''}
    j.status=prev;applyStatus(j,v.status);
  });
  const f=$('#dlgForm');
  const drawItems=()=>{
    $('#items').innerHTML=items.length?`<table style="margin:4px 0"><tr><th>Item</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Line</th><th></th></tr>${items.map((i,n)=>`<tr><td><input data-i="${n}" data-f="desc" value="${esc(i.desc)}" style="width:100%"></td><td><input data-i="${n}" data-f="qty" type="number" value="${esc(i.qty)}" style="width:60px"></td><td><input data-i="${n}" data-f="price" type="number" value="${esc(i.price)}" style="width:80px"></td><td class="n">${money((+i.qty||0)*(+i.price||0))}</td><td><button type="button" class="sm ghost" data-rm="${n}">Remove</button></td></tr>`).join('')}</table>`:'<p class="score">No line items. Add some to build a quote, or just enter a total.</p>';
    if(items.length)f.amount.value=itemsTotal(items);
  };
  drawItems();
  f.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.addon){items.push({desc:b.dataset.addon,qty:1,price:''});drawItems();const ins=f.querySelectorAll('[data-f=price]');ins[ins.length-1].focus()}
    if(b.id==='addItem'){items.push({desc:'',qty:1,price:''});drawItems()}
    if(b.dataset.rm!==undefined){items.splice(+b.dataset.rm,1);drawItems()}
    if(b.id==='printQuote'||b.id==='printInv')printDoc(b.id==='printQuote'?'Quote':'Invoice',{...j,date:f.date.value,amount:+f.amount.value||0},items,f.cust?f.cust.value:'');
    if(b.id==='delJob'&&confirm('Delete this job? This cannot be undone.')){S.jobs=S.jobs.filter(x=>x.id!==j.id);$('#dlg').close('cancel');save();render()}
  });
  f.addEventListener('change',e=>{const el=e.target;if(el.dataset.i===undefined)return;items[+el.dataset.i][el.dataset.f]=el.dataset.f==='desc'?el.value:+el.value;drawItems()});
}

function printDoc(kind,j,items,custText){
  const c=custOf(j),lines=items.filter(i=>i.desc||+i.price);
  const rows=lines.length?lines:[{desc:j.pkg?j.pkg+' window cleaning':'Window cleaning',qty:1,price:j.amount}];
  const total=lines.length?itemsTotal(lines):+j.amount||0;
  const num=(kind==='Quote'?'Q-':'INV-')+(j.ref?j.ref.replace(/[^\d]/g,''):j.id.slice(0,6).toUpperCase());
  const w=window.open('','_blank');
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kleer Window ${kind} ${num}</title><style>
  body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#111;max-width:720px;margin:40px auto;padding:0 24px}
  .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:16px}
  .logo{display:inline-grid;place-items:center;width:40px;height:40px;border:3px solid #111;font-weight:800;font-size:22px;margin-right:10px;vertical-align:middle}
  h1{margin:0;font-size:28px;letter-spacing:.04em}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{padding:10px 6px;border-bottom:1px solid #ddd;text-align:left}
  .n{text-align:right}.tot td{font-weight:700;font-size:18px;border-bottom:0}.muted{color:#666;font-size:13px}button{margin-top:24px;padding:10px 18px;font-size:15px}@media print{button{display:none}}
  </style></head><body>
  <div class="top"><div><span class="logo">K</span><b style="font-size:20px">Kleer Window</b><div class="muted" style="margin-top:8px">kleerwindow.com<br>517-759-2607<br>kleer1window@gmail.com</div></div>
  <div style="text-align:right"><h1>${kind.toUpperCase()}</h1><div class="muted">${num}<br>${fmtDate(kind==='Invoice'?(j.invoiceDate||today()):today())}</div></div></div>
  <p style="margin-top:24px"><b>${esc(c.name||custText||'')}</b><br>${esc(c.address||'')}${c.town?', '+esc(c.town):''}${c.phone?'<br>'+esc(c.phone):''}${c.email?'<br>'+esc(c.email):''}</p>
  <p class="muted">${kind==='Quote'?'Proposed service date':'Service date'}: ${fmtDate(j.date)}</p>
  <table><tr><th>Description</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Amount</th></tr>
  ${rows.map(i=>`<tr><td>${esc(i.desc)}</td><td class="n">${esc(i.qty)}</td><td class="n">${money(i.price)}</td><td class="n">${money((+i.qty||0)*(+i.price||0))}</td></tr>`).join('')}
  <tr class="tot"><td colspan="3" class="n">Total</td><td class="n">${money(total)}</td></tr></table>
  <p style="margin-top:32px">${kind==='Quote'?'To accept, reply to this message or book online at kleerwindow.com.':'Thank you for choosing Kleer Window.'}</p>
  <p class="muted">We're insured, and we never lean anything against your house.</p>
  <button onclick="print()">Print or save as PDF</button></body></html>`);
  w.document.close();
}

/* ---------- Today: follow-ups, unpaid invoices, pipeline ---------- */
function todayWork(){
  const tasks=S.activities.filter(a=>a.kind==='task'&&!a.done&&a.due&&a.due<=addDays(today(),1)).sort((a,b)=>a.due.localeCompare(b.due));
  const unpaid=S.jobs.filter(j=>j.invoice==='sent');
  const toInvoice=S.jobs.filter(j=>j.status==='done'&&!j.invoice&&!j.src);
  const open=S.jobs.filter(j=>['request','quote'].includes(j.status));
  return `<div class="kpis" style="margin-top:12px">${kpi(tasks.length,'follow-ups due')}${kpi(money(unpaid.reduce((s,j)=>s+(+j.amount||0),0)),'unpaid invoices')}${kpi(money(open.reduce((s,j)=>s+(+j.amount||0),0)),'open requests and quotes')}${kpi(toInvoice.length,'done, not invoiced')}</div>
  <div class="grid2"><div><h2>Follow-ups due</h2>${tasks.length?`<div class="card">${tasks.map(a=>{const c=S.customers.find(x=>x.id===a.cid)||{};return `<div class="row" style="margin:6px 0"><button class="sm ghost" data-taskdone="${a.id}">Done</button><div style="flex:1"><b>${esc(a.text)}</b><div class="score">${esc(c.name||c.address||'')}${c.phone?' / <a style="color:var(--accent)" href="tel:'+esc(c.phone.replace(/[^\d]/g,''))+'">'+esc(c.phone)+'</a>':''} / due ${fmtDate(a.due)}</div></div><button class="sm ghost" data-cust="${c.id}">Open</button></div>`}).join('')}</div>`:'<div class="empty">Nothing due. Follow-ups appear here on their own when you send a quote or finish a job.</div>'}</div>
  <div><h2>Unpaid invoices</h2>${unpaid.length?`<div class="card">${unpaid.map(j=>{const c=custOf(j);return `<div class="row" style="margin:6px 0"><div style="flex:1"><b>${esc(c.name||c.address)}</b> <span class="score">${money(j.amount)}, sent ${fmtDate(j.invoiceDate)} (${days(j.invoiceDate||today(),today())} days)</span></div><button class="sm ghost" data-remind="${j.id}">Copy reminder</button><button class="sm ghost" data-job="${j.id}">Open</button></div>`}).join('')}</div>`:'<div class="empty">No unpaid invoices.</div>'}</div></div>`;
}

/* ---------- Pipeline board ---------- */
views.pipeline=()=>{
  const recent=(j,d)=>days(j.date,today())<=d;
  return `<h1>Pipeline</h1><p class="sub">Every job from first call to done. Drag a card to move it. Quotes get follow-up reminders on their own, and finished jobs on a repeat book their next visit automatically.</p>
  <div class="row"><button id="newReq">New request</button></div>
  <div class="board">${STAGES.map(([k,l])=>{
    const js=S.jobs.filter(j=>j.status===k&&(k==='done'?recent(j,30):k==='lost'?recent(j,90):true)).sort((a,b)=>a.date.localeCompare(b.date));
    return `<div class="col" data-stage="${k}"><div class="colhead"><b>${l}</b><span class="score">${js.length} / ${money(js.reduce((s,j)=>s+(+j.amount||0),0))}</span></div>
    ${js.map(j=>{const c=custOf(j);return `<div class="jcard" draggable="true" data-job="${j.id}"><b>${esc(c.name||c.address||'No name')}</b><div class="score">${[c.town,j.time].filter(Boolean).map(esc).join(' / ')}</div><div class="row" style="margin:6px 0 0;justify-content:space-between"><span>${money(j.amount)}</span><span class="score">${fmtDate(j.date)}</span></div>${+j.repeat?`<span class="pill good">every ${j.repeat} mo</span>`:''}${j.invoice==='sent'?'<span class="pill warn">unpaid</span>':''}</div>`}).join('')||'<div class="score" style="padding:8px">Empty</div>'}</div>`}).join('')}</div>
  <p class="src">Done shows the last 30 days and Lost the last 90.</p>`;
};

/* ---------- Schedule ---------- */
let weekOff=0;
const clock=t=>{const m=/^(\d{1,2}):(\d{2})/.exec(t||'');return m?`${(+m[1]%12)||12}:${m[2]} ${+m[1]<12?'AM':'PM'}`:''};
const comingUp=()=>S.jobs.filter(j=>j.status==='scheduled'&&j.date>=today()).sort((a,b)=>(a.date+(a.time||'99')).localeCompare(b.date+(b.time||'99')));
function comingUpCard(){
  const L=comingUp();
  return `<h2>Coming up</h2>${L.length?`<div class="tbl"><table><tr><th>Date</th><th>Time</th><th>Customer</th><th>Address</th><th>Package</th></tr>${L.slice(0,30).map(j=>{const c=custOf(j);return `<tr class="click" data-job="${j.id}"><td>${fmtDate(j.date)}</td><td style="white-space:nowrap">${esc(clock(j.time)||'no time')}</td><td>${esc(c.name||'No name')}</td><td>${mapLink(c,[c.address,c.town].filter(Boolean).join(', '))}</td><td>${esc(j.pkg||'')}</td></tr>`}).join('')}</table></div>`:'<div class="empty">Nothing booked yet. Online bookings show up here on their own.</div>'}`;
}
views.schedule=()=>{
  const now=new Date(today()+'T12:00');const mon=new Date(now);mon.setDate(now.getDate()-((now.getDay()+6)%7)+weekOff*7);
  const dates=[...Array(7)].map((_,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);return d.toISOString().slice(0,10)});
  const crews=[...new Set(S.jobs.map(j=>j.crew).filter(Boolean))];
  return `<h1>Schedule</h1><p class="sub">Week of ${fmtDate(dates[0])}. Tap Route to open that day's stops in Google Maps, in time order.</p>
  ${comingUpCard()}
  <h2>By week</h2>
  <div class="row"><button class="sm ghost" data-week="-1">Previous week</button><button class="sm ghost" data-week="0">This week</button><button class="sm ghost" data-week="1">Next week</button>${crews.length?`<span class="score">Crews: ${crews.map(esc).join(', ')}</span>`:''}</div>
  <div class="week">${dates.map(d=>{
    const js=S.jobs.filter(j=>j.date===d&&['scheduled','done'].includes(j.status)).sort((a,b)=>(a.time||'99').localeCompare(b.time||'99'));
    const stops=js.map(j=>{const c=custOf(j);return /\d/.test(c.address||'')?fullAddr(c):''}).filter(Boolean);
    const route=stops.length?'https://www.google.com/maps/dir/'+stops.map(encodeURIComponent).join('/'):'';
    return `<div class="day ${d===today()?'is-today':''}"><div class="colhead"><b>${new Date(d+'T12:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}</b><span class="score">${money(js.reduce((s,j)=>s+(+j.amount||0),0))}</span></div>
    ${js.map(j=>{const c=custOf(j);return `<div class="jcard ${j.status==='done'?'done':''}" data-job="${j.id}"><span class="score">${esc(clock(j.time)||'no time')}${j.crew?' / '+esc(j.crew):''}</span><b>${esc(c.name||c.address||'No name')}</b><div class="score">${mapLink(c,[c.address,c.town].filter(Boolean).join(', '))}</div><div>${money(j.amount)}</div></div>`}).join('')}
    <div class="row" style="margin:6px 0 0">${route?`<a class="sm btn ghostlink" href="${route}" target="_blank" rel="noopener">Route</a>`:''}<button class="sm ghost" data-newon="${d}">+ Job</button></div></div>`}).join('')}</div>`;
};

/* ---------- Customer timeline ---------- */
function mountTimeline(c){
  const draw=()=>{
    const list=S.activities.filter(a=>a.cid===c.id).sort((a,b)=>(b.date+b.id).localeCompare(a.date+a.id));
    $('#timeline').innerHTML=list.length?list.map(a=>`<div class="row score" style="margin:4px 0"><span style="width:90px">${fmtDate(a.date)}</span><span class="pill ${a.kind==='task'?(a.done?'good':'warn'):''}">${a.kind==='task'?(a.done?'done':'due '+fmtDate(a.due)):a.kind}</span><span style="flex:1;color:var(--text)">${esc(a.text)}</span></div>`).join(''):'<p class="score">Nothing logged yet.</p>';
  };
  draw();
  $('#actAdd').onclick=()=>{
    const text=$('#actText').value.trim();if(!text)return;
    const kind=$('#actKind').value;
    S.activities.push({id:uid(),cid:c.id,jid:'',date:today(),kind,text,due:kind==='task'?($('#actDue').value||addDays(today(),1)):'',done:false});
    $('#actText').value='';save();draw();
  };
}

function acctDialog(id){
  const a=S.accounts.find(x=>x.id===id);
  openDlg(`<h1 style="font-size:20px">${esc(a.platform)}</h1>${field('handle','Handle',a.handle)}<div class="grid2">${field('followers','Followers',a.followers,'number')}${field('reviews','Reviews',a.reviews,'number')}${field('rating','Rating',a.rating,'number')}${field('lastPost','Last post',a.lastPost,'date')}</div><label>Note<textarea name="note" rows="2">${esc(a.note)}</textarea></label>`,
  v=>Object.assign(a,v,{source:'Updated by you, '+fmtDate(today())}));
}
function postDialog(){
  openDlg(`<h1 style="font-size:20px">Log a post</h1><div class="grid2">${field('date','Date',today(),'date')}<label>Platform<select name="platform"><option>Instagram</option><option>Facebook</option><option>TikTok</option><option>Google</option><option>Nextdoor</option></select></label></div>${field('kind','What was it (before and after, crew, promo)')}${field('link','Link')}<div class="grid2">${field('views','Views','','number')}${field('leads','Leads it brought','','number')}</div>`,
  v=>S.posts.push({id:uid(),...v}));
}

/* ---------- router + events ---------- */
/* ---------- Text Blast: describe it, pick one of 3 versions, confirm, and the Mac helper texts it from Messages ---------- */
const BOOK_LINK='https://kleerwindow.com/#book';
const BL=()=>S.settings.blasts||(S.settings.blasts=[]);
function curBlast(create){let b=BL().find(x=>x.status!=='sent');if(!b&&create){b={id:uid(),created:today(),audience:'past',town:'',brief:'',message:'',status:'draft',excluded:[]};BL().unshift(b)}return b}
const normPhone=p=>{let d=String(p||'').replace(/\D/g,'');if(d.length===11&&d[0]==='1')d=d.slice(1);return d.length===10?'+1'+d:''};
const fmtPhone=p=>p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/,'($1) $2-$3');
function blastAudience(b){
  if(b.audience==='me')return [{cid:'',name:'Declan Cornish',phone:'+15177592607',town:'Test send'}];
  const st=stats();let list;
  if(b.audience==='past')list=st.custs.filter(c=>c.count>0);
  else if(b.audience==='due')list=st.custs.filter(c=>c.count>0&&c.due&&c.due<=addMonths(today(),HORIZON)&&!c.upcoming);
  else if(b.audience==='town')list=st.custs.filter(c=>(c.town||'')===b.town);
  else list=st.custs;
  const seen=new Set(),opt=new Set(S.settings.optOut||[]),out=[];
  list.forEach(c=>{const p=normPhone(c.phone);if(!p||seen.has(p)||opt.has(p))return;seen.add(p);out.push({cid:c.id,name:c.name||'',phone:p,town:c.town||''})});
  return out;
}
function fillMsg(m,name){let t=String(m||'').replace(/\{name\}/g,String(name||'').trim().split(/\s|&/)[0]||'there').replace(/\{link\}/g,BOOK_LINK).trim();if(t&&!/\bstop\b/i.test(t))t+='\n\nReply STOP to opt out.';return t}
function blastPreview(b,go){
  if(!String(b.message||'').trim())return '<div class="empty">The text shows up here once it is written.</div>';
  const n=fillMsg(b.message,'Alexandra').length;
  return `<p class="score">About ${n} characters${n>160?`, sent as ${Math.ceil(n/153)} text segments`:''}. Here is how it reads for real customers:</p>
  <div class="bubbles">${go.slice(0,3).map(r=>`<div class="bubble"><div class="score">${esc(r.name||'No name')} / ${fmtPhone(r.phone)}</div><p>${esc(fillMsg(b.message,r.name)).replace(/\n/g,'<br>')}</p></div>`).join('')}</div>`;
}
let genBusy=false;
const STYLES=['Keep it short and direct.','Make it warm and personal, like a neighbor.','Lead with urgency: spots are filling up.'];
async function generateBlast(){
  if(genBusy)return;const b=curBlast(true);b.brief=$('#blBrief').value.trim();if(!b.brief)return;
  const btn=$('#blWrite'),msg=$('#blGenMsg');genBusy=true;btn.disabled=true;btn.textContent='Writing 3 versions...';msg.textContent='';
  const sel=$('#blAud'),who=sel?sel.options[sel.selectedIndex].text:'';
  try{
    const rs=await Promise.all(STYLES.map(st=>api({type:'crm_generate',token,brief:b.brief+'\n\nStyle for this version: '+st,audience:who,previous:''}).catch(e=>({ok:false,error:e.message}))));
    if(rs.some(r=>r.expired)){genBusy=false;return signOut()}
    const good=rs.filter(r=>r.ok&&r.text).map(r=>r.text);
    if(!good.length){const r=rs[0]||{};throw new Error(r.nokey?'Generate is not switched on yet.':(r.error||'Could not write it.'))}
    b.options=good;b.chosen=-1;delete b.notice;save();genBusy=false;render();
  }catch(e){genBusy=false;const m=$('#blGenMsg');if(m)m.textContent=e.message==='Failed to fetch'?'Could not reach the server. Try again.':e.message;const w=$('#blWrite');if(w){w.disabled=false;w.textContent='Generate'}}
}
function confirmSend(n,onYes){
  let d=$('#cfmDlg');if(!d){d=document.createElement('dialog');d.id='cfmDlg';document.body.appendChild(d)}
  d.innerHTML=`<div style="padding:22px"><h1 style="font-size:20px;margin:0 0 6px">Do you want to send a text blast?</h1><p class="sub" style="margin:0 0 16px">This texts ${n} ${n===1?'person':'people'} from your phone number right away. It cannot be taken back.</p><div class="actions"><button class="ghost" id="cfmNo">No, wait</button><button id="cfmYes">Do it now</button></div></div>`;
  d.querySelector('#cfmNo').onclick=()=>d.close();
  d.querySelector('#cfmYes').onclick=()=>{d.close();onYes()};
  d.showModal();
}
views.blast=()=>{
  const b=curBlast(false)||{audience:'past',town:'',brief:'',message:'',status:'draft',excluded:[]};
  const towns=[...new Set(S.customers.map(c=>c.town).filter(Boolean))].sort();
  const busy=b.status==='queued'||b.status==='sending';
  const rec=busy&&b.recipients?b.recipients:blastAudience(b),ex=new Set(b.excluded||[]),go=rec.filter(r=>!ex.has(r.phone));
  const lock=busy||!fresh?'disabled':'';
  const sent=BL().filter(x=>x.status==='sent');
  const banner=!fresh?`<div class="flag"><div><b>Getting the latest copy...</b><p>The page unlocks in a few seconds.</p></div></div>`:busy?`<div class="flag good"><div><b>${b.status==='queued'?'Sending now':'Texts are going out'}</b><p>Your Mac is texting ${b.recipients?b.recipients.length:go.length} ${go.length===1?'person':'people'} from Messages. This usually starts within a minute. Your Mac has to be on and awake.</p></div></div>`
    :b.notice?`<div class="flag bad"><div><b>${esc(b.notice)}</b></div></div>`:'';
  const opts=b.options||[];
  return `<h1>Text Blast</h1><p class="sub">Describe the text you want and tap Generate. Choose one of the 3 versions, then tap Send Text Blast.</p>
  ${banner}
  <div class="card"><h2 style="margin-top:0">1. Who gets it</h2>
    <div class="row"><select id="blAud" ${lock}>${[['me','Declan Cornish (test to my phone)'],['past','Past customers (had a job)'],['all','Every customer with a phone'],['due','Due to rebook'],['town','One town']].map(([v,l])=>`<option value="${v}" ${b.audience===v?'selected':''}>${l}</option>`).join('')}</select>
    ${b.audience==='town'?`<select id="blTown" ${lock}><option value="">Pick a town</option>${towns.map(t=>`<option ${b.town===t?'selected':''}>${esc(t)}</option>`).join('')}</select>`:''}</div>
    <p class="score">${b.audience==='me'?`<b style="color:var(--text)">Only you</b> get it, at (517) 759-2607. Use this to see exactly what customers will get.`:`<b style="color:var(--text)">${go.length} customer${go.length===1?'':'s'}</b> get it. Customers with no phone, repeat numbers and anyone who opted out are left out.`}</p>
    <details><summary class="score">See or change the list</summary><div class="tbl" style="max-height:340px;overflow:auto;margin-top:8px"><table><tr><th>Send</th><th>Name</th><th>Phone</th><th>Town</th></tr>
    ${rec.map(r=>`<tr><td><input type="checkbox" data-blx="${r.phone}" ${ex.has(r.phone)?'':'checked'} ${lock}></td><td>${esc(r.name||'No name')}</td><td>${fmtPhone(r.phone)}</td><td>${esc(r.town)}</td></tr>`).join('')}</table></div></details>
  </div>
  <div class="card"><h2 style="margin-top:0">2. Describe what you want to say</h2>
    <textarea id="blBrief" rows="4" style="width:100%" placeholder="What the text should say, the offer, and the feel." ${lock}>${esc(b.brief||'')}</textarea>
    <div class="row" style="margin:10px 0 0"><button id="blWrite" ${lock||(!String(b.brief||'').trim()?'disabled':'')}>${opts.length?'Generate 3 new versions':'Generate'}</button><span id="blGenMsg" class="score"></span></div>
    ${opts.length?`<div class="opts">${opts.map((o,i)=>`<div class="opt ${b.chosen===i?'on':''}"><div class="score">Version ${i+1}</div><p>${esc(o).replace(/\n/g,'<br>')}</p><button class="sm ${b.chosen===i?'':'ghost'}" data-choose="${i}" ${lock}>${b.chosen===i?'Chosen':'Choose'}</button></div>`).join('')}</div>`:''}
  </div>
  <div class="card"><h2 style="margin-top:0">3. The text that goes out</h2>
    <textarea id="blMsg" rows="5" style="width:100%" placeholder="Choose a version above, or type your own." ${lock}>${esc(b.message||'')}</textarea>
    <p class="score">{name} becomes each customer's first name. {link} becomes your booking link. "Reply STOP to opt out." is added to the end. You can edit the text here.</p>
    <div id="blPrev">${blastPreview(b,go)}</div>
  </div>
  ${busy?'':`<div class="row"><button id="blSend" ${!fresh||!String(b.message||'').trim()||!go.length?'disabled':''}>Send Text Blast</button><span class="score">You get one more check before anything goes out.</span></div>`}
  <h2>Sent before</h2>${sent.length?`<div class="tbl"><table><tr><th>Sent</th><th class="n">Texts</th><th>Message</th></tr>${sent.map(x=>`<tr><td>${fmtDate(x.sentAt)}</td><td class="n">${x.sentCount||0}${x.failed?`, ${x.failed} failed`:''}${x.audience==='me'?' (test)':''}</td><td class="score">${esc(String(x.message).slice(0,140))}</td></tr>`).join('')}</table></div>`:'<div class="empty">No text blasts sent yet.</div>'}`;
};
/* ---------- home page: big section buttons ---------- */
const ICON={
  team:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
  pay:'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
  invest:'<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  home:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  goals:'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  pipeline:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 7v7M12 7v4M16 7v9"/>',
  schedule:'<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  customers:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  sheet:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  areas:'<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  improve:'<path d="M22 7 13.5 15.5 8.5 10.5 2 17"/><path d="M16 7h6v6"/>',
  social:'<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  blast:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  settings:'<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>'
};
const SECTIONS=[['home','Today'],['goals','Goals'],['pipeline','Pipeline'],['schedule','Schedule'],['customers','Customers'],['sheet','Sheet'],['areas','Areas'],['improve','Get better'],['social','Social'],['blast','Text Blast'],['pay','Pay and gas'],['invest','Invest'],['team','Team'],['settings','Data']];
/* ---------- Sales graph (home page): running total of finished jobs, like a payments dashboard ---------- */
let salesRange='year';
const SRANGES=[['30','30 days'],['90','90 days'],['summer','Summer'],['year','Year'],['all','All']];
// Summer = May 1 to Sep 30 of this year once May has started, otherwise last year's.
function summerYear(){const t=today();return +t.slice(0,4)-(+t.slice(5,7)<5?1:0)}
function rangeEnd(){const t=today();if(salesRange!=='summer')return t;const e=summerYear()+'-09-30';return e<t?e:t}
function salesData(){
  const t=today();
  const paid=S.jobs.filter(j=>j.status==='done'&&+j.amount>0&&j.date&&j.date<=t).sort((a,b)=>a.date<b.date?-1:1);
  const end=rangeEnd();let start=salesRange==='all'?(paid.length?paid[0].date:t):rangeStart();
  const inR=paid.filter(j=>j.date>=start&&j.date<=end);
  const byDay={};inR.forEach(j=>byDay[j.date]=(byDay[j.date]||0)+(+j.amount));
  const cnt={};inR.forEach(j=>cnt[j.date]=(cnt[j.date]||0)+1);
  const n=Math.max(2,days(start,end)+1),pts=[];let run=0;
  for(let i=0;i<n;i++){const d=addDays(start,i);run+=byDay[d]||0;pts.push({d,day:byDay[d]||0,jobs:cnt[d]||0,cum:run})}
  const months={};inR.forEach(j=>{const m=j.date.slice(0,7);months[m]=months[m]||{total:0,jobs:0};months[m].total+=+j.amount;months[m].jobs++});
  return {start,end,pts,total:run,jobs:inR.length,months};
}
function niceMax(v){if(v<=0)return 100;const p=Math.pow(10,Math.floor(Math.log10(v))),f=v/p;return (f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*p}
function salesCard(){
  const s=salesData(),W=1000,H=240,top=Math.max(niceMax(s.total),100),n=s.pts.length;
  window._sales=s;
  const X=i=>i/(n-1)*W,Y=v=>H-v/top*H;
  const line=s.pts.map((p,i)=>`${i?'L':'M'}${X(i).toFixed(1)},${Y(p.cum).toFixed(1)}`).join('');
  const area=`${line}L${W},${H}L0,${H}Z`;
  const grid=[0.25,0.5,0.75,1].map(f=>`<line x1="0" x2="${W}" y1="${(H-f*H).toFixed(1)}" y2="${(H-f*H).toFixed(1)}" class="sgl"/>`).join('');
  const ylab=[1,0.5].map(f=>`<span style="top:${(1-f)*100}%">${money(top*f)}</span>`).join('');
  const range=SRANGES.map(([k,l])=>`<button class="sm ${salesRange===k?'':'ghost'}" data-srange="${k}">${l}</button>`).join('');
  // Month sections: a divider where each month starts, and the month's sales under it.
  const bands=[];s.pts.forEach((p,i)=>{const m=p.d.slice(0,7);if(!bands.length||bands[bands.length-1].m!==m)bands.push({m,a:i,b:i});else bands[bands.length-1].b=i});
  const showBands=bands.length>1&&bands.length<=14;
  const mlines=showBands?bands.slice(1).map(b=>`<line x1="${X(b.a).toFixed(1)}" x2="${X(b.a).toFixed(1)}" y1="0" y2="${H}" class="sml"/>`).join(''):'';
  const best=Math.max(0,...bands.map(b=>(s.months[b.m]||{}).total||0));
  const mlabs=showBands?`<div class="smx">${bands.map(b=>{const l=X(b.a)/W*100,w=Math.max(0,(X(Math.min(b.b+1,n-1))-X(b.a))/W*100),v=(s.months[b.m]||{}).total||0;
    const sh=v>=1000?'$'+(v/1000).toFixed(v>=10000?0:1).replace(/\.0$/,'')+'k':money(v);
    return `<div class="smb${v&&v===best?' best':''}" style="left:${l.toFixed(2)}%;width:${w.toFixed(2)}%" title="${new Date(b.m+'-15T12:00').toLocaleString('en-US',{month:'long',year:'numeric'})}: ${money(v)}"><span>${w>=4?new Date(b.m+'-15T12:00').toLocaleString('en-US',{month:'short'}):''}</span><b>${w>=4?(w>=14?money(v):sh):''}</b></div>`}).join('')}</div>`:'';
  const mrows=Object.keys(s.months).sort().map(m=>`<tr><td>${new Date(m+'-15T12:00').toLocaleString('en-US',{month:'long',year:'numeric'})}</td><td class="n">${s.months[m].jobs}</td><td class="n">${money(s.months[m].total)}</td></tr>`).join('');
  return `<div class="card sales">
    <div class="shead"><div><div class="slabel">${salesRange==='summer'?'Summer '+summerYear()+' sales (May to Sep)':'Sales'}</div><div class="sbig">${money(s.total)}</div>
    <div class="score">${s.jobs} finished job${s.jobs===1?'':'s'}, ${fmtDate(s.start)} to ${fmtDate(s.end)}</div></div>
    <div class="row srange">${range}</div></div>
    ${s.jobs?`<div class="schart" id="schart"><div class="sylab">${ylab}</div>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Running total of sales">
        <defs><linearGradient id="sfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7cc4ff" stop-opacity=".28"/><stop offset="1" stop-color="#7cc4ff" stop-opacity="0"/></linearGradient></defs>
        ${grid}${mlines}<path d="${area}" fill="url(#sfill)"/><path d="${line}" class="sline"/></svg>
      <i class="scross" hidden></i><i class="sdot" hidden></i><div class="stip" hidden><b></b><span></span></div></div>
      ${mlabs||`<div class="sx"><span>${fmtDate(s.start)}</span><span>${fmtDate(s.end)}</span></div>`}
      <details class="smonths"><summary>See it by month</summary><table><tr><th>Month</th><th class="n">Jobs</th><th class="n">Sales</th></tr>${mrows}</table></details>`
    :`<div class="empty">No finished jobs in this range yet. Pick a longer range, or mark jobs Done in Schedule.</div>`}
    ${splitStrip()}<div class="src">Counts every job marked Done with a price, by the job date.</div></div>`;
}
function salesHover(e){
  const box=e.target.closest('#schart');if(!box||!window._sales)return;
  const r=box.getBoundingClientRect(),s=window._sales,n=s.pts.length;
  const fx=Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),i=Math.round(fx*(n-1)),p=s.pts[i];
  const top=Math.max(niceMax(s.total),100),x=i/(n-1)*r.width,y=r.height-p.cum/top*r.height;
  const cr=box.querySelector('.scross'),dot=box.querySelector('.sdot'),tip=box.querySelector('.stip');
  cr.hidden=dot.hidden=tip.hidden=false;cr.style.left=x+'px';dot.style.left=x+'px';dot.style.top=y+'px';
  tip.querySelector('b').textContent=money(p.cum);
  tip.querySelector('span').textContent=fmtDate(p.d)+(p.day?`, +${money(p.day)} from ${p.jobs} job${p.jobs===1?'':'s'}`:'');
  const tw=tip.offsetWidth;tip.style.left=Math.min(Math.max(0,x-tw/2),r.width-tw)+'px';
}
document.addEventListener('pointermove',e=>{if(e.target.closest&&e.target.closest('#schart'))salesHover(e)});
document.addEventListener('pointerout',e=>{const b=e.target.closest&&e.target.closest('#schart');if(b&&!b.contains(e.relatedTarget))b.querySelectorAll('.scross,.sdot,.stip').forEach(x=>x.hidden=true)});
document.addEventListener('click',e=>{const t=e.target.closest('[data-srange]');if(t){salesRange=t.dataset.srange;render()}});
/* ---------- Pay and gas: who made what, what everyone should take home, and who owes who for gas ---------- */
const WHO={business:'Business',declan:'Declan',ryan:'Ryan'};
function rangeStart(){const t=today();return salesRange==='summer'?summerYear()+'-05-01':salesRange==='year'?t.slice(0,4)+'-01-01':salesRange==='all'?'0000-01-01':addDays(t,1-(+salesRange))}
function payData(){
  const st=rangeStart(),t=rangeEnd();
  const jobs=S.jobs.filter(j=>j.status==='done'&&+j.amount>0&&j.date>=st&&j.date<=t);
  const sum=k=>jobs.reduce((s,j)=>s+(+j[k]||0),0);
  const sales=sum('amount'),made={business:sum('business'),helpers:sum('other'),declan:sum('declan'),ryan:sum('ryan')};
  const unsplit=Math.max(0,sales-made.business-made.helpers-made.declan-made.ryan);
  const cut=+S.settings.targets.businessCut||0,dsh=S.settings.split?+S.settings.split.declan:0.5;
  const busShould=sales*cut,rest=Math.max(0,sales-busShould-made.helpers);
  const should={business:busShould,helpers:made.helpers,declan:rest*dsh,ryan:rest*(1-dsh)};
  const gas=(S.settings.gas||[]).filter(g=>g.week>=st&&g.week<=t);
  const work=gas.filter(g=>g.use!=='personal');
  const gasBiz=work.filter(g=>g.by==='business').reduce((s,g)=>s+(+g.amount||0),0);
  const owed=work.filter(g=>g.by!=='business'&&!g.back);
  return {jobs,sales,made,unsplit,should,cut,dsh,gas,work,gasBiz,owed,gasAll:work.reduce((s,g)=>s+(+g.amount||0),0)};
}
function splitStrip(){
  const p=payData();if(!p.sales)return '';
  const rows=[['business','Business'],['helpers','Helpers'],['declan','Declan'],['ryan','Ryan']];
  return `<div class="splitrow">${rows.map(([k,l])=>`<div><span>${l}</span><b>${money(p.made[k])}</b><div class="bar"><i style="width:${(p.made[k]/p.sales*100).toFixed(1)}%"></i></div><small>${pct(p.made[k]/p.sales)} of sales</small></div>`).join('')}</div>
  <div class="row" style="margin:10px 0 0"><a class="btn sm" href="#pay" style="padding:4px 10px;font-size:13px">See pay and gas</a></div>`;
}
views.pay=()=>{
  const p=payData(),range=SRANGES.map(([k,l])=>`<button class="sm ${salesRange===k?'':'ghost'}" data-srange="${k}">${l}</button>`).join('');
  const rows=[['business','Business','Kept for gas, gear and growth'],['helpers','Helpers','What you paid helpers on each job'],['declan','Declan','Take-home'],['ryan','Ryan','Take-home']];
  const diff=(a,b)=>{const d=a-b;return Math.abs(d)<1?'<span class="pill good">On target</span>':d>0?`<span class="pill warn">${money(d)} over</span>`:`<span class="pill bad">${money(-d)} short</span>`};
  const table=`<div class="tbl"><table><tr><th>Who</th><th class="n">Made</th><th class="n">Should make</th><th>Compared to your rule</th></tr>
    ${rows.map(([k,l,d])=>`<tr><td><b>${l}</b><div class="score">${d}</div></td><td class="n">${money(p.made[k])}</td><td class="n">${money(p.should[k])}</td><td>${k==='helpers'?'<span class="pill">Paid per job</span>':diff(p.made[k],p.should[k])}</td></tr>`).join('')}
    <tr><td><b>Total sales</b></td><td class="n"><b>${money(p.sales)}</b></td><td class="n"><b>${money(p.sales)}</b></td><td></td></tr></table></div>
    ${p.unsplit>=1?`<div class="flag"><div><b>${money(p.unsplit)} was never split</b><p>Some finished jobs have money not assigned to anyone. Open those jobs in Sheet and fill in the crew pay split.</p></div></div>`:''}`;
  /* settle up */
  const todo=[];
  p.owed.forEach(g=>todo.push(`<div class="flag"><div><b>Business pays ${WHO[g.by]} ${money(g.amount)}</b><p>Gas for the week of ${fmtDate(g.week)}. ${WHO[g.by]} paid it personally, and work gas comes out of the business.</p><p><button class="sm ghost" data-gasback="${g.id}">Mark paid back</button></p></div></div>`));
  const bizLeft=p.made.business-p.gasBiz-p.owed.reduce((s,g)=>s+(+g.amount||0),0);
  /* square up pay: whoever took more than the rule pays whoever got less */
  const bal=['business','declan','ryan'].map(k=>({k,d:p.made[k]-p.should[k]}));
  const over=bal.filter(x=>x.d>=1).sort((a,b)=>b.d-a.d),under=bal.filter(x=>x.d<=-1).sort((a,b)=>a.d-b.d);
  const moves=[];over.forEach(o=>{under.forEach(u=>{const amt=Math.min(o.d,-u.d);if(amt>=1){moves.push([o.k,u.k,amt]);o.d-=amt;u.d+=amt}})});
  moves.forEach(([f,to,amt])=>todo.push(`<div class="flag ${to==='business'?'bad':''}"><div><b>${WHO[f]} pays ${WHO[to]} ${money(amt)}</b><p>${WHO[f]} took ${money(p.made[f])}, and your rule says ${money(p.should[f])}. ${to==='business'?`This puts the business back at its ${pct(p.cut)} cut.`:`This evens out the 50/50 split.`}</p></div></div>`));
  if(moves.some(m=>m[1]==='business'))todo.push(`<div class="flag"><div><b>Going forward</b><p>Take the business cut out of every job first, pay helpers, then split what is left between Declan and Ryan.</p></div></div>`);
  if(bizLeft<0)todo.push(`<div class="flag bad"><div><b>Gas cost more than the business kept</b><p>The business kept ${money(p.made.business)} and gas was ${money(p.gasAll)}, leaving it ${money(-bizLeft)} in the hole. Raise the business cut or your prices.</p></div></div>`);
  const notPaid=p.gas.filter(g=>g.use==='personal');
  const okList=[];
  if(p.gasBiz)okList.push(`Business card paid ${money(p.gasBiz)} of work gas. That is correct, nothing to pay back.`);
  p.work.filter(g=>g.by!=='business'&&g.back).forEach(g=>okList.push(`${WHO[g.by]} was paid back ${money(g.amount)} for the week of ${fmtDate(g.week)}.`));
  notPaid.forEach(g=>okList.push(`${WHO[g.by]}'s ${money(g.amount)} of personal gas (week of ${fmtDate(g.week)}) is not a business cost. The business should not pay it.`));
  const gasRows=(S.settings.gas||[]).slice().sort((a,b)=>a.week<b.week?1:-1).map(g=>`<tr><td>${fmtDate(g.week)}</td><td class="n">${money(g.amount)}</td><td>${WHO[g.by]}</td><td>${g.use==='personal'?'Personal':'Work'}</td><td>${g.by==='business'||g.use==='personal'?'':g.back?'<span class="pill good">Paid back</span>':'<span class="pill warn">Owed</span>'}</td><td><button class="sm ghost" data-gasdel="${g.id}">Delete</button></td></tr>`).join('');
  const mon=(()=>{const d=new Date(today()+'T12:00');return addDays(today(),-((d.getDay()+6)%7))})();
  return `<h1>Pay and gas</h1><p class="sub">What everyone made, what they should take home under your rule, and who owes who for gas.</p>
  <div class="row">${range}</div>
  <h2>Your rule</h2>
  <div class="card"><div class="row" style="margin:0">Business keeps <input id="bizCut" type="number" min="0" max="100" step="1" value="${Math.round(p.cut*100)}" style="width:70px">% of every job. Helpers get what you paid them. Declan and Ryan split the rest. Declan gets <input id="dShare" type="number" min="0" max="100" step="5" value="${Math.round(p.dsh*100)}" style="width:70px">% of the rest, Ryan gets ${Math.round((1-p.dsh)*100)}%.</div></div>
  ${whatIfCard()}
  <h2>Made vs should make</h2>${p.sales?table:'<div class="empty">No finished jobs in this range.</div>'}
  <h2>Gas this week</h2>
  <div class="card"><div class="row" style="margin:0">
    <label class="score">Week of <input id="gWeek" type="date" value="${mon}"></label>
    <label class="score">Amount $ <input id="gAmt" type="number" min="0" step="1" style="width:100px" placeholder="0"></label>
    <label class="score">Paid by <select id="gBy"><option value="business">Business card</option><option value="declan">Declan</option><option value="ryan">Ryan</option></select></label>
    <label class="score">For <select id="gUse"><option value="work">Work driving</option><option value="personal">Personal</option></select></label>
    <button id="gAdd">Add gas</button></div></div>
  <h2>What should be paid</h2>
  ${todo.length?todo.join(''):'<div class="flag good"><div><b>Nothing is owed right now</b><p>Everyone is square under your rule.</p></div></div>'}
  ${okList.length?`<h2>What should not be paid</h2><div class="card">${okList.map(x=>`<p style="margin:4px 0">${esc(x)}</p>`).join('')}</div>`:''}
  ${gasRows?`<h2>Gas log</h2><div class="tbl"><table><tr><th>Week of</th><th class="n">Amount</th><th>Paid by</th><th>For</th><th></th><th></th></tr>${gasRows}</table></div>`:''}
  <div class="src">Made comes from the crew pay split on each finished job. Gas comes from what you enter here. Work gas is a business cost, so if Declan or Ryan pays it personally, the business pays them back.</div>`;
};
/* ---------- Invest: money and time to put into the business ---------- */
const INVEST_SEED=[
  ['time','Rebook every past customer before May','0 of your 101 past customers have booked a second time. Repeat work is the cheapest money you will ever make.'],
  ['time','Ask for a Google review after every job','You have 7 Google reviews and no review requests logged. Reviews are what new customers check first.'],
  ['time','Take before and after photos on every job','0 finished jobs have photos. Photos feed your posts, ads and quotes.'],
  ['time','Knock the streets left in Areas','44 of your 71 streets have not been knocked yet. Your best towns are Adrian and Tecumseh.'],
  ['time','Get a phone number and email for every customer','22 customers have no phone and none have an email, so they cannot get your text blasts.'],
  ['time','Pitch storefronts and offices for monthly cleanings','1 of 103 customers is commercial. Monthly accounts fill slow weeks.'],
  ['time','Write a job checklist so helpers can run jobs','You averaged 1.5 jobs per work day. More crews is how you get to $100K.'],
  ['money','Door hangers and yard signs','Every finished job advertises to the neighbors.'],
  ['money','Water-fed pole system','Faster, safer exterior and second-story work without ladders.'],
  ['money','Gear for gutters and screens','Add-ons raise your average job from $219 toward your $275 goal.'],
  ['money','Local ads for the May launch','A small budget aimed at Adrian and Tecumseh while the schedule fills.']
];
function invList(){if(!S.settings.invest){S.settings.invest=INVEST_SEED.map(([k,t,w])=>({id:uid(),kind:k,title:t,why:w,cost:'',status:'idea',suggested:true}));save()}return S.settings.invest}
views.invest=()=>{
  const L=invList();
  const tot=k=>L.filter(x=>x.kind===k&&x.status!=='done'&&x.status!=='skip').reduce((s,x)=>s+(+x.cost||0),0);
  const sect=(k,head,unit)=>{const xs=L.filter(x=>x.kind===k);return `<h2>${head}</h2>${xs.length?`<div class="tbl"><table><tr><th>Investment</th><th class="n">${unit}</th><th>Status</th><th></th></tr>
    ${xs.map(x=>`<tr><td><input class="cell" data-inv="${x.id}" data-f="title" value="${esc(x.title)}" style="width:100%;font-weight:600"><div class="score" style="padding:0 6px">${esc(x.why||'')}</div></td>
    <td class="n"><input class="cell" data-inv="${x.id}" data-f="cost" type="number" min="0" value="${esc(x.cost)}" placeholder="Add" style="width:90px;text-align:right"></td>
    <td><select class="cell" data-inv="${x.id}" data-f="status">${[['idea','Idea'],['plan','Planned'],['doing','Doing'],['done','Done'],['skip','Skip']].map(([v,l])=>`<option value="${v}" ${x.status===v?'selected':''}>${l}</option>`).join('')}</select></td>
    <td><button class="sm ghost" data-invdel="${x.id}">Delete</button></td></tr>`).join('')}</table></div>`:'<div class="empty">Nothing here yet.</div>'}`};
  return `<h1>Invest</h1><p class="sub">Where to put money and time into Kleer Window. Fill in a cost or hours, set the status, and add your own.</p>
  <div class="kpis">${kpi(money(tot('money')),'Money planned')}${kpi((tot('time')||0)+' hrs a week','Time planned')}${kpi(L.filter(x=>x.status==='doing').length,'Doing now')}${kpi(L.filter(x=>x.status==='done').length,'Done')}</div>
  <div class="card" style="margin-top:12px"><div class="row" style="margin:0"><select id="invKind"><option value="money">Money</option><option value="time">Time</option></select>
  <input id="invTitle" placeholder="What to invest in" style="flex:1;min-width:200px"><input id="invWhy" placeholder="Why (optional)" style="flex:1;min-width:200px"><button id="invAdd">Add</button></div></div>
  ${sect('money','Money','Cost $')}${sect('time','Time','Hrs a week')}
  <div class="src">The starting list is built from your CRM: customers, jobs, reviews, photos and streets. Delete anything that does not fit.</div>`;
};
document.addEventListener('click',e=>{
  const t=e.target.closest('#gAdd,[data-gasback],[data-gasdel],#invAdd,[data-invdel]');if(!t||!S)return;
  if(t.id==='gAdd'){const a=+$('#gAmt').value;if(!(a>0)){$('#gAmt').focus();return}
    S.settings.gas=(S.settings.gas||[]).concat({id:uid(),week:$('#gWeek').value||today(),amount:a,by:$('#gBy').value,use:$('#gUse').value,back:false});save();return render()}
  if(t.dataset.gasback){S.settings.gas=S.settings.gas.map(g=>g.id===t.dataset.gasback?{...g,back:true}:g);save();return render()}
  if(t.dataset.gasdel){if(!confirm('Delete this gas entry?'))return;S.settings.gas=S.settings.gas.filter(g=>g.id!==t.dataset.gasdel);save();return render()}
  if(t.id==='invAdd'){const ti=$('#invTitle').value.trim();if(!ti)return $('#invTitle').focus();S.settings.invest=invList().concat({id:uid(),kind:$('#invKind').value,title:ti,why:$('#invWhy').value.trim(),cost:'',status:'idea'});save();return render()}
  if(t.dataset.invdel){if(!confirm('Delete this investment?'))return;S.settings.invest=invList().filter(x=>x.id!==t.dataset.invdel);save();return render()}
});
document.addEventListener('change',e=>{
  const el=e.target;if(!S)return;
  if(el.dataset&&el.dataset.inv){e.stopPropagation();S.settings.invest=invList().map(x=>x.id===el.dataset.inv?{...x,[el.dataset.f]:el.dataset.f==='cost'?(el.value===''?'':Math.max(0,+el.value)):el.value}:x);save();return render()}
  if(el.id==='bizCut'){S.settings.targets=Object.assign({},S.settings.targets,{businessCut:Math.min(100,Math.max(0,+el.value||0))/100});save();return render()}
  if(el.id==='dShare'){S.settings.split=Object.assign({},S.settings.split,{declan:Math.min(100,Math.max(0,+el.value||0))/100});save();return render()}
},true);
/* ---------- What if: split a made-up sales number by your rule ---------- */
function whatIfOut(){
  const w=S.settings.whatIf||{},sales=+w.sales||0,hp=(+w.helpers||0)/100;
  const cut=+S.settings.targets.businessCut||0,dsh=S.settings.split?+S.settings.split.declan:0.5;
  const biz=sales*cut,help=sales*hp,rest=Math.max(0,sales-biz-help);
  const out=[['Business',biz],['Helpers',help],['Declan',rest*dsh],['Ryan',rest*(1-dsh)]];
  return `<div class="kpis">${out.map(([l,v])=>kpi(money(v),`${l}, ${sales?pct(v/sales):'0%'}`)).join('')}</div>
  <p class="score" style="margin:10px 0 0">Over a 26-week season (May to October), that is about <b>${money(rest*dsh/26)}</b> a week for Declan, <b>${money(rest*(1-dsh)/26)}</b> for Ryan, and <b>${money(help/26)}</b> a week for all helpers together.</p>`;
}
function whatIfCard(){
  const p=payData();
  if(!S.settings.whatIf){S.settings.whatIf={sales:250000,helpers:p.sales?Math.round(p.made.helpers/p.sales*100):0}}
  const w=S.settings.whatIf;
  return `<h2>What if</h2><div class="card"><div class="row">
    <label class="score">If we make $ <input id="wiSales" type="number" min="0" step="1000" value="${esc(w.sales)}" style="width:140px"></label>
    <label class="score">and helpers get <input id="wiHelp" type="number" min="0" max="100" step="1" value="${esc(w.helpers)}" style="width:70px">% of sales</label></div>
    <div id="wiOut">${whatIfOut()}</div>
    <div class="src">Uses your rule above: business ${pct(+S.settings.targets.businessCut||0)}, then Declan and Ryan split what is left after helpers. Helpers got ${p.sales?pct(p.made.helpers/p.sales):'0%'} of sales in the range picked above.</div></div>`;
}
document.addEventListener('input',e=>{
  if(!S||(e.target.id!=='wiSales'&&e.target.id!=='wiHelp'))return;
  S.settings.whatIf=Object.assign({},S.settings.whatIf,{[e.target.id==='wiSales'?'sales':'helpers']:Math.max(0,+e.target.value||0)});
  save();const o=$('#wiOut');if(o)o.innerHTML=whatIfOut();
});
/* ---------- Team: employees, contact info and what they do ---------- */
function teamList(){if(!S.settings.team){S.settings.team=[{id:uid(),name:'Ryan Mossburg',nick:'Mos',role:'Partner, crew lead',phone:'',email:'',pay:'50% of profit',start:'',status:'active',notes:''}];save()}return S.settings.team}
function teamDialog(id){
  const L=teamList(),m=id?L.find(x=>x.id===id):{name:'',nick:'',role:'',phone:'',email:'',pay:'',start:'',status:'active',notes:''};
  openDlg(`<h1 style="font-size:20px">${id?'Edit '+esc(m.name||'employee'):'Add an employee'}</h1>
    <div class="grid2">${field('name','Full name',m.name)}${field('nick','Goes by',m.nick)}</div>
    ${field('role','Their job (window cleaner, crew lead, sales, social media)',m.role)}
    <div class="grid2">${field('phone','Phone',m.phone,'tel')}${field('email','Email',m.email,'email')}</div>
    <div class="grid2">${field('pay','Pay (per hour, per job, or share)',m.pay)}${field('start','Start date',m.start,'date')}</div>
    <label>Status<select name="status"><option value="active" ${m.status!=='inactive'?'selected':''}>Active</option><option value="inactive" ${m.status==='inactive'?'selected':''}>Not working right now</option></select></label>
    <label>Notes<textarea name="notes" rows="2">${esc(m.notes)}</textarea></label>
    ${id?`<label style="flex-direction:row;display:flex;gap:8px;align-items:center"><input type="checkbox" name="remove"> Remove this person from the team</label>`:''}`,
  v=>{const rec={name:(v.name||'').trim(),nick:(v.nick||'').trim(),role:(v.role||'').trim(),phone:(v.phone||'').trim(),email:(v.email||'').trim(),pay:(v.pay||'').trim(),start:v.start||'',status:v.status,notes:v.notes||''};
    if(id&&v.remove)S.settings.team=L.filter(x=>x.id!==id);
    else if(id)S.settings.team=L.map(x=>x.id===id?{...x,...rec}:x);
    else if(rec.name)S.settings.team=L.concat({id:uid(),...rec});});
}
views.team=()=>{
  const L=teamList(),act=L.filter(x=>x.status!=='inactive'),off=L.filter(x=>x.status==='inactive');
  const card=m=>`<div class="card tcard"><div class="row" style="justify-content:space-between;margin:0 0 6px"><div><b style="font-size:17px">${esc(m.name||'No name')}</b>${m.nick?` <span class="score">"${esc(m.nick)}"</span>`:''}<div class="score">${esc(m.role||'No job listed yet')}</div></div><button class="sm ghost" data-team="${m.id}">Edit</button></div>
    <div class="tinfo">${m.phone?`<a href="tel:${esc(m.phone.replace(/[^\d+]/g,''))}">${esc(m.phone)}</a>`:'<span class="score">No phone</span>'}${m.email?`<a href="mailto:${esc(m.email)}">${esc(m.email)}</a>`:'<span class="score">No email</span>'}
    ${m.pay?`<span>Pay: ${esc(m.pay)}</span>`:''}${m.start?`<span>Since ${fmtDate(m.start)}</span>`:''}</div>${m.notes?`<p class="score" style="margin:8px 0 0">${esc(m.notes)}</p>`:''}</div>`;
  return `<h1>Team</h1><p class="sub">Everyone who works for Kleer Window, how to reach them, and what they do.</p>
  <div class="row"><button id="teamAdd">Add an employee</button><span class="score">${act.length} active${off.length?`, ${off.length} not working right now`:''}</span></div>
  <div class="tgrid">${act.map(card).join('')||'<div class="empty">No one on the team yet.</div>'}</div>
  ${off.length?`<h2>Not working right now</h2><div class="tgrid">${off.map(card).join('')}</div>`:''}`;
};
document.addEventListener('click',e=>{const t=e.target.closest('#teamAdd,[data-team]');if(!t||!S||t.closest('dialog'))return;teamDialog(t.dataset.team||null)});
views.menu=()=>{
  const st=stats(),t=today();
  const due=S.activities.filter(a=>a.kind==='task'&&!a.done&&a.due&&a.due<=t).length;
  const goalsHit=goalData().G.filter(x=>x[4]>=1).length;
  const open=S.jobs.filter(j=>j.status==='request'||j.status==='quote');
  const d=new Date(t+'T12:00'),mon=addDays(t,-((d.getDay()+6)%7)),sun=addDays(mon,7);
  const week=S.jobs.filter(j=>j.status==='scheduled'&&j.date>=mon&&j.date<sun).length;
  const left=S.streets.filter(s=>!s.hit).length;
  const g=S.accounts.find(a=>/google/i.test(a.platform));
  const sub={
    home:due?`${due} follow-up${due>1?'s':''} due`:'Nothing due today',
    goals:`${goalsHit} of 20 goals hit`,
    pipeline:open.length?`${open.length} open, ${money(open.reduce((s,j)=>s+(+j.amount||0),0))}`:'No open requests or quotes',
    schedule:week?`${week} job${week===1?'':'s'} this week`:(n=>n?`Next job ${fmtDate(n.date)}`:'Nothing booked')(comingUp()[0]),
    customers:`${S.customers.length} customers`,
    sheet:`${S.customers.length} customers, ${S.jobs.length} jobs`,
    areas:`${left} street${left===1?'':'s'} left to knock`,
    improve:`Average job ${money(st.avg)}`,
    social:`${g?+g.reviews||0:0} Google reviews`,
    blast:(()=>{const b=curBlast(false);return b?(b.status==='queued'||b.status==='sending'?'Sending now':'Draft in progress'):'Text every customer at once'})(),
    pay:(()=>{const p=payData();const o=p.owed.reduce((a,g)=>a+(+g.amount||0),0);return o?`Business owes ${money(o)} for gas`:`Business kept ${money(p.made.business)}`})(),
    invest:(()=>{const L=S.settings.invest;return L?`${L.filter(x=>x.status==='doing').length} in progress, ${L.filter(x=>x.status==='idea'||x.status==='plan').length} to do`:'Money and time to put in'})(),
    team:(()=>{const L=S.settings.team;const n=L?L.filter(x=>x.status!=='inactive').length:1;return `${n} on the team`})(),
    settings:'Backup, export, targets'
  };
  return `<h1>Kleer CRM</h1><p class="sub">Pick where you want to go. Tap Kleer CRM at the top to come back here.</p>
  ${salesCard()}<div class="tiles">${SECTIONS.map(([k,l])=>`<a class="tile" href="#${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg><b>${l}</b><span>${esc(sub[k])}</span></a>`).join('')}</div>`;
};
views.signin=()=>`<div class="card" style="max-width:420px;margin:60px auto"><h1>Sign in</h1><p class="sub">Sign in with the Kleer CRM username and your password.</p>
  <form id="signinPw" style="display:grid;gap:10px"><input id="user" type="email" placeholder="Username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required>
  <input type="password" id="pass" placeholder="Password" autocomplete="current-password" required><button>Sign in</button></form><p class="score" id="signinPwMsg"></p>
  <details style="margin-top:14px"><summary class="score">Or get a sign-in link by email</summary>
  <form id="signin" class="row" style="margin-top:8px"><input type="email" id="email" placeholder="you@gmail.com" required style="flex:1"><button>Email me a link</button></form><p class="score" id="signinMsg"></p></details></div>`;
views.loading=()=>`<div class="empty" style="margin-top:60px">${loadError?esc('Could not load: '+loadError):'Loading your customers...'}</div>`;
function render(){
  const here=$('#here');
  if(!token||!S){$('#view').innerHTML=token?views.loading():views.signin();here.textContent='';return}
  const r=(location.hash.slice(1)||'menu');const v=views[r]&&!['signin','loading'].includes(r)?r:'menu';
  const sec=SECTIONS.find(x=>x[0]===v);here.textContent=sec?sec[1]:'';
  window.scrollTo(0,0);
  $('#view').innerHTML=views[v]();
  const sort=$('#sort');if(sort)sort.value=custSort;
}
window.addEventListener('hashchange',render);
document.addEventListener('click',e=>{
  if(e.target.closest('a.maplink'))return;
  const t=e.target.closest('#blWrite,#blSend,#blUnlock,[data-choose],[data-job],[data-taskdone],[data-remind],[data-week],#newReq,[data-newon],[data-sheet],[data-delrow],#addRow,#doPaste,[data-cust],[data-filter],[data-street],[data-acct],[data-copy],[data-asked],#addCust,#addStreet,#addPost,#exp,#expCsv,#signout');
  if(!t||t.closest('dialog'))return;
  if(t.dataset.job)return jobDialog(null,t.dataset.job);
  if(t.id==='blWrite'){generateBlast();return}
  if(t.id==='blSend'){const b=curBlast(true);const go=blastAudience(b).filter(r=>!(b.excluded||[]).includes(r.phone));if(!go.length||!String(b.message||'').trim())return;
    confirmSend(go.length,()=>{b.recipients=go;b.status='queued';b.queuedAt=Date.now();delete b.notice;save();render()});return}
  if(t.dataset.choose!==undefined){const b=curBlast(true);const k=+t.dataset.choose;b.chosen=k;b.message=(b.options||[])[k]||'';save();return render()}
  if(t.id==='blUnlock'){const b=curBlast(false);if(b){b.status='draft';delete b.recipients;save()}return render()}
  if(t.dataset.taskdone){const a=S.activities.find(x=>x.id===t.dataset.taskdone);if(a){a.done=true;save();render()}return}
  if(t.dataset.remind){const j=S.jobs.find(x=>x.id===t.dataset.remind),c=S.customers.find(x=>x.id===j.cid)||{};navigator.clipboard.writeText(`Hi ${(c.name||'there').split(/\s|&/)[0]}, a friendly reminder from Kleer Window: the invoice for your ${fmtDate(j.date)} cleaning is ${money(j.amount)}. Thank you for choosing us!`);t.textContent='Copied';return}
  if(t.dataset.week){weekOff=t.dataset.week==='0'?0:weekOff+(+t.dataset.week);return render()}
  if(t.id==='newReq')return jobDialog(null,null,{status:'request'});
  if(t.dataset.newon)return jobDialog(null,null,{status:'scheduled',date:t.dataset.newon});
  if(t.dataset.sheet){sheetMode=t.dataset.sheet;return render()}
  if(t.dataset.delrow){const id=t.dataset.delrow;
    if(sheetMode==='customers'){const n=S.jobs.filter(j=>j.cid===id).length;const c=S.customers.find(x=>x.id===id);if(!confirm(`Delete ${c.name||c.address||'this customer'}${n?` and their ${n} job${n>1?'s':''}`:''}? This cannot be undone.`))return;S.customers=S.customers.filter(x=>x.id!==id);S.jobs=S.jobs.filter(j=>j.cid!==id);S.activities=S.activities.filter(a=>a.cid!==id)}
    else{if(!confirm('Delete this job? This cannot be undone.'))return;S.jobs=S.jobs.filter(x=>x.id!==id)}
    save();return render()}
  if(t.id==='addRow'){sheetQ='';
    if(sheetMode==='customers')S.customers.unshift({id:uid(),name:'',phone:'',email:'',address:'',town:'',type:'residential',source:'',notes:'',reviewAsked:'',reviewLeft:false,created:today()});
    else S.jobs.unshift({id:uid(),cid:'',ref:'',src:'',date:today(),status:'scheduled',amount:0,business:0,declan:0,ryan:0,other:0,pkg:'',photos:false,posted:false,notes:''});
    save();render();if(sheetMode==='customers'){const f=document.querySelector('.sheet .cell');if(f){const sc=document.querySelector('.sheet table tr:nth-child(2) .cell');(sc||f).focus()}}return}
  if(t.id==='doPaste'){const r=pasteCustomers($('#paste').value);$('#paste').value='';render();$('#pasteMsg').textContent=`Added ${r.added}. Skipped ${r.skipped} already in the CRM.`;return}
  if(t.dataset.cust)return custDialog(t.dataset.cust);
  if(t.dataset.filter){custFilter=t.dataset.filter;return render()}
  if(t.dataset.street){const s=S.streets.find(x=>x.id===t.dataset.street);s.hit=!s.hit;save();return render()}
  if(t.dataset.acct)return acctDialog(t.dataset.acct);
  if(t.dataset.copy){const c=S.customers.find(x=>x.id===t.dataset.copy);const txt=$('#tpl').innerHTML.replace(/&amp;/g,'&').replace('{name}',(c.name||'there').split(/\s|&/)[0]).replace('{link}',S.settings.reviewLink||'[your review link]');navigator.clipboard.writeText(txt);t.textContent='Copied';return}
  if(t.dataset.asked){S.customers.find(x=>x.id===t.dataset.asked).reviewAsked=today();save();return render()}
  if(t.id==='addCust')return custDialog();
  if(t.id==='addPost')return postDialog();
  if(t.id==='addStreet'){const town=$('#newTown').value.trim(),street=$('#newStreet').value.trim();if(town&&street){S.streets.push({id:uid(),town,street,hit:false});save();render()}return}
  if(t.id==='exp')return download(`kleer-crm-backup-${today()}.json`,JSON.stringify(S,null,1),'application/json');
  if(t.id==='expCsv'){const st=stats();const rows=[['name','phone','email','address','town','jobs','spent','last_clean','rebook_due']].concat(st.custs.map(c=>[c.name,c.phone,c.email,c.address,c.town,c.count,c.spent,c.last,c.due]));return download(`kleer-customers-${today()}.csv`,rows.map(r=>r.map(x=>`"${String(x??'').replace(/"/g,'""')}"`).join(',')).join('\n'),'text/csv')}
  if(t.id==='signout')return signOut();
});
document.addEventListener('input',e=>{
  if(e.target.id==='sheetQ'){sheetQ=e.target.value;const pos=e.target.selectionStart;render();const q=$('#sheetQ');q.focus();q.setSelectionRange(pos,pos)}
  if(e.target.id==='q'){custQ=e.target.value;const pos=e.target.selectionStart;render();const q=$('#q');q.focus();q.setSelectionRange(pos,pos)}
  if(e.target.id==='reviewLink'){S.settings.reviewLink=e.target.value.trim();save()}
  if(e.target.dataset.target){S.settings.targets[e.target.dataset.target]=(+e.target.value||0)/(+e.target.dataset.mult);save()}
  if(e.target.dataset.glog&&e.target.type==='number'){S.settings.goalLog=Object.assign({},S.settings.goalLog,{[e.target.dataset.glog]:Math.max(0,+e.target.value||0)});save()}
  if(e.target.id==='blBrief'){const b=curBlast(true);b.brief=e.target.value;save();const w=$('#blWrite');if(w)w.disabled=!e.target.value.trim()}
  if(e.target.id==='blMsg'){const b=curBlast(true);b.message=e.target.value;b.chosen=(b.options||[]).indexOf(e.target.value);save();const go=blastAudience(b).filter(r=>!(b.excluded||[]).includes(r.phone));$('#blPrev').innerHTML=blastPreview(b,go);const sb=$('#blSend');if(sb)sb.disabled=!e.target.value.trim()||!go.length}
  if(e.target.id==='rebook'){S.settings.rebookMonths=Math.max(1,+e.target.value||12);save()}
});
document.addEventListener('change',e=>{
  if(e.target.classList.contains('cell'))return sheetEdit(e.target);
  if(e.target.dataset.glog&&e.target.type==='checkbox'){S.settings.goalLog=Object.assign({},S.settings.goalLog,{[e.target.dataset.glog]:e.target.checked});save();return render()}
  if(e.target.dataset.glog&&e.target.type==='number')return render();
  if(e.target.id==='blAud'){const b=curBlast(true);b.audience=e.target.value;b.excluded=[];save();return render()}
  if(e.target.id==='blTown'){const b=curBlast(true);b.town=e.target.value;b.excluded=[];save();return render()}
  if(e.target.dataset.blx){const b=curBlast(true);const x=new Set(b.excluded||[]);e.target.checked?x.delete(e.target.dataset.blx):x.add(e.target.dataset.blx);b.excluded=[...x];save();return render()}
  if(e.target.id==='seasonStart'&&e.target.value){S.settings.seasonStart=e.target.value;save();return render()}
  if(e.target.id==='sort'){custSort=e.target.value;render()}
  if(e.target.id==='imp'&&e.target.files[0]){e.target.files[0].text().then(t=>{const d=JSON.parse(t);if(d.customers&&d.jobs){if(!confirm('Replace every customer, job and street with this backup? Mos will see the change too.'))return;['customers','jobs','streets','posts','accounts'].forEach(k=>S[k]=d[k]||[]);save();render()}else alert('That file is not a Kleer CRM backup.')})}
});
document.addEventListener('submit',e=>{
  if(e.target.id==='signinPw'){e.preventDefault();
    const msg=$('#signinPwMsg'),btn=e.target.querySelector('button');msg.textContent='Signing in...';btn.disabled=true;
    api({type:'crm_password',username:$('#user').value.trim(),password:$('#pass').value}).then(r=>{
      if(r.ok&&r.token){localStorage.setItem(TK,r.token);location.hash='#menu';location.reload();return}
      msg.textContent=r.error||'Could not sign in.';btn.disabled=false;$('#pass').value='';$('#pass').focus();
    }).catch(()=>{msg.textContent='Could not reach the server. Try again.';btn.disabled=false});
    return}
  if(e.target.id!=='signin')return;e.preventDefault();
  const msg=$('#signinMsg');msg.textContent='Sending...';
  api({type:'crm_login',email:$('#email').value.trim()}).then(r=>{msg.textContent=r.ok?'If that email has access, the link is on its way.':(r.error||'Could not send.')}).catch(()=>{msg.textContent='Could not reach the server. Try again.'});
});
document.addEventListener('dragstart',e=>{const c=e.target.closest&&e.target.closest('.jcard[draggable]');if(c){e.dataTransfer.setData('text/plain',c.dataset.job);c.classList.add('dragging')}});
document.addEventListener('dragover',e=>{const col=e.target.closest&&e.target.closest('.col');if(col){e.preventDefault();col.classList.add('over')}});
document.addEventListener('dragleave',e=>{const col=e.target.closest&&e.target.closest('.col');if(col)col.classList.remove('over')});
document.addEventListener('drop',e=>{const col=e.target.closest&&e.target.closest('.col');if(!col)return;e.preventDefault();const j=S.jobs.find(x=>x.id===e.dataTransfer.getData('text/plain'));if(j&&j.status!==col.dataset.stage){applyStatus(j,col.dataset.stage);save()}render()});
function download(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
(async function boot(){
  const m=location.hash.match(/^#t=([\w.-]+)/);
  if(m){token=m[1];localStorage.setItem(TK,token);history.replaceState(null,'',location.pathname+'#menu')}
  if(!token)return render();
  try{const c=JSON.parse(localStorage.getItem(CK));if(c&&c.customers){S=c;S.activities=S.activities||[];snapshot();}}catch(e){}
  render();
  await load();render();
  if(pending.length)flush();
  const refresh=()=>{if(document.visibilityState==='visible'&&token&&!pending.length&&!pendingSettings&&!flushing&&!$('#dlg').open&&!(document.activeElement&&document.activeElement.closest&&document.activeElement.closest('#view input,#view textarea,#view select')))load().then(render)};
  document.addEventListener('visibilitychange',refresh);setInterval(refresh,120000);
  setInterval(()=>{const b=S&&curBlast(false);if(location.hash==='#blast'&&b&&(b.status==='queued'||b.status==='sending'))refresh()},8000);
})();
})();
