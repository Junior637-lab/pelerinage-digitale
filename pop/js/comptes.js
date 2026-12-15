const META=(()=>{try{const v=JSON.parse(localStorage.getItem(MK())||"null");if(v)return v}catch(e){}return{open:true,tar:{badge:0,transport:0,hebergement:0,repas:0},ceb:[],acc:[]}})();
META.acc=META.acc||[];
let ACT=null,authRecoveryMode=false,pendingSupabaseUser=null;
const saveM=()=>{try{localStorage.setItem(MK(),JSON.stringify(META));return true}catch(e){if(typeof toast=="function")toast("Stockage plein : faites une sauvegarde immédiatement !");return false}};
let cp="";

// Central login: all visitors land on login.
const PUBLIC_ROUTES=new Set(["login"]);
const ADMM=[["dash","🏠","Tableau de bord"],["insc","🧑‍🤝‍🧑","Pèlerins & inscriptions"],["badges","🪪","Badges des pèlerins"],["struct","⛪","Structures ecclésiales"],["trans","🚌","Transport"],["pay","💳","Paiements"],["cards","📄","Documents & exports"],["stats","📊","Statistiques"],["xchg","🔄","Échanges & sauvegarde"],["set","⚙️","Paramètres"]];
const PELM=[["mes","👤","Mon espace"],["profil","🪪","Mon profil"],["ins","📝","Inscription pèlerinage"],["help","ℹ️","Aide"]];
const TT={home:"Accueil",ins:"Inscription",cons:"Mon suivi",mes:"Mon espace",profil:"Mon profil",login:"Connexion",dash:"Tableau de bord",insc:"Pèlerins & inscriptions",struct:"Structures ecclésiales",trans:"Transport",pay:"Paiements",cards:"Documents & exports",badges:"Badges des pèlerins",hist:"Histoire du pèlerinage",help:"Aide & contact",xchg:"Échanges & sauvegarde",stats:"Statistiques",set:"Paramètres"};
const ONLY_ADMIN=["struct","set"],isAdm=v=>ADMM.some(m=>m[0]==v);
const tg=f=>document.body.classList.toggle("open",f===undefined?undefined:!!f);

function isAuthed(){ return !!(ACT && ACT.auth && ACT.role); }
function defaultViewForRole(role){ return role==="pelerin" ? "mes" : "dash"; }

function nav_(v){
  if(!PG[v]) return;
  if(!isAuthed() && v!=="login"){ view="login"; msg=""; tg(0); draw(); scrollTo(0,0); return; }
  if(isAuthed() && ACT.role==="pelerin" && isAdm(v)){ view="mes"; toast("Accès réservé aux administrateurs."); tg(0); draw(); scrollTo(0,0); return; }
  if(isAuthed() && ACT.role!=="pelerin" && ["mes","profil"].includes(v)){ view="dash"; tg(0); draw(); scrollTo(0,0); return; }
  view=v; msg="";
  if(v==="ins" && typeof me==="number" && !D.par && !done){ D.par=String(me); D.doy=pf(me).d; }
  if(v==="login" && isAuthed()) view=defaultViewForRole(ACT.role);
  tg(0); draw(); scrollTo(0,0);
}

async function logout(){
  if((ACT&&ACT.auth)||pendingSupabaseUser){
    try{ await PelerAuth.signOut(); }catch(error){ toast("Déconnexion impossible : "+error.message); return; }
  }
  me=null; ACT=null; pendingSupabaseUser=null; authRecoveryMode=false;
  try{ sessionStorage.removeItem("pop_pending_role"); sessionStorage.removeItem("pop_pending_name"); if(typeof MY_REGS!=="undefined") MY_REGS=[]; }catch(e){}
  view="login"; tg(0); draw();
}

const hx=async s=>{if(!window.crypto||!crypto.subtle)throw new Error("Contexte sécurisé (HTTPS ou localhost) requis.");return[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,"0")).join("")};
const PASS_ITER=210000,hexBytes=a=>Array.from(a,b=>b.toString(16).padStart(2,"0")).join(""),newSalt=()=>hexBytes(crypto.getRandomValues(new Uint8Array(16))),validPwHash=h=>/^(?:[0-9a-f]{64}|p2\$210000\$[0-9a-f]{64})$/i.test(String(h||"")),validPwRecord=(h,s)=>validPwHash(h)&&(String(h).startsWith("p2$")?/^[0-9a-f]{32}$/i.test(String(s||"")):String(s||"").length>=6);
async function hashPw(password,salt){if(!window.crypto||!crypto.subtle)throw new Error("Contexte sécurisé (HTTPS ou localhost) requis.");const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]),bytes=new Uint8Array((salt.match(/.{2}/g)||[]).map(x=>parseInt(x,16))),bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:bytes,iterations:PASS_ITER,hash:"SHA-256"},key,256);return"p2$"+PASS_ITER+"$"+hexBytes(new Uint8Array(bits))}
let LF=0,LU=0;
const newAccId=()=>String(Date.now())+String(Math.floor(Math.random()*1e3)).padStart(3,"0");
async function mkAcc(login,nom,role,par,pw){const salt=newSalt();return{id:newAccId(),login:login.trim().toLowerCase(),nom:nom.trim(),role,par:par||null,salt,hash:await hashPw(pw,salt)}}

function appRedirectUrl(){
  const cfg=window.PELERINAGE_SUPABASE_CONFIG||{}, forced=String(cfg.appUrl||"").trim();
  if(forced){ try{ const u=new URL(forced); if(["http:","https:"].includes(u.protocol)) return u.toString(); }catch(e){} }
  const here=location.href.split("#")[0];
  return ["http:","https:"].includes(location.protocol)?here:undefined;
}

async function ensurePelerinProfile(user, extra){
  // Server-side RPC creates/keeps pelerin profile only. Never assigns admin.
  const meta=(user&&user.user_metadata)||{};
  const payload={
    p_nom: (extra&&extra.nom) || meta.nom || null,
    p_prenom: (extra&&extra.prenom) || meta.prenom || null,
    p_phone: (extra&&extra.phone) || meta.phone || null,
    p_display_name: (extra&&extra.display_name) || meta.display_name || meta.full_name || meta.name || null
  };
  try{ return await PelerAuth.rpc("ensure_pelerin_profile", payload); }catch(e){
    // Fallback for DBs where RPC not yet installed: read profile only; admin creation is blocked.
    console.warn("ensure_pelerin_profile indisponible:", e.message);
    return null;
  }
}

async function applySupabaseProfile(user, redraw){
  if(!user) return null;
  let profiles = await PelerDatabase.read("staff_profiles", {
    columns: "user_id,display_name,nom,prenom,phone,email,role,parish_id,status",
    filters: { user_id: user.id },
    limit: 1
  });
  let profile = profiles && profiles[0];

  if(!profile){
    const adminSignupPending = user.user_metadata && user.user_metadata.intended_admin_signup === true;
    if(!adminSignupPending){
      await ensurePelerinProfile(user);
      profiles = await PelerDatabase.read("staff_profiles", {
        columns: "user_id,display_name,nom,prenom,phone,email,role,parish_id,status",
        filters: { user_id: user.id },
        limit: 1
      });
      profile = profiles && profiles[0];
    }
  }

  if(!profile || profile.status !== "active" || !["admin","paroisse","pelerin"].includes(profile.role) || (profile.role==="paroisse" && !profile.parish_id)){
    ACT=null; me=null; pendingSupabaseUser=user; view="login";
    if(redraw!==false) draw();
    return null;
  }

  pendingSupabaseUser=null;
  ACT={id:user.id, nom:profile.display_name||[profile.prenom,profile.nom].filter(Boolean).join(" ")||user.email, login:user.email||"", role:profile.role, par:profile.parish_id, email:user.email||"", phone:profile.phone||"", prenom:profile.prenom||"", nomFamille:profile.nom||"", auth:true};

  if(profile.role==="pelerin"){
    me=null;
    if(typeof loadMyRegistrations==="function"){ try{ await loadMyRegistrations(false); }catch(err){ console.error(err); } }
    view = (view==="login" || !view) ? "mes" : (isAdm(view) ? "mes" : view);
  } else {
    me = profile.role==="admin" ? "all" : +profile.parish_id;
    view = (view==="login" || !view || ["mes","profil"].includes(view)) ? "dash" : view;
  }
  if(redraw!==false) draw();
  return ACT;
}

function pendingAuthNotice(){
  return pendingSupabaseUser ? `<div class="inf" style="margin-top:10px">Compte connecté (${esc(pendingSupabaseUser.email||"")}) mais aucun profil actif n'a été trouvé. Vérifiez que ce compte est autorisé ou contactez le responsable de la plateforme.
  <div class="row" style="margin-top:8px"><button class="btn sm danger" onclick="logout()">Se déconnecter</button></div></div>` : "";
}

async function login(){
  const e=$("#le"), email=($("#se").value||"").trim().toLowerCase(), password=$("#spw").value||"";
  clearGoogleSignupIntent();
  if(!email||!password){ e.textContent="Saisissez votre e-mail et votre mot de passe."; return; }
  if(Date.now()<LU){ e.textContent="Trop d'essais. Patientez "+Math.ceil((LU-Date.now())/1000)+" secondes."; return; }
  try{
    const result = await PelerAuth.signIn(email,password);
    const user = result && (result.user || (result.session && result.session.user));
    const profile = await applySupabaseProfile(user || (await PelerAuth.getUser()).user);
    LF=0;
    if(!profile){ e.textContent="Connexion réussie, mais profil non autorisé. Vérifiez votre e-mail ou contactez un administrateur."; return; }
    toast("Bienvenue, "+ACT.nom);
  }catch(error){
    LF++; if(LF>=5){LU=Date.now()+30000;LF=0;}
    e.textContent = friendlyAuthError(error, "Connexion impossible.");
    console.error("Login:", error);
  }
}

function clearGoogleSignupIntent(){try{sessionStorage.removeItem("pop_google_signup")}catch(error){console.warn("État de création Google temporaire inaccessible.",error)}}

async function finishSignupToLogin(message){
  await PelerAuth.signOut();
  ACT=null; me=null; pendingSupabaseUser=null; authRecoveryMode=false;
  view="login"; window.__authTab="login"; window.__authNotice=message;
  if(window.__boot)draw();
}

async function loginGoogle(signup){
  const e=$("#le");
  if(!PelerAuth || !PelerAuth.isAvailable()){ if(e) e.textContent="Google est indisponible hors ligne."; return; }
  try{
    if(signup) sessionStorage.setItem("pop_google_signup",signup==="admin"?"admin":"pelerin");
    else clearGoogleSignupIntent();
    await PelerAuth.signInWithGoogle(appRedirectUrl());
  }catch(error){
    if(signup) clearGoogleSignupIntent();
    if(e) e.textContent=error.message || "Connexion Google impossible.";
    toast("Connexion Google impossible : "+(error.message||""));
  }
}

function validEmail(v){ return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v||"").trim()); }
function validPhone(v){ const d=String(v||"").replace(/\D/g,""); return d.length>=9; }
function friendlyAuthError(error, fallback){
  const msg = String((error&& (error.message||error.error_description||error.msg)) || fallback || "Une erreur est survenue.").trim();
  const m = msg.toLowerCase();
  if(m.includes("user already registered") || m.includes("already been registered") || m.includes("already exists")) return "Un compte existe déjà avec cette adresse e-mail. Connectez-vous ou utilisez « Mot de passe oublié ».";
  if(m.includes("password should be") || m.includes("password is too weak") || m.includes("weak password")) return "Mot de passe refusé : " + msg;
  if(m.includes("invalid login credentials")) return "E-mail ou mot de passe incorrect.";
  if(m.includes("email not confirmed")) return "E-mail non confirmé. Vérifiez votre boîte mail puis cliquez sur le lien de confirmation.";
  if(m.includes("signups not allowed") || m.includes("signup is disabled")) return "La création de compte est désactivée dans Supabase (Authentication > Providers > Email).";
  if(m.includes("rate limit") || m.includes("too many requests")) return "Trop de tentatives. Patientez quelques minutes puis réessayez.";
  return msg;
}

async function signUpAdmin(){
  const err=$("#ad-error"), ok=$("#ad-ok"); err.textContent=""; ok.textContent="";
  const prenom=($("#ad-prenom").value||"").trim();
  const nom=($("#ad-nom").value||"").trim();
  const email=($("#ad-email").value||"").trim().toLowerCase();
  const phone=($("#ad-phone").value||"").trim();
  const pw=$("#ad-pw").value||"";
  const pw2=$("#ad-pw2").value||"";
  const cgu=$("#ad-cgu").checked;
  if(prenom.length<2||nom.length<2){ err.textContent="Indiquez votre prénom et votre nom."; return; }
  if(!validEmail(email)){ err.textContent="Adresse e-mail invalide."; return; }
  if(pw.length<10){ err.textContent="Le mot de passe doit contenir au moins 10 caractères."; return; }
  if(pw!==pw2){ err.textContent="Les deux mots de passe ne correspondent pas."; return; }
  if(!cgu){ err.textContent="Vous devez accepter les conditions d'utilisation."; return; }
  try{
    const created = await PelerAuth.signUp(email, pw, { display_name:(prenom+" "+nom).trim(), prenom, nom, phone });
    let session = created && created.session;
    let user = created && created.user;
    if(!session){
      try { const signed = await PelerAuth.signIn(email,pw); session=signed&&signed.session; user=signed&&signed.user; }
      catch(e){ ok.textContent="Compte créé. Confirmez votre e-mail puis reconnectez-vous pour finaliser la création admin."; toast("Confirmez votre e-mail puis reconnectez-vous."); return; }
    }
    await PelerAuth.rpc("bootstrap_first_admin", { p_display_name: (prenom+" "+nom).trim() });
    const profile = await applySupabaseProfile(user || session.user);
    if(profile){ toast("Compte administrateur créé. Bienvenue, "+ACT.nom); }
    else { ok.textContent="Compte créé. Reconnectez-vous."; }
  }catch(error){
    const raw = (error&&error.message)||"";
    if(raw.includes('administrateur existe déjà')){ err.textContent = "Un administrateur existe déjà. Demandez à un administrateur existant de vous attribuer le rôle (Supabase)."; return; }
    err.textContent = friendlyAuthError(error, "Création du compte administrateur impossible.");
    console.error("Signup admin:", error);
  }
}

async function signUpPilgrim(){
  const err=$("#su-error"), ok=$("#su-ok"); err.textContent=""; ok.textContent="";
  const prenom=($("#su-prenom").value||"").trim();
  const nom=($("#su-nom").value||"").trim();
  const email=($("#su-email").value||"").trim().toLowerCase();
  const phone=($("#su-phone").value||"").trim();
  const pw=$("#su-pw").value||"";
  const pw2=$("#su-pw2").value||"";
  const cgu=$("#su-cgu").checked;
  if(prenom.length<2||nom.length<2){ err.textContent="Indiquez votre prénom et votre nom."; return; }
  if(!validEmail(email)){ err.textContent="Adresse e-mail invalide."; return; }
  if(!validPhone(phone)){ err.textContent="Numéro de téléphone invalide."; return; }
  if(pw.length<10){ err.textContent="Le mot de passe doit contenir au moins 10 caractères."; return; }
  if(pw!==pw2){ err.textContent="Les deux mots de passe ne correspondent pas."; return; }
  if(!cgu){ err.textContent="Vous devez accepter les conditions d'utilisation."; return; }
  try{
    clearGoogleSignupIntent();
    const created = await PelerAuth.signUp(email, pw, { display_name:(prenom+" "+nom).trim(), prenom, nom, phone, role:"pelerin" });
    let session = created && created.session;
    let user = created && created.user;
    if(!session){
      window.__authTab="login";
      window.__authNotice="Compte pèlerin créé. Vérifiez votre e-mail pour confirmer votre adresse, puis connectez-vous.";
      draw();
      toast("Compte pèlerin créé. Vérifiez votre e-mail.");
      return;
    }
    await ensurePelerinProfile(user || session.user, {nom, prenom, phone, display_name:(prenom+" "+nom).trim()});
    const profile = await applySupabaseProfile(user || session.user, false);
    if(!profile){ err.textContent="Compte créé, mais le profil pèlerin n'a pas pu être activé. Contactez un administrateur."; return; }
    if(profile.role==="pelerin"){
      await finishSignupToLogin("Compte pèlerin créé. Connectez-vous avec votre adresse e-mail et votre mot de passe.");
    }else{
      const role=profile.role==="admin"?"administrateur":"responsable de paroisse";
      await finishSignupToLogin("Cette adresse est déjà associée au rôle "+role+". Pour créer un compte pèlerin, utilisez une autre adresse.");
    }
  }catch(error){ err.textContent = friendlyAuthError(error, "Création du compte impossible."); console.error("Signup pèlerin:", error); }
}

async function requestAuthPasswordReset(){
  const e=$("#le"), email=($("#se").value||"").trim().toLowerCase();
  if(!email){ e.textContent="Saisissez d'abord votre adresse e-mail."; return; }
  try{
    await PelerAuth.resetPassword(email, appRedirectUrl());
    e.textContent="Si ce compte existe, un lien de réinitialisation lui sera envoyé.";
  }catch(error){ e.textContent = error.message || "Demande impossible."; }
}

async function saveRecoveredPassword(){
  const e=$("#le"), password=$("#new-auth-password").value||"";
  if(password.length<10){ e.textContent="Le mot de passe doit contenir au moins 10 caractères."; return; }
  try{
    await PelerAuth.updatePassword(password);
    authRecoveryMode=false;
    e.textContent="Mot de passe mis à jour. Vous pouvez vous connecter.";
    toast("Mot de passe mis à jour");
  }catch(error){ e.textContent = error.message || "Impossible de mettre à jour le mot de passe."; }
}

async function restoreSupabaseSession(){
  try{
    const result = await PelerAuth.getSession();
    const session = result && result.session;
    let googleSignup=null;
    try{ googleSignup=sessionStorage.getItem("pop_google_signup"); sessionStorage.removeItem("pop_google_signup"); }catch(e){}
    if(!session){ view="login"; return; }
    const profile=await applySupabaseProfile(session.user, false);
    if(googleSignup && profile){
      const notice=ACT.role==="pelerin"
        ?"Compte pèlerin prêt. Reconnectez-vous pour accéder à votre espace."
        :"Ce compte possède déjà un rôle actif. Reconnectez-vous pour accéder à votre espace.";
      await finishSignupToLogin(notice);
      return;
    }
  }catch(e){ console.error(e); view="login"; }
}

// Legacy local/offline account helpers kept for existing admin tools (not exposed in central login UI).
async function loginLocal(){ const e=$("#lle"); if(!window.crypto||!crypto.subtle){e.textContent="Connexion locale indisponible.";return} if(Date.now()<LU){e.textContent="Trop d'essais.";return} const l=($("#lg").value||"").trim().toLowerCase(),a=META.acc.find(x=>x.login==l),pw=$("#pw").value||"",ok=a&&validPwRecord(a.hash,a.salt)&&(String(a.hash).startsWith("p2$")?await hashPw(pw,a.salt)===a.hash:await hx(a.salt+pw)===a.hash); if(!ok){LF++; if(LF>=5){LU=Date.now()+30000;LF=0} e.textContent="Identifiant ou mot de passe incorrect.";return} ACT=a;me=a.role=="admin"?"all":+a.par;view="dash";draw();toast("Bienvenue, "+a.nom); }
async function setupAdmin(){ const e=$("#lle"),n=$("#sn").value||"",l=($("#sl").value||"").trim().toLowerCase(),w=$("#sp").value||""; if(n.trim().length<2||!/^[a-z0-9._-]{3,}$/.test(l)){e.textContent="Nom/identifiant invalide.";return} if(w.length<10){e.textContent="Mot de passe trop court.";return} if(w!==$("#sp2").value){e.textContent="Confirmation invalide.";return} const ac=await mkAcc(l,n,"admin",null,w); META.acc.push(ac); saveM(); ACT=ac; me="all"; view="dash"; draw(); toast("Compte local créé."); }
async function addAcc(){ if(!G("Création de compte"))return; const e=$("#ae"),n=$("#an").value||"",l=($("#al").value||"").trim().toLowerCase(),pa=$("#ap").value||"",w=$("#aw").value||""; if(n.trim().length<2||!/^[a-z0-9._-]{3,}$/.test(l)){e.textContent="Nom/identifiant invalide.";return} if(META.acc.some(a=>a.login==l)){e.textContent="Identifiant déjà utilisé.";return} if(!pa){e.textContent="Choisissez une paroisse.";return} if(w.length<10){e.textContent="Mot de passe trop court.";return} META.acc.push(await mkAcc(l,n,"paroisse",+pa,w)); saveM(); draw(); toast("Compte créé"); }
async function resetPw(id){ if(!G("Réinitialisation de mot de passe"))return; const a=META.acc.find(x=>x.id==id); if(!a) return; const w=prompt("Nouveau mot de passe (10 caractères minimum) :"); if(!w) return; if(w.length<10){toast("Mot de passe trop court");return} a.salt=newSalt(); a.hash=await hashPw(w,a.salt); saveM(); toast("Mot de passe modifié"); }
function delAcc(id){ if(!G("Suppression de compte"))return; const a=META.acc.find(x=>x.id==id); if(!a||(ACT&&ACT.id==a.id)){toast("Action impossible");return} if(!confirm("Supprimer ce compte ?"))return; META.acc=META.acc.filter(x=>x.id!=id); saveM(); draw(); }
