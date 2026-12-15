function togglePw(id, btnId){
  const i=document.getElementById(id), b=btnId?document.getElementById(btnId):null;
  if(!i) return;
  const show=i.type==="password";
  i.type=show?"text":"password";
  if(b){ b.textContent=show?"Masquer":"Afficher"; b.setAttribute("aria-pressed", show?"true":"false"); }
}

function authTab(tab){
  window.__authTab = tab || "login";
  window.__authNotice = "";
  if(typeof draw==="function") draw();
}

function pAuth(){
  const tab = window.__authTab || "login";
  const recovery = !!authRecoveryMode;
  if(recovery){
    return `<div class="card auth-card"><h2>🔐 Nouveau mot de passe</h2>
      <p class="mu" style="margin-top:0">Choisissez un nouveau mot de passe pour votre compte.</p>
      <label>Nouveau mot de passe
        <div class="pw-wrap"><input id="new-auth-password" type="password" autocomplete="new-password"><button type="button" class="btn sm sec pw-toggle" id="tog-newpw" onclick="togglePw('new-auth-password','tog-newpw')">Afficher</button></div>
      </label>
      <div id="le" class="err"></div>
      <div class="row"><button class="btn" onclick="saveRecoveredPassword()">Enregistrer le mot de passe</button></div>
    </div>`;
  }

  const tabs = `<div class="seg auth-tabs" style="margin-top:0">
    <button class="${tab==='login'?'on':''}" onclick="authTab('login')">Connexion</button>
    <button class="${tab==='signup'?'on':''}" onclick="authTab('signup')">Créer un compte</button>
  </div>`;

  const loginCard = `<div class="card auth-card"><h2>🔐 Connexion</h2>
    <p class="mu" style="margin-top:0">Connectez-vous pour accéder à votre espace Pèlerinage Digitale (pèlerin ou administrateur).</p>
    ${tabs}
    ${window.__authNotice ? `<div class="inf" role="status">${esc(window.__authNotice)}</div>` : ""}
    ${pendingAuthNotice ? pendingAuthNotice() : ""}
    <button class="btn google" onclick="loginGoogle()" style="width:100%;margin-top:10px">🔵 Continuer avec Google</button>
    <div class="auth-divider"><span>ou</span></div>
    <label style="margin-top:0">Adresse e-mail<input id="se" type="email" autocomplete="username" onkeydown="if(event.key==='Enter')login()"></label>
    <label>Mot de passe
      <div class="pw-wrap"><input id="spw" type="password" autocomplete="current-password" onkeydown="if(event.key==='Enter')login()"><button type="button" class="btn sm sec pw-toggle" id="tog-spw" onclick="togglePw('spw','tog-spw')">Afficher</button></div>
    </label>
    <div id="le" class="err" aria-live="polite"></div>
    <div class="row"><button class="btn" onclick="login()">Se connecter</button><button class="btn sec" onclick="requestAuthPasswordReset()">Mot de passe oublié</button></div>
    <p class="mu" style="margin-top:12px">Pas encore de compte ? <button class="lk" onclick="authTab('signup')">Créer un compte</button></p>
  </div>`;

  const signupCard = `<div class="card auth-card"><h2>📝 Créer un compte</h2>
    <p class="mu" style="margin-top:0">Choisissez le type de compte.</p>
    ${tabs}
    <div class="auth-choice-grid">
      <button class="auth-choice ${window.__signupKind!=='admin'?'on':''}" onclick="window.__signupKind='pelerin';draw()">
        <b>🕊️ Compte pèlerin</b>
        <span class="mu">Inscription, suivi, profil et paiements.</span>
      </button>
      <button class="auth-choice ${window.__signupKind==='admin'?'on':''}" onclick="window.__signupKind='admin';draw()">
        <b>🛡️ Compte administrateur</b>
        <span class="mu">Accès au tableau de bord.</span>
      </button>
    </div>
    ${window.__signupKind==='admin' ? adminSignupCard() : `<button class="btn google" onclick="loginGoogle('pelerin')" style="width:100%;margin-top:10px">🔵 Créer un compte pèlerin avec Google</button><div class="auth-divider"><span>ou avec e-mail</span></div>${pilgrimSignupCard()}`}
    <p class="mu" style="margin-top:12px">Déjà inscrit ? <button class="lk" onclick="authTab('login')">Se connecter</button></p>
  </div>`;

  return tab === 'signup' ? signupCard : loginCard;
}

function pilgrimSignupCard(){
  return `<div class="auth-subcard">
    <h3 style="margin-top:0">Compte pèlerin</h3>
    <div class="two">
      <label>Prénom<input id="su-prenom" autocomplete="given-name" placeholder="Ex. Awa"></label>
      <label>Nom<input id="su-nom" autocomplete="family-name" placeholder="Ex. Diatta"></label>
    </div>
    <label>Adresse e-mail<input id="su-email" type="email" autocomplete="email" placeholder="exemple@email.com"></label>
    <label>Téléphone<input id="su-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="77 123 45 67"></label>
    <label>Mot de passe
      <div class="pw-wrap"><input id="su-pw" type="password" autocomplete="new-password"><button type="button" class="btn sm sec pw-toggle" id="tog-supw" onclick="togglePw('su-pw','tog-supw')">Afficher</button></div>
    </label>
    <label>Confirmer le mot de passe
      <div class="pw-wrap"><input id="su-pw2" type="password" autocomplete="new-password"><button type="button" class="btn sm sec pw-toggle" id="tog-supw2" onclick="togglePw('su-pw2','tog-supw2')">Afficher</button></div>
    </label>
    <label class="ck" style="margin-top:10px"><input id="su-cgu" type="checkbox"> <span>J'accepte les conditions d'utilisation et le traitement de mes données pour la gestion du pèlerinage.</span></label>
    <div id="su-error" class="err" aria-live="polite"></div>
    <div id="su-ok" class="ok" aria-live="polite"></div>
    <div class="row"><button class="btn" onclick="signUpPilgrim()">Créer mon compte pèlerin</button></div>
    <p class="mu">Après création, vous serez connecté à votre espace personnel (ou invité à confirmer votre e-mail selon la configuration Supabase).</p>
  </div>`;
}


function adminSignupCard(){
  return `<div class="auth-subcard">
    <h3 style="margin-top:0">Compte administrateur</h3>
    <p class="mu" style="margin-top:0">Créez un compte administrateur. Pour la sécurité, la création directe ne fonctionne que pour le <b>premier administrateur</b> (tant qu'aucun admin actif n'existe). Ensuite, un administrateur existant doit attribuer le rôle via Supabase.</p>
    <div class="two">
      <label>Prénom<input id="ad-prenom" autocomplete="given-name"></label>
      <label>Nom<input id="ad-nom" autocomplete="family-name"></label>
    </div>
    <label>Adresse e-mail<input id="ad-email" type="email" autocomplete="email"></label>
    <label>Téléphone (facultatif)<input id="ad-phone" type="tel" inputmode="tel" autocomplete="tel"></label>
    <label>Mot de passe
      <div class="pw-wrap"><input id="ad-pw" type="password" autocomplete="new-password"><button type="button" class="btn sm sec pw-toggle" id="tog-adpw" onclick="togglePw('ad-pw','tog-adpw')">Afficher</button></div>
    </label>
    <label>Confirmer le mot de passe
      <div class="pw-wrap"><input id="ad-pw2" type="password" autocomplete="new-password"><button type="button" class="btn sm sec pw-toggle" id="tog-adpw2" onclick="togglePw('ad-pw2','tog-adpw2')">Afficher</button></div>
    </label>
    <label class="ck" style="margin-top:10px"><input id="ad-cgu" type="checkbox"> <span>J'accepte les conditions d'utilisation.</span></label>
    <div id="ad-error" class="err" aria-live="polite"></div>
    <div id="ad-ok" class="ok" aria-live="polite"></div>
    <div class="row"><button class="btn" onclick="signUpAdmin()">Créer le compte administrateur</button></div>
  </div>`;
}

const pLogin0 = pAuth;

function pLogin(){
  return `<div class="auth-layout"><div class="auth-welcome"><img src="${LOGO}" alt=""><div><span>PLATEFORME DES PÈLERINAGES · CASAMANCE</span><h1>Bienvenue sur Pèlerinages Digital</h1><p>Préparez vos pèlerinages, suivez vos inscriptions et retrouvez vos badges au même endroit.</p></div></div>${pAuth()}</div>`;
}
