const DK=()=>"pop_prod1",MK=()=>"pop_meta2";
let DB=(()=>{try{const v=JSON.parse(localStorage.getItem(DK())||"null");if(v)return v}catch(e){}return []})();
const save=()=>{try{localStorage.setItem(DK(),JSON.stringify(DB));return true}catch(e){if(typeof toast=="function")toast("⚠️ Stockage plein : faites une sauvegarde immédiatement !");return false}};
DB.forEach((r,i)=>{if(!r.at)r.at=new Date(Date.now()-(i%18)*864e5).toISOString()});
let view="home",step=0,D={ed:"2026",dio:"1"},fe={},err="",done=null,me=null,flt={q:"",st:"",doy:"",par:"",tr:"",ed:"2026"},cons=null,msg="",detCode="",TBL_LIM=80,SOL_LIM=100;
const sel=(k,l,o,r)=>({k,l,t:"select",o,r}),inp=(k,l,t,r,v,ph)=>({k,l,t:t||"text",r,v,ph}),ck=(k,l)=>({k,l,t:"check"});
