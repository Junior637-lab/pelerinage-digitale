const LP={},LOK={jspdf:function(){return !!window.jspdf},jszip:function(){return !!window.JSZip},three:function(){return !!window.THREE}};
function lib(n){if(LOK[n]())return Promise.resolve();if(LP[n])return LP[n];if(!window.PelerLegacyLibraries)return Promise.reject(new Error("Les dépendances de l’application ne sont pas initialisées."));LP[n]=window.PelerLegacyLibraries.load(n).catch(function(e){delete LP[n];throw e});return LP[n]}
function ensure(fn,libs){return function(){var a=arguments,need=libs.filter(function(n){return !LOK[n]()});if(!need.length)return fn.apply(null,a);toast("Chargement du module…");return Promise.all(need.map(lib)).then(function(){return fn.apply(null,a)},function(){toast("Module indisponible : vérifiez votre connexion Internet")})}}
const _exp=exp;exp=function(f){return ensure(_exp,f=="csv"?[]:f=="pdf"?["jspdf"]:["jszip"])(f)};
cardPdf=ensure(cardPdf,["jspdf"]);badgesPdf=ensure(badgesPdf,["jspdf"]);authPdf=ensure(authPdf,["jspdf"]);recPdf=ensure(recPdf,["jspdf"]);cloPdf=ensure(cloPdf,["jspdf"]);
const _m3=mount3D;mount3D=function(){if(!document.querySelector("#m3c"))return;if(!window.THREE){var i=document.querySelector("#m3i");if(i)i.textContent="Chargement de la carte 3D…";lib("three").then(function(){if(view=="stats"&&CT.par=="map")_m3()},function(){var j=document.querySelector("#m3i");if(j)j.textContent="Carte 3D indisponible (connexion Internet requise)."});return}_m3()};


if(PelerAuth.isAvailable())PelerAuth.onAuthStateChange(function(event){if(event=="PASSWORD_RECOVERY"){authRecoveryMode=true;view="login";if(window.__boot)draw()}});
function startApplication(){metaFix();hashCfg();applyPub();draw();window.__boot=true;setTimeout(function(){lib("jspdf").catch(function(){})},3000)}
if(PelerAuth.isAvailable())restoreSupabaseSession().catch(function(error){console.error(error);toast("Session Supabase non restaurée : "+error.message);view="login"}).finally(startApplication);
else{view="login";startApplication();toast("Supabase indisponible. Configurez Supabase pour vous connecter.")}
if("serviceWorker"in navigator&&/^https?:$/.test(location.protocol))navigator.serviceWorker.register("./sw.js").catch(function(){});
