const DIO="Diocèse de Ziguinchor";
const MAPIMG=IMG.carte;
const LOGO=IMG.logo,LOGO_AR=1.066;
const edDates=y=>edI(y).dates;
const R=[["Ziguinchor",[["Cathédrale Saint Antoine de Padoue","Escale"],["Notre-Dame des Pauvres","Tilène"],["Saint Benoît","Néma"],["Notre-Dame de l’Annonciation","Niaguis"],["Conversion Saint Paul","Mandina"],["Saint Thomas d’Aquin","Kénia"],["Saint Joseph","Djifanghor"]]],
["Bignona",[["Notre-Dame de Lourdes","Bignona"],["Saint François d’Assise","Elana"],["Sainte Thérèse de l’Enfant Jésus","Balandine"],["Saint Martin de Porès","Diouloulou"],["Notre-Dame de la Joie","Kafountine"],["Saint Joseph Ouvrier","Coubalan"],["Saint Joseph","Soutou"],["Sainte Trinité","Kadiamor"],["Sainte Thérèse de l’Enfant Jésus","Affiniam"],["Sainte Anne","Thionck-Essyl"]]],
["Oussouye",[["Sainte Thérèse de l’Enfant Jésus","Oussouye"],["Sacré-Cœur","Mlomp"],["Saint Joseph Calasanz","Diembering"],["Saint Joseph","Niomoune"],["Notre-Dame du Très Saint Rosaire","Youtou"],["Saint Jean Baptiste","Cabrousse"],["Saint Yves et Sainte Claire","Elinkine"],["Saint Laurent","Eyoune"],["Sainte Famille","Diakène"]]],
["Brin",[["Notre-Dame de la Chandeleur","Brin"],["Marie-Reine du Monde","Nyassia"],["Saint Augustin","Lyndiane"],["Les Saints Martyrs de l’Ouganda","Colobane"],["Bon Pasteur","Enampore"]]]];
const P=[];R.forEach(([d,l])=>l.forEach(([n,loc])=>P.push({id:P.length+1,n,loc,d})));
const vpf=id=>{let v=null;try{v=(META.vp||[]).find(x=>x.id==id)}catch(e){}return v||{n:"Non précisée",loc:"—",d:"—"}},pf=id=>P.find(x=>x.id==id)||vpf(id),pn=id=>pf(id).n+" — "+pf(id).loc;

function getEditionPopenguine(a){return 138+(a-2026)}
function getEditionTemento(a){return a>=2025&&a<=2099?37+(a-2025):null}
function getEditionJMJ(a){return a>=2026&&a<=2099?41+(a-2026):null}
const PELS={
POPENGUINE:{code:"POPENGUINE",court:"Popenguine",libelle:"Pèlerinage marial de Popenguine",titre:"Popenguine Digital",kicker:"PÈLERINAGE MARIAL · POPENGUINE",sous:"Inscrivez-vous, suivez votre inscription et récupérez votre badge de pèlerin.",lieu:"Popenguine",icone:"⛪",b1:"PÈLERINAGE MARIAL DE",b2:"POPONGUINE",transport:"LIBRE",parentale:"std",duree:"LONGUE",geo:false,edFn:getEditionPopenguine,y0:2000,form:"long",hex:"#1d4f9f",acc:"#d4a72c",rgb:[29,79,159],pre:"POP-ZIG"},
JMJ:{code:"JMJ",court:"JMJ",libelle:"JMJ diocésaines de Ziguinchor",titre:"JMJ diocésaines",kicker:"JOURNÉES DIOCÉSAINES DE LA JEUNESSE",sous:"Les jeunes de Casamance se rassemblent : inscrivez-vous en quelques minutes.",lieu:"Casamance (diocèses et paroisses)",icone:"🔥",b1:"JMJ DIOCÉSAINES DE",b2:"ZIGUINCHOR",transport:"BUS",parentale:null,duree:"COURTE",geo:true,edFn:getEditionJMJ,y0:2026,form:"court",hex:"#c2410c",acc:"#f0b429",rgb:[194,65,12],pre:"JMJ"},
TEMENTO:{code:"TEMENTO",court:"Témento",libelle:"Pèlerinage interdiocésain de Témento",titre:"Pèlerinage de Témento",kicker:"NOTRE-DAME DE LA PAIX · TÉMENTO",sous:"Rejoignez le sanctuaire Notre-Dame de la Paix : inscription rapide, transport en bus.",lieu:"Sanctuaire Notre-Dame de la Paix, Témento",icone:"🕊️",b1:"PÈLERINAGE INTERDIOCÉSAIN DE",b2:"TÉMENTO",transport:"BUS",parentale:null,duree:"COURTE",geo:true,edFn:getEditionTemento,y0:2025,form:"court",hex:"#1f7a4d",acc:"#e0b341",rgb:[31,122,77],pre:"TEM"},
ENFANTS:{code:"ENFANTS",court:"Enfants",libelle:"Pèlerinage des enfants",titre:"Pèlerinage des Enfants",kicker:"NOTRE-DAME DE LA MISSION · ÉLINKINE",sous:"Inscrivez votre enfant (5 à 18 ans) au sanctuaire marial d’Élinkine.",lieu:"Sanctuaire marial Notre-Dame de la Mission d’Élinkine",icone:"⭐",b1:"PÈLERINAGE DES ENFANTS",b2:"ÉLINKINE",transport:"BUS",parentale:"enfants",duree:"COURTE",geo:false,ageMin:5,ageMax:18,edFn:null,y0:2026,form:"enfants",hex:"#0e8aa8",acc:"#f4a62a",rgb:[14,138,168],pre:"ENF"}};
const PEL_KEYS=["POPENGUINE","JMJ","TEMENTO","ENFANTS"],PALS={POPENGUINE:["#1d4f9f","#d4a72c","#4aa3df","#8fb8e8","#7a5af8","#c2410c","#2a9d8f","#6b7f8e"],JMJ:["#c2410c","#f0b429","#8f2f08","#f59e0b","#1d4f9f","#7a5af8","#2a9d8f","#6b7f8e"],TEMENTO:["#1f7a4d","#e0b341","#5cb88a","#14573a","#1d4f9f","#c2410c","#7a5af8","#6b7f8e"],ENFANTS:["#0e8aa8","#f4a62a","#4fc3e0","#0a6580","#7a5af8","#c2410c","#1f7a4d","#6b7f8e"]};
let view="login";
let PEL=(()=>{let v=null;try{const q=new URLSearchParams(location.search).get("pel");if(q)v=q.toUpperCase()}catch(e){}try{if(!v)v=localStorage.getItem("pop_pel")}catch(e){}return PELS[v]?v:"POPENGUINE"})();
const edNo=(y,pel)=>{const c=PELS[pel||PEL];return c&&c.edFn?c.edFn(+y):null};
const edYears=pel=>{const y0=PELS[pel||PEL].y0,o=[];for(let y=y0;y<=2099;y++)o.push(y);return o};
const edOpts=pel=>edYears(pel).map(y=>[y,(edNo(y,pel)?edNo(y,pel)+"e édition — ":"Année ")+y]);
const inPel=r=>(r.pel||"POPENGUINE")==PEL;
let ED=edOpts(PEL);const edL=(y,pel)=>{const n=edNo(y,pel);return n?n+"e édition":"Année "+y};
const TR=[["bus","Bus"],["bateau","Bateau"]],trL=v=>v=="bus"?"Bus":"Bateau";
const PAY=[["especes","Espèces"],["wave","Wave"],["orange_money","Orange Money"],["autre","Autre"]],payL=v=>(PAY.find(p=>p[0]==v)||[])[1]||"—";
const C=["var(--c1)","var(--c2)","var(--c3)","var(--c4)"],PAL=["#1565b8","#f2b705","#4aa3df","#8e6bbf","#e07a5f","#2a9d8f","#9aa9b8","#c9a227"];
const TA=[["enf","Moins de 12 ans"],["jeunes","Jeunes (12 à 35 ans)"],["adultes","Adultes (36 à 49 ans)"],["tage","3e âge (50 ans et plus)"]];
const $=s=>document.querySelector(s),esc=s=>String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const pdfTxt=s=>String(s==null?"":s).replace(/œ/g,"oe").replace(/Œ/g,"OE").replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,"-").replace(/…/g,"...").replace(/[^\x20-\xFF]/g," ");
const tc=s=>s.trim().replace(/\s+/g," ").toLowerCase().replace(/(^|[\s'’-])[A-Za-zÀ-ÖØ-öø-ÿŒœ]/g,m=>m.toUpperCase());
const normTel=s=>{let d=String(s).replace(/\D/g,"");if(d.startsWith("00221"))d=d.slice(5);else if(d.startsWith("221")&&d.length==12)d=d.slice(3);return d};
const telOK=s=>/^(7[05678]|3[03])\d{7}$/.test(normTel(s)),fmtTel=s=>{const d=normTel(s);return d.length==9?d.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/,"$1 $2 $3 $4"):s};
function age(d,ed){if(!d)return null;const r=new Date((ed||2026)+"-05-23"),b=new Date(d);let a=r.getFullYear()-b.getFullYear();if(r.getMonth()<b.getMonth()||(r.getMonth()==b.getMonth()&&r.getDate()<b.getDate()))a--;return a}
const cat=a=>a<12?"enf":a<=35?"jeunes":a<=49?"adultes":"tage",catL=a=>TA.find(t=>t[0]==cat(a))[1];
const full=r=>r.prenom+" "+r.nom,A_=r=>age(r.dob,r.ed);
