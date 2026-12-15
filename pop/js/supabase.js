const sbFromRec=r=>({code:r.code,user_id:r.uid||undefined,pel:r.pel||"POPENGUINE",ed:+r.ed,nom:r.nom,prenom:r.prenom,sexe:r.sexe||"",dob:r.dob,tel:r.tel,wa:r.wa||"",loc:r.loc||"",email:r.email||"",parish_id:+r.par||0,ceb:r.ceb||"",groupe:r.groupe||"",transport:r.transport||"bus",heb:!!r.heb,repas:!!r.repas,mob:!!r.mob,enf:!!r.enf,allerg:r.allerg||"",trait:r.trait||"",cu:r.cu||"",culien:r.culien||"",cutel:r.cutel||"",cu2:r.cu2||"",piece:r.piece||"",piecen:r.piecen||"",geo:r.geo||null,tut:r.tut||null,photo:r.photo||null,paiement:r.paiement||"especes",dpay:r.dpay||null,statut:r.statut||"en_attente",motif:r.motif||"",created_at:r.at||new Date().toISOString()});
const sbToRec=r=>{const rec=cln(Object.assign({},r,{par:r.parish_id,at:r.created_at}),true);if(rec&&r.user_id)rec.uid=r.user_id;return rec};
async function sbReadAll(tableName){const rows=[];for(let offset=0;;offset+=1000){const page=await PelerDatabase.read(tableName,{limit:1000,offset});rows.push(...page);if(page.length<1000)return rows}}
async function sbTest(){try{const rows=await PelerDatabase.read("pelerinages_config",{columns:"id",limit:1});toast("✅ API Supabase accessible ("+rows.length+" configuration visible)")}catch(e){toast("❌ Supabase : "+e.message)}}
async function sbPush(){if(!G("Envoi vers Supabase"))return;if(!ACT||!ACT.auth){toast("Connectez-vous avec un compte Supabase Auth autorisé avant la synchronisation.");return}try{toast("Synchronisation vers Supabase…");const p=pubOf(),t=TAR(p.pel),w=winOf(p.pel,p.ed),ei=edI(p.ed,p.pel);
await PelerDatabase.upsert("pelerinages_config",[{id:1,pub_pel:p.pel,pub_ed:p.ed,vmode:vmode(),photo_req:photoReq(),site_url:META.site||"",open_p:META.openP||{},updated_by:ACT.nom||""}],"id");
await PelerDatabase.upsert("edition_settings",[{pel:p.pel,ed:p.ed,dates:ei.dates||"",theme:ei.theme||"",win_on:!!w.on,win_start:w.start||null,win_end:w.end||null,tar_badge:+t.badge||0,tar_transport:+t.transport||0,tar_hebergement:+t.hebergement||0,tar_repas:+t.repas||0}],"pel,ed");
if(DB.length){const rows=DB.map(sbFromRec);for(let i=0;i<rows.length;i+=100)await PelerDatabase.upsert("pilgrims",rows.slice(i,i+100),"code")}
const pays=(META.pay||[]).filter(e=>DB.some(r=>r.code==e.code)).map(e=>({code:e.code,paid_at:e.date,type:e.type||"inscription",montant:e.montant,mode:e.mode,ref:e.ref||"",note:e.note||"",nid:+e.nid||0,auto:!!e.auto,verif:!!e.verif,ann:!!e.ann,by_user:e.by||"",vby:e.vby||""}));
if(pays.length){for(let i=0;i<pays.length;i+=100)await PelerDatabase.upsert("payments",pays.slice(i,i+100),"code,paid_at,montant,mode,ref")}
toast("✅ Envoyé vers Supabase : "+DB.length+" inscrit(s), "+pays.length+" paiement(s)")}catch(e){toast("❌ Supabase : "+e.message)}}
async function sbPull(){if(!ACT||!ACT.auth){toast("Connectez-vous à Supabase Auth avant de récupérer les données.");return}try{toast("Récupération depuis Supabase…");
const rows=await sbReadAll("pilgrims"),pays=await sbReadAll("payments");
let add=0,upd=0,padd=0;(rows||[]).forEach(raw=>{const r=sbToRec(raw);if(!r)return;const i=DB.findIndex(x=>x.code==r.code);if(i<0){DB.push(r);add++}else{DB[i]=r;upd++}});
(pays||[]).forEach(e=>{if(!e||!e.code||!e.montant||!e.paid_at)return;if(META.pay.some(x=>x.code==e.code&&x.date==e.paid_at&&x.montant==e.montant&&x.mode==e.mode&&x.ref==(e.ref||"")))return;META.pay.push({id:++META.seq,date:e.paid_at,code:e.code,type:e.type||"inscription",montant:e.montant,mode:e.mode,ref:e.ref||"",note:e.note||"",nid:+e.nid||0,auto:!!e.auto,verif:!!e.verif,ann:!!e.ann,by:e.by_user||"",vby:e.vby||""});padd++});
if(add||upd)save();if(padd)saveM();draw();toast("✅ Supabase : "+add+" ajouté(s), "+upd+" mis à jour, "+padd+" paiement(s)")}catch(e){toast("❌ Supabase : "+e.message)}}
let MY_REGS=[],MY_LOADING=false;
async function loadMyRegistrations(redraw){if(!ACT||!ACT.auth||ACT.role!=="pelerin")return;MY_LOADING=true;try{const rows=await PelerDatabase.read("pilgrims",{filters:{user_id:ACT.id},order:{column:"created_at",ascending:false},limit:200}),pays=await PelerDatabase.read("payments",{columns:"code,paid_at,type,montant,mode,ref,note,nid,auto,verif,ann,by_user,vby",limit:500});MY_REGS=(rows||[]).map(sbToRec).filter(Boolean);(pays||[]).forEach(e=>{if(!e||!e.code||!e.montant||!e.paid_at)return;const key=x=>x.code==e.code&&x.date==e.paid_at&&x.montant==e.montant&&x.mode==e.mode&&x.ref==(e.ref||"");if(META.pay.some(key))return;META.seq=(+META.seq||0)+1;META.pay.push({id:META.seq,date:e.paid_at,code:e.code,type:e.type||"inscription",montant:e.montant,mode:e.mode,ref:e.ref||"",note:e.note||"",nid:+e.nid||0,auto:!!e.auto,verif:!!e.verif,ann:!!e.ann,by:e.by_user||"",vby:e.vby||""})});if(pays&&pays.length)saveM()}catch(error){console.error(error);if(redraw)toast("Mes inscriptions : "+error.message)}finally{MY_LOADING=false;if(redraw&&window.__boot&&view==="mes")draw()}}
function openMine(code){const r=MY_REGS.find(x=>x.code===code);if(!r){toast("Inscription introuvable.");return}cons=r;msg="";view="cons";tg(0);draw();scrollTo(0,0)}
function pMes(){
  if(!ACT||!ACT.auth){ view='login'; return pLogin0(); }
  const rows=(MY_REGS||[]).slice().sort((a,b)=>((b.at||'').localeCompare(a.at||'')));
  const pays = rows.flatMap(r => (r.pays||[]).filter(p=>!p.ann).map(p=>Object.assign({},p,{code:r.code, nom:full(r), ed:r.ed})));
  const total = pays.reduce((sum,p)=>sum+(+p.montant||0),0);
  return `<div class="card"><h2>👤 Mon espace pèlerin</h2>
    <p class="mu">Bienvenue, <b>${esc(ACT.nom||ACT.login||'')}</b>. Retrouvez ici vos informations, inscriptions et paiements.</p>
    <div class="row"><button class="btn sec" onclick="nav_('profil')">Mon profil</button><button class="btn sec" onclick="loadMyRegistrations()">Actualiser</button><button class="btn" onclick="nav_('ins')">Nouvelle inscription</button></div>
  </div>
  <div class="card"><h3>Mes inscriptions</h3>
    ${rows.length?`<table class="tb"><thead><tr><th>Code</th><th>Nom</th><th>Édition</th><th>Statut</th><th></th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.code)}</b></td><td>${esc(full(r))}</td><td>${esc((PELS[r.pel]||{}).court||r.pel)} ${r.ed}</td><td>${esc(r.statut||'')}</td><td style="white-space:nowrap"><button class="btn sm" onclick="openMine('${r.code}')">🔎 Suivre</button> <button class="btn sm sec" onclick="cardPdf(MY_REGS.find(function(x){return x.code==='${r.code}'}))">🪪 Badge</button></td></tr>`).join('')}</tbody></table>`:`<p class="mu">${MY_LOADING?'Chargement...':'Aucune inscription liée à ce compte pour le moment.'}</p>`}</div>
  <div class="card"><h3>Mes paiements</h3>
    ${pays.length?`<p class="mu">Total enregistré : <b>${money(total)}</b></p><table class="tb"><thead><tr><th>Date</th><th>Inscription</th><th>Type</th><th>Montant</th><th>Mode</th></tr></thead><tbody>${pays.map(p=>`<tr><td>${esc((p.date||'').slice(0,10))}</td><td>${esc(p.code)}</td><td>${esc(p.type||'inscription')}</td><td>${money(+p.montant||0)}</td><td>${esc(p.mode||'')}</td></tr>`).join('')}</tbody></table>`:`<p class="mu">Aucun paiement enregistré pour le moment.</p>`}</div>
  <div class="card"><h3>Informations pèlerinage</h3><p class="mu">Consultez les informations pratiques et l’historique du pèlerinage.</p><div class="row"><button class="btn sec" onclick="nav_('help')">Aide & contact</button><button class="btn sec" onclick="nav_('ins')">S'inscrire à une édition</button></div></div>`;
}

function pProfil(){
  if(!ACT||!ACT.auth) return pLogin0();
  const name = esc(ACT.nom||'');
  const email = esc(ACT.email||ACT.login||'');
  const phone = esc(ACT.phone||'');
  const prenom = esc(ACT.prenom||'');
  const nom = esc(ACT.nomFamille||'');
  return `<div class="card"><h2>🪪 Mon profil</h2>
    <p class="mu">Ces informations sont liées à votre compte. Seules les informations autorisées peuvent être modifiées.</p>
    <div class="g2">
      <label>Prénom<input id="pf-prenom" value="${prenom}"></label>
      <label>Nom<input id="pf-nom" value="${nom}"></label>
    </div>
    <label>Téléphone<input id="pf-phone" value="${phone}"></label>
    <label>Adresse e-mail<input value="${email}" disabled></label>
    <div id="pf-msg" class="err" aria-live="polite"></div>
    <div class="row"><button class="btn" onclick="saveMyProfile()">Enregistrer</button><button class="btn sec" onclick="logout()">Se déconnecter</button></div>
  </div>
  <div class="card"><h3>Mes inscriptions au pèlerinage</h3><p class="mu">Consultez vos inscriptions et vos paiements.</p><button class="btn sec" onclick="nav_('mes')">Ouvrir mes inscriptions</button></div>`;
}

async function saveMyProfile(){
  const msg=$("#pf-msg"); if(msg) msg.textContent='';
  if(!ACT||!ACT.auth){ nav_('login'); return; }
  const prenom=($("#pf-prenom").value||'').trim();
  const nom=($("#pf-nom").value||'').trim();
  const phone=($("#pf-phone").value||'').trim();
  if(prenom.length<2||nom.length<2){ if(msg) msg.textContent='Prénom et nom requis.'; return; }
  try{
    await PelerDatabase.update('staff_profiles', {
      display_name: (prenom+' '+nom).trim(),
      prenom, nom, phone,
      updated_at: new Date().toISOString()
    }, { user_id: ACT.id });
    ACT.prenom=prenom; ACT.nomFamille=nom; ACT.phone=phone; ACT.nom=(prenom+' '+nom).trim();
    toast('Profil enregistré');
    draw();
  }catch(e){ if(msg) msg.textContent=e.message||'Enregistrement impossible.'; }
}
