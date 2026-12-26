import {initializeApp,getAuth,initializeAuth,browserLocalPersistence,inMemoryPersistence,signInAnonymously,onAuthStateChanged,initializeFirestore,persistentLocalCache,persistentMultipleTabManager,doc,collection,query,where,onSnapshot,setDoc,updateDoc,deleteDoc,getDocs,writeBatch,arrayUnion,arrayRemove,deleteField,serverTimestamp} from './fb.js';
import {firebaseConfig} from './config.js';
import {startAwake,awakeState} from './awake.js';

/* ---------- helpers ---------- */
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-4);
const p2=n=>String(n).padStart(2,'0');
const todayStr=()=>{const d=new Date();return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())};
const toDate=s=>{const a=s.split('-').map(Number);return new Date(a[0],a[1]-1,a[2])};
const fmtDay=s=>toDate(s).toLocaleDateString('tr-TR',{day:'numeric',month:'long',weekday:'long'});
const fmtDayY=s=>toDate(s).toLocaleDateString('tr-TR',{day:'numeric',month:'long',year:'numeric',weekday:'long'});
const hm=t=>new Date(t).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'});
const sg=n=>n>0?'+'+n:n<0?'−'+Math.abs(n):'0';
const cls=v=>v>0?'p':v<0?'n':'z';
const LS={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}},del(k){try{localStorage.removeItem(k)}catch(e){}}};
const DEF=['Burcu','Değer / Mehmet','Ender','Gökhan','Hasip','Melih','Namık','Tufan','Kubilay'];
const defPlayers=()=>DEF.map((n,i)=>({id:'p'+(i+1),name:n}));

/* ---------- state ---------- */
const S={players:[],carry:{},carryYear:new Date().getFullYear(),lastBackup:null,yedek:{},days:[]};
const yr=d=>d?+d.date.slice(0,4):new Date().getFullYear();
let rubs={},trash={},hk=false,pres={},db=null,masa=null,unsubR=null,listening=false,ready=false,pending=false,installEv=null;
const clientId=LS.get('bric.cid')||(()=>{const c=uid();LS.set('bric.cid',c);return c})();
const me={get id(){return LS.get('bric.me')||''},set id(v){LS.set('bric.me',v)}};
const ui={tab:'oyun',typed:'',viewDay:null,sh:null,scroll:false,rub:LS.get('bric.rub')};

const col=n=>collection(db,'masalar',masa,n);
const RUB=id=>doc(db,'masalar',masa,'rubbers',id);
const AYAR=()=>doc(db,'masalar',masa,'ayar','genel');
const W=p=>p.catch(e=>{console.error(e);toast('Kaydedilemedi: '+(e.code||e.message))});

/* ---------- lookups ---------- */
const days=()=>S.days;
const pn=id=>{const p=S.players.find(x=>x.id===id);return p?p.name:'?'};
const who=id=>{if(!id)return '';const p=S.players.find(x=>x.id===id);return p?p.name:''};
const pairTxt=ids=>ids.map(pn).join(' – ');
function curDay(){return S.days[S.days.length-1]||null}
function curRub(){const d=curDay();return d&&d.rubbers.find(r=>r.id===ui.rub&&!r.fin)||null}
function vDay(){return S.days.find(x=>x.id===ui.viewDay)||curDay()}
function findRub(id){for(const d of S.days){const r=d.rubbers.find(x=>x.id===id);if(r)return{d,r}}return{}}
const used=pid=>S.days.some(d=>d.rubbers.some(r=>r.L.indexOf(pid)>=0||r.R.indexOf(pid)>=0));
const sortE=es=>(es||[]).slice().sort((a,b)=>(a.t-b.t)||(a.id<b.id?-1:1));
const lastE=r=>{const es=sortE(r.entries);return es[es.length-1]||null};
function rebuild(){
  const by={};
  Object.values(rubs).forEach(r=>{(by[r.date]=by[r.date]||[]).push(r)});
  S.days=Object.keys(by).sort().map(d=>({id:d,date:d,rubbers:by[d].sort((a,b)=>((a.c||0)-(b.c||0))||(a.id<b.id?-1:1))}));
}

/* ---------- scoring ---------- */
function analyze(r){
  const tot=[0,0],games=[0,0],ust=[[],[]],alt=[[[],[]]],gw=[];
  let below=[0,0],g=0,done=false,winner=-1;
  for(const e of sortE(r.entries)){
    const s=e.s;tot[s]+=e.p;
    if(!e.alt){ust[s].push(e);continue}
    alt[g][s].push(e);
    if(done)continue;
    below[s]+=e.p;
    if(below[s]>=100){
      games[s]++;gw.push(s);
      if(games[s]===2){done=true;winner=s}
      else{g++;alt.push([[],[]]);below=[0,0]}
    }
  }
  return {tot,games,ust,alt,gw,below,done,winner,diff:tot[0]-tot[1]};
}
function dayTable(day){
  const cell={},tot={};let open=0;
  S.players.forEach(p=>tot[p.id]=0);
  if(day)day.rubbers.forEach((r,i)=>{
    if(!r.fin){open++;return}
    const d=analyze(r).diff;
    const put=(a,b,v)=>{const k=a+'|'+b;const c=cell[k]||(cell[k]={sum:0,list:[]});c.sum+=v;c.list.push({no:i+1,v})};
    [[r.L,d],[r.R,-d]].forEach(([pr,v])=>{put(pr[0],pr[1],v);put(pr[1],pr[0],v);tot[pr[0]]=(tot[pr[0]]||0)+v;tot[pr[1]]=(tot[pr[1]]||0)+v});
  });
  return {cell,tot,open};
}
function genel(day){
  const prev={},gen={},y=yr(day);
  S.players.forEach(p=>prev[p.id]=y===S.carryYear?(Number(S.carry[p.id])||0):0);
  const ds=days(),idx=day?ds.indexOf(day):ds.length;
  for(let i=0;i<idx;i++){if(yr(ds[i])!==y)continue;const t=dayTable(ds[i]).tot;for(const k in t)if(k in prev)prev[k]+=t[k]}
  const T=dayTable(day);
  S.players.forEach(p=>gen[p.id]=prev[p.id]+(T.tot[p.id]||0));
  return {prev,gen};
}

/* ---------- views ---------- */
function zn(n,extra){return `<span class="zn"><i class="${n>0?'on':''}"></i><i class="${n>1?'on':''}"></i>${extra||''}</span>`}
function padHTML(r,edit){
  const a=analyze(r),le=lastE(r),last=edit&&le?le.id:null;
  const side=s=>{
    const pair=s?r.R:r.L,gz=a.games[s];
    const tag=a.winner===s?'<b class="w">Kazandı</b>':(gz>0&&!a.done?'<b>Zonlu</b>':'');
    const cur=a.done?'':`<div class="bl"><span>Alt ${a.below[s]}</span><span class="pr"><i style="width:${Math.min(100,a.below[s])}%"></i></span><span>100</span></div>`;
    return `<div class="sh s${s}"><div class="nm">${pair.map(id=>`<span>${esc(pn(id))}</span>`).join('')}</div><div class="tot">${a.tot[s]}</div>${zn(gz,tag)}${cur}</div>`;
  };
  const ent=e=>edit?`<button class="e${e.id===last?' last':''}" data-act="edit" data-id="${esc(e.id)}" aria-label="${e.p}, düzelt">${e.p}</button>`:`<div class="e">${e.p}</div>`;
  const cl=l=>`<div class="c">${l.map(ent).join('')}</div>`;
  const alt=a.alt.map((gm,i)=>{
    const w=a.gw[i];
    const sep=w===undefined?'':`<div class="gl"><span>${i+1}. zon · ${esc(pairTxt(w?r.R:r.L))}</span></div>`;
    return `<div class="gm">${cl(gm[0])}${cl(gm[1])}</div>${sep}`;
  }).join('');
  return `<div class="pad"><div class="ph">${side(0)}${side(1)}</div><div class="cross"><div class="ust">${cl(a.ust[0])}${cl(a.ust[1])}</div><div class="bar"></div>${alt}</div></div>`;
}
function keypad(r){
  const k=['7','8','9','⌫','4','5','6','00','1','2','3','0'];
  const le=lastE(r);
  const lb=le?`Son: ${le.p} ${le.alt?'alta':'üste'}${who(le.by)?' · '+esc(who(le.by)):''} · ${hm(le.t)}`:'';
  return `<div class="kp"><div class="disp"><button class="ghost2" data-act="undo" ${le?'':'disabled'}>Geri al</button><span class="lastby">${lb}</span><output id="num">0</output></div>
  <div class="keys">${k.map(x=>`<button class="k" data-key="${x}" aria-label="${x==='⌫'?'Son rakamı sil':x}">${x}</button>`).join('')}</div>
  <div class="sub">${[0,1].map(s=>`<div class="grp"><button class="add alt" data-act="add" data-s="${s}" data-alt="1" aria-label="${esc(pairTxt(s?r.R:r.L))} alta">Alta</button><button class="add ust" data-act="add" data-s="${s}" data-alt="0" aria-label="${esc(pairTxt(s?r.R:r.L))} üste">Üste</button></div>`).join('')}</div></div>`;
}
function liveLine(){
  const now=Date.now(),names=[];
  Object.entries(pres).forEach(([cid,p])=>{
    const at=p.at&&p.at.toMillis?p.at.toMillis():(cid===clientId?now:0);
    if(now-at<5*60e3){const n=who(p.who);if(n&&names.indexOf(n)<0)names.push(n)}
  });
  const d=curDay();
  return (d?fmtDay(d.date)+' · ':'')+(names.length?'Açık: '+names.join(', '):'Canlı');
}
function viewOyun(){
  const day=curDay();
  const act=day?day.rubbers.filter(r=>!r.fin):[];
  let r=curRub();
  if(!r&&act.length){r=act[act.length-1];ui.rub=r.id;LS.set('bric.rub',r.id)}
  if(!r)return emptyOyun(day);
  const a=analyze(r),no=day.rubbers.indexOf(r)+1;
  const chips=act.length>1?act.map(x=>`<button class="chip${x===r?' on':''}" data-act="pick" data-id="${esc(x.id)}">Oyun ${day.rubbers.indexOf(x)+1}</button>`).join(''):'';
  const done=a.done?`<div class="done"><p><b>${esc(pairTxt(a.winner?r.R:r.L))}</b> oyunu aldı (${a.games[a.winner]}–${a.games[1-a.winner]}). Prim varsa üste yazın, sonra bitirin.</p><button class="big" data-act="finish">Bitir</button></div>`:'';
  return `<div class="rbar"><div class="rt"><b>Oyun ${no}</b><small>Sayfa ${Math.ceil(no/12)}</small></div><div class="rch">${chips}</div><button class="ghost" data-act="new">+ Yeni</button><button class="ghost dots" data-act="menu" aria-label="Oyun menüsü">⋯</button></div>
  <div class="live" id="live">${esc(liveLine())}</div>
  <div class="padwrap">${padHTML(r,true)}</div>${done}${keypad(r)}`;
}
function emptyOyun(day){
  let last=null,no=0;
  if(day)day.rubbers.forEach((x,i)=>{if(x.fin){last=x;no=i+1}});
  let lr='';
  if(last){const a=analyze(last);lr=`<div class="lastres"><small>Son biten · Oyun ${no}</small><div class="fin"><div><small>${esc(pairTxt(last.L))}</small><b>${a.tot[0]}</b></div><div><small>${esc(pairTxt(last.R))}</small><b>${a.tot[1]}</b></div></div><div>Fark <b>${Math.abs(a.diff)}</b> · ana tabloya işlendi</div></div>`}
  return `<div class="empty"><div class="card">${lr}<h2>${day?'Masada açık oyun yok':'Hoş geldiniz'}</h2><p>${day?'Yeni oyunu başlatın; oyuncular son oyundan hazır gelir. Başka biri oyun açarsa burada kendiliğinden görünür.':'İlk oyunu başlatınca bugünün devam sayfası açılır.'}</p><button class="big" data-act="new">Yeni oyun başlat</button></div></div>`;
}
function dayNav(day){
  const ds=days(),i=day?ds.indexOf(day):-1;
  if(!day)return `<div class="dnav"><div><b>Henüz briç günü yok</b><small>İlk oyun başlayınca gün açılır</small></div></div>`;
  return `<div class="dnav"><button data-act="dprev" ${i>0?'':'disabled'} aria-label="Önceki gün">‹</button><button class="dpk" data-act="dpick" aria-label="Gün seç"><b>${esc(fmtDayY(day.date))} ▾</b><small>${i+1}. briç günü · ${day.rubbers.length} oyun</small></button><button data-act="dnext" ${i<ds.length-1?'':'disabled'} aria-label="Sonraki gün">›</button></div>`;
}
function viewDevam(){
  const day=vDay();
  if(!day)return dayNav(null)+`<p class="none">Oyun sekmesinden ilk oyunu başlatın.</p>`;
  const cards=day.rubbers.map((r,i)=>{
    const a=analyze(r);
    return `${i%12===0?`<h4 class="pg">Sayfa ${i/12+1}</h4>`:''}<button class="mini${r.fin?'':' open'}" data-act="open" data-id="${esc(r.id)}">
    <div class="mh"><b>Oyun ${i+1}</b><span>${r.fin?'Bitti':'Devam ediyor'}</span></div>
    <div class="mg"><div><small>${esc(pairTxt(r.L))}</small><b>${a.tot[0]}</b>${zn(a.games[0])}</div><div><small>${esc(pairTxt(r.R))}</small><b>${a.tot[1]}</b>${zn(a.games[1])}</div></div>
    ${r.fin?`<div class="mf">Fark <b>${Math.abs(a.diff)}</b> · ${esc(pairTxt(a.diff>=0?r.L:r.R))}</div>`:''}</button>`;
  }).join('');
  return dayNav(day)+`<div class="grid">${cards||'<p class="none">Bu günde oyun yok.</p>'}</div>`;
}
function viewTablo(){
  const day=vDay(),T=dayTable(day),G=genel(day),P=S.players;
  const td=(a,b)=>{
    if(a===b)return `<td class="dg">${yr(day)}</td>`;
    const c=T.cell[a+'|'+b];
    return c?`<td><button class="cv ${cls(c.sum)}" data-act="cell" data-a="${esc(a)}" data-b="${esc(b)}">${sg(c.sum)}</button></td>`:'<td></td>';
  };
  const sum=o=>P.reduce((a,p)=>a+(o[p.id]||0),0);
  const rowv=(lbl,o,k)=>{const t=sum(o);return `<tr class="${k}"><th>${lbl}</th>${P.map(p=>`<td class="${cls(o[p.id]||0)}">${sg(o[p.id]||0)}</td>`).join('')}<td class="sm${t?' bad':''}">${sg(t)}</td></tr>`};
  const gs=sum(G.gen),ts=sum(T.tot);
  const bad=(ts||gs)?`<p class="note warnn">Yatay toplam sıfır değil (Toplam ${sg(ts)}, Genel ${sg(gs)}). ${gs&&!ts?'Ayarlar’daki devreden değerlerinin toplamı 0 olmalı.':''}</p>`:'';
  const warn=T.open?`<p class="note">${T.open} oyun henüz bitmedi; bitince tabloya işlenir.</p>`:'';
  return dayNav(day)+warn+bad+backupNudge()+`<p class="rot">Telefonu yan çevirince tablonun tamamı sığar.</p>
  <div class="tw"><table><thead><tr><th class="cn"></th>${P.map(p=>`<th>${esc(p.name)}</th>`).join('')}<th class="sm">Yatay toplam</th></tr></thead><tbody>
  ${P.map(r=>`<tr><th>${esc(r.name)}</th>${P.map(c=>td(r.id,c.id)).join('')}<td class="sm"></td></tr>`).join('')}
  ${rowv('Toplam',T.tot,'tot')}${rowv('Önceki genel',G.prev,'prev')}${rowv('Genel Toplam',G.gen,'gen')}</tbody></table></div>
  ${rank(G.gen)}<div class="acts"><button class="ghost" data-act="copyres">Sonuçları kopyala</button></div>`;
}
function rank(gen){
  const P=S.players.slice().sort((a,b)=>gen[b.id]-gen[a.id]);
  const m=Math.max(1,...P.map(p=>Math.abs(gen[p.id])));
  return `<section class="card"><h3>Genel sıralama</h3>${P.map(p=>{const v=gen[p.id];return `<div class="rk"><span>${esc(p.name)}</span><div class="tr"><i class="${v<0?'ng':'ps'}" style="width:${Math.abs(v)/m*50}%"></i></div><b class="${cls(v)}">${sg(v)}</b></div>`}).join('')}</section>`;
}
function backupNudge(){
  if(!S.days.length)return '';
  const age=S.lastBackup?Math.floor((Date.now()-S.lastBackup)/864e5):null;
  if(age!==null&&age<7)return '';
  return `<p class="note">Son yedek: ${age===null?'hiç alınmadı':age+' gün önce'}. <button class="lnk" data-act="bkp">Şimdi yedek al</button></p>`;
}
const isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function installCard(){
  if(standalone())return '';
  const btn=installEv?`<button class="big" data-act="install">Uygulamayı yükle</button>`:'';
  const steps=isIOS?'<ol class="steps"><li>Bu sayfayı <b>Safari</b>’de açın.</li><li>Alttaki <b>Paylaş</b> düğmesine dokunun.</li><li><b>Ana Ekrana Ekle</b>’yi seçin.</li></ol>':'<ol class="steps"><li>Sağ üstteki <b>⋮</b> menüsüne dokunun.</li><li><b>Ana ekrana ekle</b> ya da <b>Uygulamayı yükle</b>’yi seçin.</li></ol>';
  return `<section class="card"><h3>Telefona yükle</h3>${btn||steps}</section>`;
}
function viewAyar(){
  const P=S.players;
  const age=S.lastBackup?new Date(S.lastBackup).toLocaleDateString('tr-TR',{day:'numeric',month:'long',year:'numeric'}):'hiç alınmadı';
  return `${installCard()}
  <section class="card"><h3>Bu telefon</h3><p class="hint">Girdiğiniz puanlar bu isimle görünür.</p><div class="btns"><button class="ghost3" data-act="whoami">${me.id==='x'?'İzleyici':esc(who(me.id)||'Seçilmedi')} · değiştir</button></div><p class="hint" style="margin:10px 0 0" id="awk">${awkTxt()}</p></section>
  <section class="card"><h3>Oyuncular</h3><p class="hint"><b>Devreden:</b> uygulamaya geçmeden önceki son Genel Toplam (kağıttan), yalnızca ${S.carryYear} yılı için. Genel Toplam her yıl 1 Ocak’ta sıfırdan başlar. Değişiklik herkesin telefonuna gider.</p>
  <div class="plh"><span>Ad</span><span style="text-align:right">Devreden ${S.carryYear}</span><span></span></div>
  ${P.map(p=>`<div class="pl"><input id="pn-${esc(p.id)}" data-chg="pname" data-id="${esc(p.id)}" value="${esc(p.name)}" aria-label="Oyuncu adı"><input id="pc-${esc(p.id)}" data-chg="pcarry" data-id="${esc(p.id)}" type="number" step="10" value="${Number(S.carry[p.id])||0}" aria-label="${esc(p.name)} devreden"><span>${used(p.id)?'':`<button class="ghost3 small" data-act="pdel" data-id="${esc(p.id)}">Sil</button>`}</span></div>`).join('')}
  ${(()=>{const t=P.reduce((a,p)=>a+(Number(S.carry[p.id])||0),0);return `<p class="${t?'warnp':'hint'}">Devredenlerin toplamı: <b>${sg(t)}</b>${t?' — 0 olmalı, kağıttaki değerleri kontrol edin.':' ✓'}</p>`})()}
  <button class="ghost3" data-act="padd">+ Oyuncu ekle</button></section>
  ${ayarExtra()}
  <section class="card"><h3>Yedek dosyası</h3><p class="hint">Otomatik yedekler aynı veritabanında duruyor. Hesap ya da proje kaybına karşı ayda bir yedek dosyası alıp WhatsApp grubuna ya da Drive’a atın; bir kişinin alması yeterli. Son yedek: <b>${age}</b>.</p>
  <div class="btns"><button class="big" data-act="bkp">Yedek dosyası al</button><button class="ghost3" data-act="bkcopy">Yedeği kopyala</button><label class="filebtn">Dosyadan geri yükle<input type="file" id="bkfile" accept=".json,application/json"></label></div></section>`;
}
function gateView(msg){
  document.body.classList.add('gate');
  $('#view').className='';
  $('#view').innerHTML=`<div class="gatebox card"><div class="suits" aria-hidden="true" style="font-size:28px"><b style="color:var(--ink)">♠</b><i>♥</i><i>♦</i><b style="color:var(--ink)">♣</b></div><h2>Masa kodu</h2><p class="hint">Uygulamayı WhatsApp’taki davet linkinden açın ya da mesajdaki kodu veya linki buraya yapıştırın.</p>${msg?`<p class="warnp">${esc(msg)}</p>`:''}<input id="gcode" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Kod ya da link" aria-label="Masa kodu"><button class="big" data-act="gate" style="width:100%">Gir</button></div>`;
  setStat('Masa kodu bekleniyor','wait');
}

/* ---------- render ---------- */
function render(){
  if(!masa)return;
  const v=$('#view');
  if(!ready){v.className='';v.innerHTML='<p class="loading">Veriler yükleniyor…</p>';return}
  if(ui.tab!=='oyun'&&!S.days.find(x=>x.id===ui.viewDay)){const d=curDay();ui.viewDay=d?d.id:null}
  const pw=v.querySelector('.padwrap'),keep=pw?pw.scrollTop:0,mainTop=v.scrollTop,same=v.dataset.tab===ui.tab;
  v.className=ui.tab==='oyun'?'oy':'';
  v.dataset.tab=ui.tab;
  v.innerHTML=ui.tab==='oyun'?viewOyun():ui.tab==='devam'?viewDevam():ui.tab==='tablo'?viewTablo():viewAyar();
  document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===ui.tab));
  updKp();
  const npw=v.querySelector('.padwrap');
  if(ui.scroll){ui.scroll=false;const el=v.querySelector('.e.last');if(el)el.scrollIntoView({block:'nearest'})}
  else if(same){if(npw)npw.scrollTop=keep;v.scrollTop=mainTop}
}
let rq=0;
function soon(){if(rq)return;rq=setTimeout(()=>{rq=0;const a=document.activeElement;if(ui.tab==='ayar'&&a&&a.matches&&a.matches('input'))return;render()},16)}
function updKp(){
  const o=$('#num');if(!o)return;
  o.textContent=ui.typed||'0';o.classList.toggle('z',!ui.typed);
  document.querySelectorAll('.add').forEach(b=>b.disabled=!ui.typed);
}
function setStat(t,c){const s=$('#stat');s.textContent=t;s.className='st'+(c?' '+c:'')}
const awkTxt=()=>awakeState()==='on'?'Ekran: uygulama açıkken kapanmaz.':'Ekran: açık tutulamıyor. Ekrana bir kez dokunun; düzelmezse pil tasarrufu modunu kapatın.';
function status(){
  if(!navigator.onLine)setStat('Bağlantı yok · girişler bekliyor','off');
  else if(pending)setStat('Gönderiliyor…','wait');
  else setStat('Canlı');
}
let tt=0;
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),2800)}
function sheet(h){$('#sb').innerHTML=h;$('#sheet').hidden=false}
function closeSheet(){$('#sheet').hidden=true;$('#sb').innerHTML='';ui.sh=null}
function showText(title,txt){sheet(`<h3>${esc(title)}</h3><p class="hint">Metni seçip kopyalayın.</p><textarea id="txt" readonly></textarea><div class="row"><button class="big" data-act="close">Tamam</button></div>`);const t=$('#txt');t.value=txt;t.focus();t.select()}
function copy(txt,okMsg,title){const fb=()=>showText(title,txt);try{navigator.clipboard.writeText(txt).then(()=>toast(okMsg),fb)}catch(e){fb()}}

/* ---------- actions ---------- */
function key(k){
  let t=ui.typed;
  if(k==='⌫')t=t.slice(0,-1);
  else if(k==='0'||k==='00'){if(t)t+=k}
  else t+=k;
  if(t.length>5)return;
  ui.typed=t;updKp();
}
function addEntry(s,alt){
  const v=parseInt(ui.typed,10),r=curRub();
  if(!(v>0)||!r)return;
  const g0=analyze(r).games;
  const e={id:uid(),s,alt,p:v,t:Date.now(),by:me.id==='x'?'':me.id};
  const a=analyze({entries:(r.entries||[]).concat([e])});
  ui.typed='';ui.scroll=true;updKp();
  W(updateDoc(RUB(r.id),{entries:arrayUnion(e)}));
  if(a.games[s]>g0[s])toast(a.done?pairTxt(s?r.R:r.L)+' 2. zonu bağladı, oyun kazanıldı':pairTxt(s?r.R:r.L)+' zon bağladı');
  beat();
}
function decideDayMode(){
  const d=curDay();if(!d||d.date===todayStr())return null;
  let last=0;
  d.rubbers.forEach(r=>{last=Math.max(last,r.c||0,r.finAt||0);(r.entries||[]).forEach(e=>{last=Math.max(last,e.t||0)})});
  return Date.now()-last>8*36e5?'new':'cont';
}
function lastRub(){const ds=days();for(let i=ds.length-1;i>=0;i--){const rs=ds[i].rubbers;if(rs.length)return rs[rs.length-1]}return null}
function openNew(edit){
  const base=edit||lastRub();
  ui.sh={kind:'new',edit:edit?edit.id:null,sel:base?base.L.concat(base.R).map(id=>S.players.find(p=>p.id===id)?id:null):[null,null,null,null],dayMode:edit?null:decideDayMode()};
  drawNew();
}
function drawNew(){
  const sh=ui.sh,sel=sh.sel,d=curDay();
  const slot=i=>`<button class="slot${sel[i]?' on':''}" data-act="slot" data-i="${i}">${sel[i]?esc(pn(sel[i])):'—'}</button>`;
  const ok=sel.every(Boolean)&&new Set(sel).size===4;
  const act=!sh.edit&&d?d.rubbers.filter(r=>!r.fin).length:0;
  const dq=sh.dayMode?`<div class="dayq"><p>Son briç günü: <b>${esc(fmtDay(d.date))}</b>. Bu oyun hangi güne yazılsın?</p><div class="seg"><button data-act="dm" data-v="new" class="${sh.dayMode==='new'?'on':''}">Bugün (yeni gün)</button><button data-act="dm" data-v="cont" class="${sh.dayMode==='cont'?'on':''}">O güne devam</button></div></div>`:'';
  sheet(`<h3>${sh.edit?'Oyuncuları değiştir':'Yeni oyun'}</h3>${dq}${act?`<p class="warnp">Masada açık ${act} oyun var. İkinci bir masa değilse önce onu bitirin.</p>`:''}
  <div class="slots"><div class="team"><small>Sol</small>${slot(0)}${slot(1)}</div><div class="team"><small>Sağ</small>${slot(2)}${slot(3)}</div></div>
  <p class="hint">Oyunculara sırayla dokunun: önce soldaki ikili, sonra sağdaki. Kaldırmak için tekrar dokunun.</p>
  <div class="chips">${S.players.map(p=>{const i=sel.indexOf(p.id);return `<button class="pc${i>=0?' on':''}" data-act="pp" data-id="${esc(p.id)}">${esc(p.name)}${i>=0?`<small>${i<2?'Sol':'Sağ'}</small>`:''}</button>`}).join('')}</div>
  <div class="row"><button class="ghost3" data-act="clr">Temizle</button><button class="big" data-act="start" ${ok?'':'disabled'}>${sh.edit?'Kaydet':'Başlat'}</button></div>`);
}
function openFinish(){
  const r=curRub();if(!r)return;
  const day=curDay(),a=analyze(r),d=a.diff,no=day.rubbers.indexOf(r)+1;
  ui.sh={kind:'fin',id:r.id};
  const mv=r.L.map(id=>[id,d]).concat(r.R.map(id=>[id,-d]));
  sheet(`<h3>Oyun ${no} bitiyor</h3>${a.done?'':'<p class="warnp">Henüz 2 zon bağlanmadı. Yine de bitirilebilir.</p>'}
  <div class="fin"><div><small>${esc(pairTxt(r.L))}</small><b>${a.tot[0]}</b></div><div><small>${esc(pairTxt(r.R))}</small><b>${a.tot[1]}</b></div></div>
  <p class="diff">Fark <b>${Math.abs(d)}</b></p>
  <ul class="mv">${mv.map(([id,v])=>`<li><span>${esc(pn(id))}</span><b class="${cls(v)}">${sg(v)}</b></li>`).join('')}</ul>
  <div class="row"><button class="ghost3" data-act="close">Vazgeç</button><button class="big" data-act="dofin">Ana tabloya işle</button></div>`);
}
function openRub(id){
  const {d,r}=findRub(id);if(!r)return;
  if(!r.fin){ui.rub=r.id;LS.set('bric.rub',r.id);ui.tab='oyun';render();beat();return}
  const a=analyze(r),no=d.rubbers.indexOf(r)+1;
  sheet(`<h3>Oyun ${no}</h3><p class="hint">${esc(fmtDay(d.date))} · bitti${who(r.finBy)?' · bitiren '+esc(who(r.finBy)):''}</p><div class="padbox">${padHTML(r,false)}</div>
  <p class="diff">Fark <b>${Math.abs(a.diff)}</b> · ${esc(pairTxt(a.diff>=0?r.L:r.R))}</p>
  <div class="row"><button class="danger" data-act="rdel" data-id="${esc(r.id)}">Sil</button><button class="ghost3" data-act="reopen" data-id="${esc(r.id)}">Tekrar aç</button><button class="big" data-act="close">Kapat</button></div>`);
}
function openEdit(id){
  const r=curRub();if(!r)return;
  const e=(r.entries||[]).find(x=>x.id===id);if(!e)return;
  ui.sh={kind:'edit',rub:r.id,e,alt:e.alt};
  sheet(`<h3>Girişi düzelt</h3><p class="hint">${esc(pairTxt(e.s?r.R:r.L))} kolonu · ${who(e.by)?esc(who(e.by))+' yazdı, ':''}${hm(e.t)}</p>
  <label class="fl">Puan<input id="ev" type="number" inputmode="numeric" min="0" step="10" value="${e.p}"></label>
  <div class="seg" style="margin-top:12px"><button data-act="epos" data-v="1" class="${e.alt?'on':''}">Alt</button><button data-act="epos" data-v="0" class="${e.alt?'':'on'}">Üst</button></div>
  <div class="row"><button class="danger" data-act="edel">Sil</button><button class="big" data-act="esave">Kaydet</button></div>`);
}
function drawDays(){
  const ds=days().slice().reverse(),sh=ds.slice(0,ui.dn),cur=vDay();let m='';
  const rows=sh.map(d=>{const mo=toDate(d.date).toLocaleDateString('tr-TR',{month:'long',year:'numeric'});const h=mo!==m?`<h4 class="mo">${esc(mo)}</h4>`:'';m=mo;
    const T=dayTable(d),best=S.players.slice().sort((a,b)=>(T.tot[b.id]||0)-(T.tot[a.id]||0))[0];
    return h+`<button class="dl${d===cur?' on':''}" data-act="dgo" data-id="${esc(d.id)}"><b>${esc(fmtDay(d.date))}</b><small>${d.rubbers.length} oyun${best&&T.tot[best.id]>0?' · günün birincisi '+esc(best.name)+' '+sg(T.tot[best.id]):''}</small></button>`}).join('');
  sheet(`<h3>Briç günleri</h3><p class="hint">${ds.length} gün, en yenisi üstte.</p><div class="mlist">${rows}</div>${ds.length>sh.length?`<div class="row"><button class="ghost3" data-act="dmore" style="flex:1">Daha eski ${Math.min(12,ds.length-sh.length)} gün</button></div>`:''}<div class="row"><button class="big" data-act="close">Kapat</button></div>`);
}
function openCell(a,b){
  const day=vDay(),c=dayTable(day).cell[a+'|'+b];if(!c)return;
  sheet(`<h3>${esc(pn(a))} & ${esc(pn(b))}</h3><p class="hint">${esc(fmtDay(day.date))} · birlikte oynadıkları oyunlar</p>
  <ul class="mv">${c.list.map(x=>`<li><span>Oyun ${x.no}</span><b class="${cls(x.v)}">${sg(x.v)}</b></li>`).join('')}</ul>
  <p class="diff">Toplam <b class="${cls(c.sum)}">${sg(c.sum)}</b></p><div class="row"><button class="big" data-act="close">Tamam</button></div>`);
}
function whoSheet(first){
  sheet(`<h3>Siz kimsiniz?</h3><p class="hint">Girdiğiniz puanların yanında adınız görünür. Sonra Ayarlar’dan değiştirebilirsiniz.</p>
  <div class="chips">${S.players.map(p=>`<button class="pc${me.id===p.id?' on':''}" data-act="iam" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>
  <div class="row"><button class="ghost3" data-act="iam" data-id="x" style="flex:1">Sadece izliyorum</button></div>`);
  ui.sh={kind:'who',first};
}
function resultsText(day){
  const T=dayTable(day),G=genel(day);
  const P=S.players.slice().sort((a,b)=>G.gen[b.id]-G.gen[a.id]);
  return `Briç · ${fmtDayY(day.date)}\n\n`+P.map(p=>`${p.name}: bugün ${sg(T.tot[p.id]||0)} · genel ${sg(G.gen[p.id])}`).join('\n');
}
async function backupData(){
  const snap=await getDocs(col('rubbers'));
  const rubbers=[];snap.forEach(d=>rubbers.push(Object.assign({id:d.id},d.data())));
  return JSON.stringify({v:2,masaAyar:{players:S.players,carry:S.carry,carryYear:S.carryYear},rubbers,at:Date.now()});
}
async function backupFile(){
  let txt;try{txt=await backupData()}catch(e){toast('Yedek alınamadı: bağlantıyı kontrol edin');return}
  const name='bric-yedek-'+todayStr()+'.json';
  const mark=()=>W(updateDoc(AYAR(),{lastBackup:Date.now()}));
  try{
    const f=new File([txt],name,{type:'application/json'});
    if(navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],title:'Briç yedeği'});mark();toast('Yedek paylaşıldı');return}
  }catch(e){if(e&&e.name==='AbortError')return}
  try{
    const u=URL.createObjectURL(new Blob([txt],{type:'application/json'}));
    const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(u),4000);mark();toast('Yedek dosyası indirildi');
  }catch(e){copy(txt,'Yedek panoya kopyalandı','Yedek')}
}
function parseBackup(o){
  if(!o||typeof o!=='object')return null;
  if(o.v===2&&o.masaAyar&&Array.isArray(o.rubbers))return {ayar:o.masaAyar,rubbers:o.rubbers};
  if(Array.isArray(o.players)&&Array.isArray(o.days)&&o.carry){
    const rubbers=[];o.days.forEach(d=>d.rubbers.forEach(r=>rubbers.push({id:r.id,date:d.date,c:r.c||0,L:r.L,R:r.R,entries:r.entries.map(e=>({id:e.id,s:e.s,alt:!!e.alt,p:e.p,t:e.t||0,by:''})),fin:!!r.fin,finAt:r.finAt||null})));
    return {ayar:{players:o.players,carry:o.carry,carryYear:o.carryYear||o.season||S.carryYear},rubbers};
  }
  return null;
}
function importText(txt){
  let o;try{o=JSON.parse(txt)}catch(e){toast('Bu bir yedek dosyası değil');return}
  const b=parseBackup(o);if(!b){toast('Yedek okunamadı');return}
  askImport(b,'');
}
function askImport(b,label){
  ui.sh={kind:'imp',b};
  sheet(`<h3>Yedek geri yüklensin mi?</h3>${label?`<p class="hint">${esc(label)}</p>`:''}<p>Yedekte ${b.ayar.players.length} oyuncu ve ${b.rubbers.length} oyun var. <b>Ortak veritabanındaki bütün oyunlar silinip</b> yerine bunlar yazılacak; herkesin telefonu değişecek. Şu anki durum da önce ayrıca yedeklenir. Onaylamak için kutuya <b>YÜKLE</b> yazın.</p><input id="impin" autocomplete="off" aria-label="Onay"><div class="row"><button class="ghost3" data-act="close">Vazgeç</button><button class="danger" data-act="impok">Geri yükle</button></div>`);
}
async function doImport(b){
  await makeBackup(todayStr()+'_once');
  const ops=[];
  const old=await getDocs(col('rubbers'));
  old.forEach(d=>ops.push(['del',d.ref]));
  b.rubbers.forEach(r=>{const {id,...rest}=r;ops.push(['set',RUB(id||uid()),rest])});
  ops.push(['upd',AYAR(),{players:b.ayar.players,carry:b.ayar.carry,carryYear:b.ayar.carryYear||b.ayar.season||S.carryYear}]);
  for(let i=0;i<ops.length;i+=400){const bt=writeBatch(db);ops.slice(i,i+400).forEach(([k,ref,data])=>k==='del'?bt.delete(ref):k==='upd'?bt.update(ref,data):bt.set(ref,data));await bt.commit()}
}

/* ---------- otomatik yedek ve çöp kutusu ---------- */
const KEEP=10,CH=400000;
function dayLast(d){let m=0;d.rubbers.forEach(r=>{m=Math.max(m,r.c||0,r.finAt||0);(r.entries||[]).forEach(e=>{m=Math.max(m,e.t||0)})});return m}
async function makeBackup(key){
  const txt=await backupData(),parts=Math.max(1,Math.ceil(txt.length/CH)),at=Date.now(),n=JSON.parse(txt).rubbers.length;
  const bt=writeBatch(db);
  for(let i=0;i<parts;i++)bt.set(doc(db,'masalar',masa,'yedekler',key+'_'+i),{key,part:i,parts,at,data:txt.slice(i*CH,(i+1)*CH)});
  bt.update(AYAR(),{['yedek.'+key]:{at,parts,n,by:me.id==='x'?'':me.id}});
  await bt.commit();
  const all=Object.assign({},S.yedek,{[key]:{at,parts}});
  const old=Object.keys(all).sort((a,b)=>all[b].at-all[a].at).slice(KEEP);
  if(old.length){const pb=writeBatch(db);old.forEach(k=>{for(let i=0;i<(all[k].parts||1);i++)pb.delete(doc(db,'masalar',masa,'yedekler',k+'_'+i));pb.update(AYAR(),{['yedek.'+k]:deleteField()})});await pb.commit()}
}
async function autoBackup(){
  if(!navigator.onLine||!db)return;
  const t=todayStr(),past=S.days.filter(d=>d.date<t),d=past[past.length-1];if(!d)return;
  const y=S.yedek[d.date];if(y&&y.at>=dayLast(d))return;
  await makeBackup(d.date);
}
async function housekeep(){
  const lim=Date.now()-30*864e5;
  Object.values(trash).forEach(r=>{if(r.del<lim)deleteDoc(RUB(r.id)).catch(()=>{})});
  try{await autoBackup()}catch(e){console.error(e)}
}
async function restoreBackup(key){
  const y=S.yedek[key];if(!y)return;
  const snap=await getDocs(query(col('yedekler'),where('key','==',key)));
  const ps=[];snap.forEach(d=>{const o=d.data();if(o.part<y.parts&&o.at===y.at)ps[o.part]=o.data});
  for(let i=0;i<y.parts;i++)if(typeof ps[i]!=='string')throw new Error('yedek parçası eksik');
  const b=parseBackup(JSON.parse(ps.join('')));if(!b)throw new Error('biçim');
  askImport(b,ykLabel(key,y));
}
const ykLabel=(k,y)=>(k.endsWith('_once')?'Geri yükleme öncesi · ':'')+fmtDay(k.slice(0,10))+' günü · '+new Date(y.at).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · '+(y.n||0)+' oyun';
function ayarExtra(){
  const T=Object.values(trash).sort((a,b)=>b.del-a.del);
  const tr=T.length?T.map(r=>{const a=analyze(r),g=Math.floor((Date.now()-r.del)/864e5);return `<div class="tri"><div><b>${esc(fmtDay(r.date))}</b><small>${esc(pairTxt(r.L))} ${a.tot[0]} – ${a.tot[1]} ${esc(pairTxt(r.R))} · ${who(r.delBy)?esc(who(r.delBy))+' sildi, ':''}${g?g+' gün önce':'bugün'}</small></div><button class="ghost3 small" data-act="untrash" data-id="${esc(r.id)}">Geri al</button></div>`}).join(''):'<p class="hint">Çöp kutusu boş.</p>';
  const Y=Object.keys(S.yedek).sort((a,b)=>S.yedek[b].at-S.yedek[a].at);
  const yl=Y.length?Y.map(k=>`<div class="tri"><div><b>${esc(ykLabel(k,S.yedek[k]))}</b></div><button class="ghost3 small" data-act="yrest" data-k="${esc(k)}">Geri yükle</button></div>`).join(''):'<p class="hint">Henüz otomatik yedek yok. İlk briç günü bitince alınır.</p>';
  return `<section class="card"><h3>Çöp kutusu</h3><p class="hint">Silinen oyunlar 30 gün burada durur, sonra kendiliğinden silinir.</p>${tr}</section>
  <section class="card"><h3>Otomatik yedekler</h3><p class="hint">Her briç günü bittikten sonra uygulamayı ilk açan telefon o günün yedeğini alır. Son ${KEEP} yedek saklanır.</p>${yl}<div class="btns" style="margin-top:10px"><button class="ghost3" data-act="bknow">Şimdi yedekle</button></div></section>`;
}

let lastBeat=0;
function beat(force){
  if(!db||!me.id||me.id==='x'||document.hidden)return;
  if(!force&&Date.now()-lastBeat<20e3)return;
  lastBeat=Date.now();
  const r=ui.tab==='oyun'?curRub():null;
  setDoc(doc(db,'masalar',masa,'presence',clientId),{who:me.id,rub:r?r.id:null,at:serverTimestamp()}).catch(()=>{});
}

const acts={
  gate:()=>tryCode($('#gcode').value),
  retry:()=>{try{sessionStorage.setItem('bric.try',masa)}catch(e){}location.reload()},
  recode:()=>{masa=null;LS.del('bric.masa');location.replace(location.pathname)},
  install:async()=>{if(!installEv)return;installEv.prompt();try{await installEv.userChoice}catch(e){}installEv=null;render()},
  whoami:()=>whoSheet(false),
  iam:b=>{me.id=b.dataset.id;closeSheet();render();beat(true)},
  new:()=>openNew(),
  menu:()=>{const r=curRub();if(!r)return;const no=curDay().rubbers.indexOf(r)+1;sheet(`<h3>Oyun ${no}</h3><div class="mlist"><button class="big" data-act="finish">Oyunu bitir, tabloya işle</button><button class="ghost3" data-act="players">Oyuncuları değiştir</button><button class="danger" data-act="rdel" data-id="${esc(r.id)}">Oyunu sil</button><button class="ghost3" data-act="close">Kapat</button></div>`)},
  players:()=>{const r=curRub();if(r)openNew(r)},
  pick:b=>{ui.rub=b.dataset.id;LS.set('bric.rub',ui.rub);render();beat(true)},
  add:b=>addEntry(+b.dataset.s,b.dataset.alt==='1'),
  undo:()=>{const r=curRub(),e=r&&lastE(r);if(!e)return;W(updateDoc(RUB(r.id),{entries:arrayRemove(e)}));toast(`Silindi: ${e.p} (${e.alt?'alt':'üst'})`)},
  edit:b=>openEdit(b.dataset.id),
  epos:b=>{ui.sh.alt=b.dataset.v==='1';document.querySelectorAll('#sb .seg button').forEach(x=>x.classList.toggle('on',x===b))},
  esave:()=>{const sh=ui.sh,v=parseInt($('#ev').value,10);if(!(v>0)){toast('Puan girin');return}
    const nu=Object.assign({},sh.e,{p:v,alt:sh.alt});const bt=writeBatch(db);bt.update(RUB(sh.rub),{entries:arrayRemove(sh.e)});bt.update(RUB(sh.rub),{entries:arrayUnion(nu)});W(bt.commit());closeSheet();toast('Düzeltildi')},
  edel:()=>{const sh=ui.sh;W(updateDoc(RUB(sh.rub),{entries:arrayRemove(sh.e)}));closeSheet();toast('Giriş silindi')},
  finish:()=>openFinish(),
  dofin:()=>{const id=ui.sh&&ui.sh.id;if(!id)return;W(updateDoc(RUB(id),{fin:true,finAt:Date.now(),finBy:me.id==='x'?'':me.id}));ui.rub=null;LS.del('bric.rub');closeSheet();toast('Ana tabloya işlendi')},
  close:()=>closeSheet(),
  slot:b=>{ui.sh.sel[+b.dataset.i]=null;drawNew()},
  pp:b=>{const s=ui.sh.sel,id=b.dataset.id,i=s.indexOf(id);if(i>=0)s[i]=null;else{const j=s.indexOf(null);if(j<0)return;s[j]=id}drawNew()},
  clr:()=>{ui.sh.sel=[null,null,null,null];drawNew()},
  dm:b=>{ui.sh.dayMode=b.dataset.v;drawNew()},
  start:()=>{
    const sh=ui.sh,sel=sh.sel;if(!sel.every(Boolean)||new Set(sel).size!==4)return;
    if(sh.edit){W(updateDoc(RUB(sh.edit),{L:sel.slice(0,2),R:sel.slice(2)}))}
    else{
      const d=curDay();
      const date=(d&&(sh.dayMode==='cont'||(!sh.dayMode&&d.date===todayStr())))?d.date:todayStr();
      const id=uid();
      W(setDoc(RUB(id),{date,c:Date.now(),L:sel.slice(0,2),R:sel.slice(2),entries:[],fin:false,by:me.id==='x'?'':me.id}));
      ui.rub=id;LS.set('bric.rub',id);ui.viewDay=date;ui.typed='';
    }
    closeSheet();ui.tab='oyun';render();beat(true);
  },
  open:b=>openRub(b.dataset.id),
  reopen:b=>{const {r}=findRub(b.dataset.id);if(!r)return;W(updateDoc(RUB(r.id),{fin:false,finAt:deleteField(),finBy:deleteField()}));ui.rub=r.id;LS.set('bric.rub',r.id);closeSheet();ui.tab='oyun';render();toast('Oyun yeniden açıldı; bitirince tablo güncellenir')},
  rdel:b=>{const {d,r}=findRub(b.dataset.id);if(!r)return;const no=d.rubbers.indexOf(r)+1;sheet(`<h3>Oyun ${no} silinsin mi?</h3><p>Oyun herkes için çöp kutusuna taşınır${r.fin?' ve ana tablodan çıkarılır':''}. 30 gün içinde <b>Ayarlar → Çöp kutusu</b>’ndan geri alınabilir.</p><div class="row"><button class="ghost3" data-act="close">Vazgeç</button><button class="danger" data-act="rdelok" data-id="${esc(r.id)}">Sil</button></div>`)},
  rdelok:b=>{const id=b.dataset.id;W(updateDoc(RUB(id),{del:Date.now(),delBy:me.id==='x'?'':me.id}));if(ui.rub===id){ui.rub=null;LS.del('bric.rub')}closeSheet();toast('Oyun çöp kutusuna taşındı')},
  untrash:b=>{W(updateDoc(RUB(b.dataset.id),{del:deleteField(),delBy:deleteField()}));toast('Oyun geri alındı')},
  bknow:async()=>{toast('Yedekleniyor…');try{await makeBackup(todayStr());toast('Yedek alındı')}catch(e){toast('Yedek alınamadı: '+(e.code||e.message))}},
  yrest:async b=>{try{await restoreBackup(b.dataset.k)}catch(e){toast('Yedek okunamadı: '+(e.code||e.message))}},
  dpick:()=>{ui.dn=12;drawDays()},
  dmore:()=>{ui.dn+=12;drawDays()},
  dgo:b=>{ui.viewDay=b.dataset.id;closeSheet();render()},
  dprev:()=>{const ds=days(),i=ds.indexOf(vDay());if(i>0){ui.viewDay=ds[i-1].id;render()}},
  dnext:()=>{const ds=days(),i=ds.indexOf(vDay());if(i<ds.length-1){ui.viewDay=ds[i+1].id;render()}},
  cell:b=>openCell(b.dataset.a,b.dataset.b),
  copyres:()=>{const d=vDay();if(!d){toast('Henüz sonuç yok');return}copy(resultsText(d),'Sonuçlar kopyalandı; WhatsApp grubuna yapıştırabilirsiniz','Sonuçlar')},
  padd:()=>{const id='p'+uid();W(updateDoc(AYAR(),{players:S.players.concat([{id,name:'Yeni oyuncu'}]),['carry.'+id]:0}))},
  pdel:b=>{const id=b.dataset.id;if(used(id))return;W(updateDoc(AYAR(),{players:S.players.filter(p=>p.id!==id),['carry.'+id]:deleteField()}))},
  bkp:()=>backupFile(),
  bkcopy:async()=>{let t;try{t=await backupData()}catch(e){toast('Yedek alınamadı');return}showText('Yedek',t)},
  impok:async()=>{if($('#impin').value.trim().toLocaleUpperCase('tr')!=='YÜKLE'){toast('Onay için YÜKLE yazın');return}const b=ui.sh&&ui.sh.b;if(!b)return;closeSheet();toast('Yükleniyor…');try{await doImport(b);toast('Yedek geri yüklendi')}catch(e){toast('Geri yüklenemedi: '+(e.code||e.message))}}
};
const chg={
  pname:t=>{const v=t.value.trim(),id=t.dataset.id,p=S.players.find(x=>x.id===id);if(!p)return;if(!v){t.value=p.name;return}W(updateDoc(AYAR(),{players:S.players.map(x=>x.id===id?{id,name:v}:x)}))},
  pcarry:t=>{W(updateDoc(AYAR(),{['carry.'+t.dataset.id]:parseInt(t.value,10)||0}))}
};

document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act],[data-key],[data-tab]');
  if(!b||b.disabled)return;
  if(b.dataset.tab){ui.tab=b.dataset.tab;if(ui.tab!=='oyun'){const d=curDay();ui.viewDay=d?d.id:null}render();$('#view').scrollTop=0;beat();return}
  if(b.dataset.key){key(b.dataset.key);return}
  const f=acts[b.dataset.act];if(f)f(b,e);
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='bkfile'&&t.files&&t.files[0]){const rd=new FileReader();rd.onload=()=>importText(String(rd.result));rd.readAsText(t.files[0]);t.value='';return}
  const f=t.dataset&&chg[t.dataset.chg];if(f)f(t);
});
document.addEventListener('focusout',e=>{if(ui.tab==='ayar'&&e.target.matches&&e.target.matches('input'))setTimeout(soon,50)});
$('#sheet').addEventListener('click',e=>{if(e.target.id==='sheet'&&!(ui.sh&&ui.sh.kind==='who'&&ui.sh.first))closeSheet()});
document.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&e.target.id==='gcode'){tryCode(e.target.value);return}
  if(e.key==='Escape'&&!$('#sheet').hidden){closeSheet();return}
  if(ui.tab!=='oyun'||!$('#sheet').hidden||(e.target.matches&&e.target.matches('input,textarea')))return;
  if(/^[0-9]$/.test(e.key)){key(e.key);e.preventDefault()}
  else if(e.key==='Backspace'){key('⌫');e.preventDefault()}
});
addEventListener('online',status);addEventListener('offline',status);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){beat(true);status()}});
setInterval(()=>beat(true),120e3);
setInterval(()=>{const l=$('#live');if(l)l.textContent=liveLine()},30e3);
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEv=e;if(ui.tab==='ayar')render()});

/* ---------- connect ---------- */
/* Kutuya link, mesajın tamamı ya da *kalın* kod yapıştırılsa da içinden kodu alır. */
function norm(c){
  c=String(c||'').trim().toLowerCase();
  const k=c.lastIndexOf('m=');if(k>=0)c=c.slice(k+2).trim().split(/\s/)[0];else if(/[:\n]/.test(c))c=c.split(/[:\n]/).filter(x=>x.trim()).pop()||'';
  return c.trim().replace(/[\s_\u2010-\u2015\u2212\u00ad]+/g,'-').replace(/[^a-z0-9-]/g,'').replace(/-+/g,'-').replace(/^-|-$/g,'');
}
const SAFE='bric.safe',OKK='bric.ok';
const safeOn=()=>Date.now()-(+LS.get(SAFE)||0)<7*864e5;
let stage='',lastErr='',watch=0,linked=false;
function tryCode(c){
  c=norm(c);if(!c){gateView('Masa kodunu yazın.');return}
  if(masa){try{sessionStorage.setItem('bric.try',c)}catch(e){}location.replace(location.pathname);return}
  connect(c);
}
function badCode(){if(LS.get('bric.masa')===masa)LS.del('bric.masa');try{sessionStorage.setItem('bric.err','1')}catch(e){}location.replace(location.pathname)}
function good(){if(linked)return;linked=true;clearTimeout(watch);LS.set('bric.masa',masa);if(!safeOn())LS.set(OKK,'1');document.body.classList.remove('gate')}
/* Bağlantı kurulamazsa sessizce beklemek yerine nedeni gösterir. Bu telefonda hiç bağlanılamadıysa
   önce uyumlu kip (telefon hafızasını kullanmadan, basit bağlantıyla) kendiliğinden denenir. */
function stuck(){
  if(linked)return;
  if(navigator.onLine&&!LS.get(OKK)&&!safeOn()){LS.set(SAFE,String(Date.now()));try{sessionStorage.setItem('bric.try',masa)}catch(e){}location.reload();return}
  document.body.classList.add('gate');setStat('Bağlanamadı','off');
  const os=(navigator.userAgent.match(/OS (\d+_\d+)/)||[])[1];
  $('#view').className='';
  $('#view').innerHTML=`<div class="gatebox card"><h2>Bağlanamadı</h2><p class="hint">${navigator.onLine?'Bu telefon veritabanına ulaşamıyor. VPN, reklam engelleyici ya da iCloud Özel Geçiş açıksa kapatın; Wi-Fi ile mobil veri arasında geçiş yapıp tekrar deneyin.':'İnternet bağlantısı yok. Bağlanınca tekrar deneyin.'}</p><p class="hint">Ayrıntı: ${esc(stage)}${lastErr?' · '+esc(lastErr):' · yanıt yok'}${os?' · iOS '+esc(os.replace('_','.')):''}${safeOn()?' · uyumlu kip':''}</p><button class="big" data-act="retry" style="width:100%">Tekrar dene</button><button class="ghost3" data-act="recode" style="width:100%;margin-top:10px">Kodu yeniden gir</button></div>`;
}
function fail(e){console.error(e);lastErr=(e&&(e.code||e.message))||'bilinmeyen hata';if(navigator.onLine&&!linked){clearTimeout(watch);stuck()}}
function connect(code){
  masa=code;document.body.classList.remove('gate');
  $('#view').innerHTML='<p class="loading">Bağlanıyor…</p>';setStat('Bağlanıyor','wait');
  watch=setTimeout(stuck,safeOn()?20000:12000);stage='giriş';
  try{
    const app=initializeApp(firebaseConfig),safe=safeOn();let auth;
    if(safe){db=initializeFirestore(app,{experimentalForceLongPolling:true});auth=initializeAuth(app,{persistence:[browserLocalPersistence,inMemoryPersistence]})}
    else{
      try{db=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})})}
      catch(e){db=initializeFirestore(app,{})}
      auth=getAuth(app);
    }
    onAuthStateChanged(auth,u=>{if(u&&!listening){stage='veri okuma';try{listen()}catch(e){fail(e)}}});
    signInAnonymously(auth).catch(e=>{if(!auth.currentUser)fail(e)});
  }catch(e){fail(e)}
}
function listenRubs(){
  if(unsubR)unsubR();
  unsubR=onSnapshot(query(col('rubbers'),where('date','>=',(new Date().getFullYear()-1)+'-01-01')),{includeMetadataChanges:true},snap=>{
    const n={},tr={};snap.forEach(d=>{const o=Object.assign({id:d.id},d.data());(o.del?tr:n)[d.id]=o});
    rubs=n;trash=tr;pending=snap.metadata.hasPendingWrites;rebuild();
    if(!ready&&!snap.metadata.fromCache)ready=true;
    if(!ready&&snap.size)ready=true;
    status();soon();
    if(ready&&!hk){hk=true;setTimeout(housekeep,4000)}
  },e=>{console.error(e);setStat('Okuma hatası: '+(e.code||''),'off')});
  setTimeout(()=>{if(!ready){ready=true;soon()}},6000);
}
function listen(){
  listening=true;
  onSnapshot(AYAR(),snap=>{
    if(!snap.exists()){
      if(!snap.metadata.fromCache)badCode();
      return;
    }
    good();
    const d=snap.data();
    S.players=d.players||[];S.carry=d.carry||{};S.lastBackup=d.lastBackup||null;S.yedek=d.yedek||{};
    S.carryYear=d.carryYear||S.carryYear;
    if(!unsubR)listenRubs();
    if(!me.id&&$('#sheet').hidden&&S.players.length)whoSheet(true);
    soon();
  },e=>{setStat('Okuma hatası: '+(e.code||''),'off');fail(e)});
  onSnapshot(col('presence'),snap=>{pres={};snap.forEach(d=>{pres[d.id]=d.data()});const l=$('#live');if(l)l.textContent=liveLine()},()=>{});
  beat(true);
}

/* ---------- boot ---------- */
startAwake(()=>{const p=$('#awk');if(p)p.textContent=awkTxt()});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
(()=>{
  const h=new URLSearchParams(location.hash.slice(1));
  let err=false,tr='';try{err=sessionStorage.getItem('bric.err')==='1';tr=sessionStorage.getItem('bric.try')||'';sessionStorage.removeItem('bric.err');sessionStorage.removeItem('bric.try')}catch(e){}
  const code=norm(tr||h.get('m')||LS.get('bric.masa'));
  if(code&&!err)connect(code);
  else gateView(err?'Bu kod tutmadı. WhatsApp mesajındaki kodu tireleriyle birlikte yazın ya da mesajdaki linki buraya yapıştırın.':'');
})();
window.__bric={analyze,dayTable,genel,S,get rubs(){return rubs}};
