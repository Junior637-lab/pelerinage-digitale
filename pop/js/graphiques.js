const money=n=>Number(n).toLocaleString("fr-FR")+" FCFA",due=r=>((t)=>(+t.badge||0)+(+t.transport||0)+(r.heb?+t.hebergement||0:0)+(r.repas?+t.repas||0:0))(TAR(r.pel||"POPENGUINE"));
const edSel=()=>`<div class="chip">${PELS[PEL].icone} <b>${esc(PELS[PEL].court)} · ${edNo(+flt.ed)?edL(+flt.ed)+" · ":""}${flt.ed}</b>${isG()?'<button class="lk" onclick="tg(1)">Changer</button>':""}${me&&me!=="all"?`<span class="mu">· ${esc(pf(me).loc)}</span>`:""}</div>`;
const kp=L=>`<div class="kpis"><div class="kpi"><b>${L.length}</b>Inscrits</div><div class="kpi"><b>${L.filter(r=>r.statut=="en_attente").length}</b>En attente</div><div class="kpi"><b>${L.filter(r=>r.statut=="validee").length}</b>Validées</div><div class="kpi"><b>${L.filter(r=>r.statut=="annulee").length}</b>Annulées</div></div>`;
const ctx=()=>{const L=scoped(),A=L.filter(r=>r.statut!="annulee"),tr=TA.filter(t=>t[0]!="enf"||A.some(r=>cat(A_(r))=="enf")),allP=P.concat(META.vp||[]);return{L,A,byT:tr.map(t=>[t[1],A.filter(r=>cat(A_(r))==t[0]).length]),pr:allP.map(p=>[p.id>=1000?p.n+" ("+p.loc+")":p.loc,A.filter(r=>r.par==p.id).length]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]),bt:[["Bus",A.filter(r=>r.transport=="bus").length],["Bateaux",A.filter(r=>r.transport=="bateau").length]]}};
let CT={ins:"pie",trans:"pie",par:"map",pay:"bar"};
const CTL=[["bar","Barres"],["stick","Bâtons"],["pie","Circulaire"]];
const setCT=(k,v)=>{CT[k]=v;draw()};
const ctSel=k=>{const L=k=="par"?CTL.concat([["map","Carte 3D"]]):CTL;return`<div class="seg" style="overflow-x:auto">${L.map(t=>`<button class="${CT[k]==t[0]?"on":""}" onclick="setCT('${k}','${t[0]}')">${t[1]}</button>`).join("")}</div>`};
const nice=m=>{if(m<=5)return 5;const p=Math.pow(10,Math.floor(Math.log10(m))),f=m/p;return(f<=1?1:f<=2?2:f<=5?5:10)*p};
function axisChart(items,type,ax){ax=ax||{};const n=items.length,max=Math.max(1,...items.map(i=>i[1])),top=nice(max),k=top<=5?top:5,sv=top/k,ML=52,MR=18,MT=20,MB=96,bw=n>12?34:46,W=Math.max(300,ML+MR+n*bw),H=280,ph=H-MT-MB,y=v=>MT+ph-(v/top)*ph;
let s=`<svg class="ax" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ax.t||"Diagramme")}">`;
for(let i=0;i<=k;i++){const v=i*sv,yy=y(v);s+=`<line x1="${ML}" x2="${W-MR}" y1="${yy}" y2="${yy}" class="gl"/><line x1="${ML-4}" x2="${ML}" y1="${yy}" y2="${yy}" class="axl"/><text x="${ML-7}" y="${yy+4}" text-anchor="end" class="tk">${Math.round(v*10)/10}</text>`}
s+=`<line x1="${ML}" y1="${MT-6}" x2="${ML}" y2="${MT+ph}" class="axl"/><line x1="${ML}" y1="${MT+ph}" x2="${W-MR+6}" y2="${MT+ph}" class="axl"/><path d="M${ML-4} ${MT-2}L${ML} ${MT-10}L${ML+4} ${MT-2}Z" class="arw"/><path d="M${W-MR+1} ${MT+ph-4}L${W-MR+9} ${MT+ph}L${W-MR+1} ${MT+ph+4}Z" class="arw"/>`;
items.forEach((it,i)=>{const cx=ML+i*bw+bw/2,col=PAL[i%8],hh=(it[1]/top)*ph,yy=MT+ph-hh;
if(type=="stick")s+=`<line x1="${cx}" x2="${cx}" y1="${MT+ph}" y2="${yy}" style="stroke:${col}" stroke-width="4" stroke-linecap="round"/><circle cx="${cx}" cy="${yy}" r="6.5" style="fill:${col}"/>`;
else s+=`<rect x="${cx-bw*.31}" y="${yy}" width="${bw*.62}" height="${Math.max(hh,1)}" rx="3" style="fill:${col}"/>`;
s+=`<text x="${cx}" y="${yy-(type=="stick"?11:5)}" text-anchor="middle" class="vl2">${it[1]}</text>`;
const lb=it[0].length>15?it[0].slice(0,14)+"…":it[0],ty=MT+ph+14;
s+=`<line x1="${cx}" x2="${cx}" y1="${MT+ph}" y2="${MT+ph+4}" class="axl"/><text x="${cx}" y="${ty}" text-anchor="end" class="tk" transform="rotate(-40 ${cx} ${ty})">${esc(lb)}</text>`});
s+=`<text x="${ML+(W-ML-MR)/2}" y="${H-5}" text-anchor="middle" class="ttl">Abscisse : ${esc(ax.x||"")}</text><text transform="translate(12 ${MT+ph/2}) rotate(-90)" text-anchor="middle" class="ttl">Ordonnée : ${esc(ax.y||"")}</text></svg>`;
return`<div class="vc">${s}</div>`}
function chart(items,type,ax){const t=items.reduce((a,i)=>a+i[1],0);if(!t)return`<p class="mu">Aucune donnée pour cette sélection.</p>`;
const lg=`<div class="lg ${items.length>8?"lg2":""}">${items.map((i,k)=>`<div><u style="background:${PAL[k%8]}"></u>${esc(i[0])} : <b>${i[1]}</b> (${Math.round(i[1]/t*100)} %)</div>`).join("")}</div>`;
if(type=="pie"){let a=0;const g=items.map((i,k)=>{const s=a;a+=i[1]/t*100;return`${PAL[k%8]} ${s}% ${a}%`}).join(",");return`<div class="dw"><div class="dn" style="background:conic-gradient(${g})"><b>${t}</b></div>${lg}</div>`}
return axisChart(items,type,ax)+lg}

const MAPXY={"Escale":[428,520],"Tilène":[443,528],"Néma":[418,536],"Niaguis":[392,498],"Mandina":[463,531],"Kénia":[410,510],"Djifanghor":[398,468],
"Bignona":[471,332],"Elana":[430,300],"Balandine":[448,402],"Diouloulou":[201,143],"Kafountine":[96,235],"Coubalan":[395,432],"Soutou":[505,392],"Kadiamor":[330,330],"Affiniam":[300,296],"Thionck-Essyl":[271,344],
"Oussouye":[243,568],"Mlomp":[213,507],"Diembering":[110,610],"Niomoune":[160,470],"Youtou":[290,602],"Cabrousse":[115,655],"Elinkine":[185,600],"Eyoune":[330,545],"Diakène":[272,520],
"Brin":[505,480],"Nyassia":[548,452],"Lyndiane":[466,562],"Colobane":[484,522],"Enampore":[562,505]};
const DH={Ziguinchor:212,Bignona:44,Oussouye:195,Brin:272};
const parCol=p=>{const L=P.filter(x=>x.d==p.d),k=L.indexOf(p),n=Math.max(1,L.length-1);return`hsl(${DH[p.d]},72%,${34+Math.round(k/n*30)}%)`};
let M3=null;
function unmount3D(){if(M3){cancelAnimationFrame(M3.raf);try{M3.r.dispose();M3.r.forceContextLoss&&M3.r.forceContextLoss()}catch(e){}M3=null}}
function map3d(A){const cnt=p=>A.filter(r=>r.par==p.id).length;return`<p class="mu">Carte du diocèse de Ziguinchor : une colonne par paroisse, haute selon le nombre d’inscrits. Glissez pour pivoter, pincez ou utilisez la molette pour zoomer, touchez une colonne pour son détail.</p><div class="m3"><canvas id="m3c" aria-label="Carte 3D des paroisses"></canvas><div id="m3i">Touchez une colonne pour afficher la paroisse.</div></div><div class="lgm">${R.map(([d])=>`<h4 style="color:hsl(${DH[d]},72%,42%)">Doyenné de ${d}</h4><div class="g">${P.filter(p=>p.d==d).map(p=>`<span><u style="background:${parCol(p)}"></u>${esc(p.loc)} : <b>${cnt(p)}</b></span>`).join("")}</div>`).join("")}</div><p class="mu">Positions des colonnes indicatives (à valider avec les responsables).</p>`}
function mount3D(){unmount3D();const cv=$("#m3c");if(!cv)return;if(!window.THREE||!cv.getContext){const i=$("#m3i");if(i)i.textContent="Rendu 3D indisponible sur cet appareil.";return}
const T=THREE,W=cv.clientWidth||340,Hh=Math.round(W*.9);let r;try{r=new T.WebGLRenderer({canvas:cv,antialias:true,alpha:true})}catch(e){$("#m3i").textContent="Rendu 3D indisponible sur cet appareil.";return}
r.setPixelRatio(Math.min(window.devicePixelRatio||1,2));r.setSize(W,Hh,false);cv.style.height=Hh+"px";
const sc=new T.Scene(),cam=new T.PerspectiveCamera(38,W/Hh,.1,100);sc.add(new T.AmbientLight(0xffffff,.9));const dl=new T.DirectionalLight(0xffffff,.75);dl.position.set(4,9,6);sc.add(dl);
const g=new T.Group();sc.add(g);const MW=8.1,MH=7.13;const tex=new T.TextureLoader().load(MAPIMG);
const pl=new T.Mesh(new T.PlaneGeometry(MW,MH),new T.MeshStandardMaterial({map:tex,roughness:.95}));pl.rotation.x=-Math.PI/2;g.add(pl);
const bs=new T.Mesh(new T.BoxGeometry(MW,.22,MH),new T.MeshStandardMaterial({color:0x6d8797}));bs.position.y=-.12;g.add(bs);
const A=ctx().A,cnt=p=>A.filter(x=>x.par==p.id).length,mx=Math.max(1,...P.map(cnt)),cols=[];
P.forEach(p=>{const xy=MAPXY[p.loc];if(!xy)return;const n=cnt(p),hh=.14+n/mx*2.6,col=new T.Color(parCol(p)),m=new T.Mesh(new T.CylinderGeometry(.14,.14,hh,22),new T.MeshStandardMaterial({color:col,roughness:.45,metalness:.1}));
m.position.set((xy[0]/810-.5)*MW,hh/2,(xy[1]/713-.5)*MH);m.userData={p,n};g.add(m);cols.push(m);const t=new T.Mesh(new T.SphereGeometry(.17,16,12),new T.MeshStandardMaterial({color:col}));t.position.set(m.position.x,hh,m.position.z);g.add(t)});
const st={ry:.5,el:.95,d:12,auto:true,pts:new Map(),moved:0,pd:0},up=()=>{g.rotation.y=st.ry;cam.position.set(0,st.d*Math.sin(st.el),st.d*Math.cos(st.el));cam.lookAt(0,0,0)};
cv.addEventListener("pointerdown",e=>{cv.setPointerCapture(e.pointerId);st.pts.set(e.pointerId,[e.clientX,e.clientY]);st.auto=false;st.moved=0;if(st.pts.size==2){const a=[...st.pts.values()];st.pd=Math.hypot(a[0][0]-a[1][0],a[0][1]-a[1][1])}});
cv.addEventListener("pointermove",e=>{if(!st.pts.has(e.pointerId))return;const o=st.pts.get(e.pointerId);if(st.pts.size==1){const dx=e.clientX-o[0],dy=e.clientY-o[1];st.moved+=Math.abs(dx)+Math.abs(dy);st.ry+=dx*.01;st.el=Math.max(.25,Math.min(1.5,st.el+dy*.008))}st.pts.set(e.pointerId,[e.clientX,e.clientY]);if(st.pts.size==2){const a=[...st.pts.values()],d=Math.hypot(a[0][0]-a[1][0],a[0][1]-a[1][1]);if(st.pd)st.d=Math.max(5,Math.min(20,st.d*st.pd/d));st.pd=d;st.moved+=9}});
const pick=e=>{const b=cv.getBoundingClientRect(),rc=new T.Raycaster();rc.setFromCamera(new T.Vector2(((e.clientX-b.left)/b.width)*2-1,-((e.clientY-b.top)/b.height)*2+1),cam);const h=rc.intersectObjects(cols)[0];if(h){const u=h.object.userData;$("#m3i").innerHTML=`<b style="color:${parCol(u.p)}">●</b> <b>${esc(u.p.n)}</b> — ${esc(u.p.loc)} · Doyenné de ${u.p.d} · <b>${u.n}</b> inscrit(s)`}};
cv.addEventListener("pointerup",e=>{st.pts.delete(e.pointerId);if(st.moved<6)pick(e);st.pd=0});cv.addEventListener("pointercancel",e=>st.pts.delete(e.pointerId));
cv.addEventListener("wheel",e=>{e.preventDefault();st.d=Math.max(5,Math.min(20,st.d+e.deltaY*.01))},{passive:false});
M3={r,raf:0};const loop=()=>{if(!cv.isConnected){unmount3D();return}if(st.auto)st.ry+=.0035;up();r.render(sc,cam);M3.raf=requestAnimationFrame(loop)};loop()}
const daily=()=>{const L=scoped(),o=[];for(let k=13;k>=0;k--){const d=new Date(Date.now()-k*864e5).toISOString().slice(0,10);o.push([d.slice(8,10)+"/"+d.slice(5,7),L.filter(r=>String(r.at).slice(0,10)==d).length])}return o};
function lineChart(items,ax){ax=ax||{};const n=items.length,top=nice(Math.max(1,...items.map(i=>i[1]))),k=top<=5?top:5,sv=top/k,ML=46,MR=18,MT=18,MB=48,sp=Math.max(26,Math.min(44,320/n)),W=Math.max(300,ML+MR+(n-1)*sp+30),H=230,ph=H-MT-MB,y=v=>MT+ph-(v/top)*ph,x=i=>ML+16+i*sp;
let s=`<svg class="ax" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ax.t||"Courbe")}">`;
for(let i=0;i<=k;i++){const v=i*sv,yy=y(v);s+=`<line x1="${ML}" x2="${W-MR}" y1="${yy}" y2="${yy}" class="gl"/><line x1="${ML-4}" x2="${ML}" y1="${yy}" y2="${yy}" class="axl"/><text x="${ML-7}" y="${yy+4}" text-anchor="end" class="tk">${Math.round(v*10)/10}</text>`}
s+=`<line x1="${ML}" y1="${MT-6}" x2="${ML}" y2="${MT+ph}" class="axl"/><line x1="${ML}" y1="${MT+ph}" x2="${W-MR+6}" y2="${MT+ph}" class="axl"/><path d="M${ML-4} ${MT-2}L${ML} ${MT-10}L${ML+4} ${MT-2}Z" class="arw"/><path d="M${W-MR+1} ${MT+ph-4}L${W-MR+9} ${MT+ph}L${W-MR+1} ${MT+ph+4}Z" class="arw"/>`;
const pts=items.map((it,i)=>[x(i),y(it[1])]),line=pts.map((q,i)=>(i?"L":"M")+q[0]+" "+q[1]).join("");
s+=`<path d="${line}L${pts[n-1][0]} ${MT+ph}L${pts[0][0]} ${MT+ph}Z" style="fill:var(--c1);opacity:.14"/><path d="${line}" style="fill:none;stroke:var(--c1)" stroke-width="2.6" stroke-linejoin="round"/>`;
items.forEach((it,i)=>{s+=`<circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="4" style="fill:var(--card);stroke:var(--c1)" stroke-width="2.4"/>`;if(it[1])s+=`<text x="${pts[i][0]}" y="${pts[i][1]-9}" text-anchor="middle" class="vl2">${it[1]}</text>`;if(n<=8||i%2==0)s+=`<text x="${pts[i][0]}" y="${MT+ph+16}" text-anchor="middle" class="tk">${it[0]}</text>`});
s+=`<text x="${ML+(W-ML-MR)/2}" y="${H-5}" text-anchor="middle" class="ttl">Abscisse : ${esc(ax.x||"")}</text><text transform="translate(12 ${MT+ph/2}) rotate(-90)" text-anchor="middle" class="ttl">Ordonnée : ${esc(ax.y||"")}</text></svg>`;return`<div class="vc">${s}</div>`}

