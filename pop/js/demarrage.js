const LURL={jspdf:"https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",jszip:"https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",three:"https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"},LP={},LOK={jspdf:function(){return !!window.jspdf},jszip:function(){return !!window.JSZip},three:function(){return !!window.THREE}};
function lib(n){if(LOK[n]())return Promise.resolve();if(LP[n])return LP[n];LP[n]=new Promise(function(res,rej){var s=document.createElement("script");s.src=LURL[n];s.onload=res;s.onerror=function(){delete LP[n];rej(new Error("module "+n))};document.head.appendChild(s)});return LP[n]}
function ensure(fn,libs){return function(){var a=arguments,need=libs.filter(function(n){return !LOK[n]()});if(!need.length)return fn.apply(null,a);toast("Chargement du module…");return Promise.all(need.map(lib)).then(function(){return fn.apply(null,a)},function(){toast("Module indisponible : vérifiez votre connexion Internet")})}}
const _exp=exp;exp=function(f){return ensure(_exp,f=="csv"?[]:f=="pdf"?["jspdf"]:["jszip"])(f)};
cardPdf=ensure(cardPdf,["jspdf"]);badgesPdf=ensure(badgesPdf,["jspdf"]);authPdf=ensure(authPdf,["jspdf"]);recPdf=ensure(recPdf,["jspdf"]);cloPdf=ensure(cloPdf,["jspdf"]);
const _m3=mount3D;mount3D=function(){if(!document.querySelector("#m3c"))return;if(!window.THREE){var i=document.querySelector("#m3i");if(i)i.textContent="Chargement de la carte 3D…";lib("three").then(function(){if(view=="stats"&&CT.par=="map")_m3()},function(){var j=document.querySelector("#m3i");if(j)j.textContent="Carte 3D indisponible (connexion Internet requise)."});return}_m3()};


metaFix();hashCfg();applyPub();
draw();window.__boot=true;setTimeout(function(){lib("jspdf").catch(function(){})},3000);
if("serviceWorker"in navigator&&/^https?:$/.test(location.protocol))navigator.serviceWorker.register("./sw.js").catch(function(){});
