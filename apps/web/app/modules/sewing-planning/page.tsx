'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Shell from '../../../components/Shell';
import { api } from '../../../lib/api';
import { buyerShortCode, displayJobNo } from '../../../lib/display';
import { ItemIcon } from '../../../components/ItemIcon';

type LineMaster = {
  id:string; code:string; name:string;
  floor:{code:string;name:string;section:{code:string;name:string;factory:{code:string;name:string}}};
  machinePools?:{id:string;name:string;machineCount:number;capability?:any;active:boolean}[];
};

const DAY_MS=86400000;

const NFL_SHIFTING_LINES=new Set(['D1','D2','E1','E2','F','G1','G2','H1','H2','U','V1','V2','W1','W2','ZA1','ZA2']);
function d(v:any){
 if(!v)return null;
 const x=v instanceof Date?new Date(v.getTime()):new Date(v);
 return Number.isNaN(x.getTime())?null:x;
}
function dateInput(v:any){
 const x=d(v); if(!x)return '';
 const y=x.getFullYear(); const m=String(x.getMonth()+1).padStart(2,'0'); const day=String(x.getDate()).padStart(2,'0');
 return `${y}-${m}-${day}`;
}
function fmt(v:any){const x=d(v);return x?x.toLocaleDateString('en-GB',{day:'2-digit',month:'short'}):'—'}
function fmtFull(v:any){const x=d(v);return x?x.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'—'}
function n(v:any){return Number(v||0).toLocaleString()}
function riskClass(r:string){return r==='CRITICAL'?'gantt-critical':r==='RISK'?'gantt-risk':r==='ON_TRACK'?'gantt-ok':'gantt-normal'}
function addDays(v:Date,days:number){const x=new Date(v);x.setDate(x.getDate()+days);return x}
function daysBetween(a:Date,b:Date){return Math.round((Date.UTC(b.getFullYear(),b.getMonth(),b.getDate())-Date.UTC(a.getFullYear(),a.getMonth(),a.getDate()))/DAY_MS)}
function masterFactory(l:LineMaster){return l.floor.section.factory.code}
function displayLineName(l:LineMaster){return String(l.name||l.code||'').trim()}
function naturalLineCompare(a:LineMaster,b:LineMaster){return displayLineName(a).localeCompare(displayLineName(b),undefined,{numeric:true,sensitivity:'base'})}
function lineLabel(l:LineMaster){return `${masterFactory(l)} · ${l.floor.name} · ${displayLineName(l)}`}
function plannedLineMatch(r:any,l:LineMaster){
 const g=r.ganttPlan||{}; if(g.lineId)return g.lineId===l.id;
 return String(g.factoryCode||'NFL').toUpperCase()===masterFactory(l).toUpperCase()&&String(g.lineCode||'').toUpperCase()===displayLineName(l).toUpperCase();
}
function floorKey(l:LineMaster){return `${masterFactory(l)}|${l.floor.code}`}
function rowIsShifting(r:any){return String(r?.ganttPlan?.factoryCode||'').toUpperCase()==='NFL'&&NFL_SHIFTING_LINES.has(String(r?.ganttPlan?.lineCode||'').toUpperCase())}
function lineIsShifting(l?:LineMaster|null){return Boolean(l&&masterFactory(l)==='NFL'&&NFL_SHIFTING_LINES.has(displayLineName(l).toUpperCase()))}


export default function SewingPlanningPage(){
 const [savedRows,setRows]=useState<any[]>([]);
 const [lines,setLines]=useState<LineMaster[]>([]);
 // A plan can carry the id of a line record that is no longer listed. Such a plan is matched by its line name.
 const rows=useMemo(()=>{const ids=new Set(lines.map(l=>l.id));return savedRows.map(r=>r.ganttPlan?.lineId&&!ids.has(r.ganttPlan.lineId)?{...r,ganttPlan:{...r.ganttPlan,lineId:undefined}}:r)},[savedRows,lines]);
 const [busy,setBusy]=useState(false); const [msg,setMsg]=useState(''); const [error,setError]=useState('');
 const [view,setView]=useState('JOB'); const [displayMode,setDisplayMode]=useState<'PLAN'|'ACTUAL'|'BOTH'>('BOTH'); const [selected,setSelected]=useState<any>(null); const [dragId,setDragId]=useState(''); const [pendingMove,setPendingMove]=useState<{row:any;line:LineMaster;startDate:string;finishDate:string;originalPlan:any}|null>(null);
 const [factory,setFactory]=useState('ALL'); const [floor,setFloor]=useState('ALL'); const [buyer,setBuyer]=useState('ALL'); const [risk,setRisk]=useState('ALL'); const [planStatus,setPlanStatus]=useState('ALL'); const [query,setQuery]=useState('');
 const [itemCategory,setItemCategory]=useState('ALL');
 const [windowDays,setWindowDays]=useState(60); const [windowStart,setWindowStart]=useState(()=>dateInput(addDays(new Date(),-7)));
 const [simHours,setSimHours]=useState(8); const [customHours,setCustomHours]=useState(9);
 const [showBaseline,setShowBaseline]=useState(true); const [heatmapMode,setHeatmapMode]=useState(true); const [history,setHistory]=useState<any[]>([]);
 const [splitLineId,setSplitLineId]=useState(''); const [splitPct,setSplitPct]=useState(50); const [showIntelligence,setShowIntelligence]=useState(false);
 const [moveError,setMoveError]=useState('');
 const [editorTab,setEditorTab]=useState<'QUICK'|'ADVANCED'|'HISTORY'>('QUICK');
 const dragRef=useRef<{styleId:string;startX:number;startY:number;el:HTMLElement;moving:boolean}|null>(null);
 const suppressClickRef=useRef(false);
 async function loadLines(){try{const l=await api('/masters/lines');setLines((l||[]).filter((x:LineMaster)=>['NFL','NCL'].includes(masterFactory(x))).sort((a:LineMaster,b:LineMaster)=>masterFactory(a).localeCompare(masterFactory(b))||a.floor.code.localeCompare(b.floor.code,undefined,{numeric:true})||naturalLineCompare(a,b)))}catch(e:any){setError(e.message)}}
 const firstLoad=useRef(false); // when nothing is planned around today, open at the last planned weeks
 async function loadRows(){try{setError('');const start=d(windowStart)||new Date();const end=addDays(start,Math.max(1,windowDays)-1);const params=new URLSearchParams({from:dateInput(start),to:dateInput(end)});if(factory!=='ALL')params.set('factory',factory);const g=await api(`/planning/gantt?${params.toString()}`);if(!firstLoad.current){firstLoad.current=true;if(Array.isArray(g)&&!g.length){const starts=(await api('/planning/gantt')).map((r:any)=>dateInput(r.ganttPlan?.startDate)).filter(Boolean).sort();const last=d(starts.at(-1));if(last){setWindowStart(dateInput(addDays(last,-30)));return}}}setRows(Array.isArray(g)?g:[])}catch(e:any){setError(e.message)}}
 async function load(){await Promise.all([loadLines(),loadRows()])}
 useEffect(()=>{loadLines()},[]);
 useEffect(()=>{const timer=setTimeout(()=>{loadRows()},180);return()=>clearTimeout(timer)},[windowStart,windowDays,factory]);
 useEffect(()=>{let active=true;if(editorTab!=='HISTORY'||!selected?.styleId){if(editorTab!=='HISTORY')setHistory([]);return}api(`/planning/gantt/styles/${selected.styleId}/history`).then((x:any)=>{if(active)setHistory(Array.isArray(x)?x:[])}).catch(()=>{if(active)setHistory([])});return()=>{active=false}},[selected?.styleId,editorTab]);
 async function generate(){setBusy(true);try{const r=await api('/planning/gantt/generate',{method:'POST'});setMsg(r.message);await loadRows()}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function update(styleId:string,patch:any,rethrow=false){setBusy(true);setError('');try{const plan=await api(`/planning/gantt/styles/${styleId}`,{method:'PUT',body:JSON.stringify(patch)});setMsg(plan.pushedPlans?`Plan saved. ${plan.pushedPlans} later plans moved.`:'Plan saved.');if(plan.pushedPlans)loadRows();setRows(prev=>prev.map(r=>r.styleId===styleId?{...r,ganttPlan:plan}:r));setSelected((prev:any)=>prev?.styleId===styleId?{...prev,ganttPlan:plan}:prev)}catch(e:any){if(rethrow)throw e;setError(e.message)}finally{setBusy(false)}}
 async function approve(ids?:string[]){setBusy(true);try{const r=await api('/planning/gantt/approve',{method:'POST',body:JSON.stringify(ids?.length?{styleIds:ids}:{})});setMsg(r.message);await loadRows()}catch(e:any){setError(e.message)}finally{setBusy(false)}}

 const planned=useMemo(()=>rows.filter(r=>r.ganttPlan?.lineCode&&r.ganttPlan?.startDate&&r.ganttPlan?.finishDate),[rows]);
 const factories=useMemo(()=>Array.from(new Set(lines.map(masterFactory))),[lines]);
 const floors=useMemo(()=>Array.from(new Set(lines.filter(l=>factory==='ALL'||masterFactory(l)===factory).map(l=>`${masterFactory(l)}|${l.floor.code}|${l.floor.name}`))),[lines,factory]);
 const visibleLines=useMemo(()=>lines.filter(l=>(factory==='ALL'||masterFactory(l)===factory)&&(floor==='ALL'||`${masterFactory(l)}|${l.floor.code}|${l.floor.name}`===floor)),[lines,factory,floor]);
 function matchesItem(itemDesc:string,cat:string){
  if(cat==='ALL')return true;
  const d=itemDesc.toLowerCase();
  if(cat==='SWEATSHIRT')return d.includes('sweat')||d.includes('fleece')||d.includes('sweater')||d.includes('pullover');
  if(cat==='TSHIRT')return d.includes('t-shirt')||d.includes('tee')||d.includes('top');
  if(cat==='PANTS')return d.includes('pant')||d.includes('trouser')||d.includes('jogger')||d.includes('bottom')||d.includes('legging');
  if(cat==='POLO')return d.includes('polo')||(d.includes('shirt')&&!d.includes('t-shirt'));
  if(cat==='HOODIE')return d.includes('hood')||d.includes('jacket');
  return true;
 }
 const buyerOptions=useMemo(()=>Array.from(new Set(planned.map(r=>buyerShortCode(r.buyerCode||r.buyer)))).sort(),[planned]);
 const filteredRows=useMemo(()=>planned.filter(r=>{
   if(factory!=='ALL'&&(r.ganttPlan?.factoryCode||'NFL')!==factory)return false;
   if(buyer!=='ALL'&&buyerShortCode(r.buyerCode||r.buyer)!==buyer)return false;
   if(risk!=='ALL'&&r.ganttPlan?.risk!==risk)return false;
   if(view==='RISK'&&(r.ganttPlan?.risk==='ON_TRACK'||!r.ganttPlan?.risk))return false;
   if(planStatus!=='ALL'&&r.ganttPlan?.status!==planStatus)return false;
   if(!matchesItem(`${r.itemDescription||''} ${r.styleNo||''}`,itemCategory))return false;
   if(query.trim()&&!`${displayJobNo(r.jobNo,r.buyerCode||r.buyer)} ${r.styleNo} ${r.itemDescription}`.toLowerCase().includes(query.trim().toLowerCase()))return false;
   return true;
 }),[planned,factory,buyer,risk,planStatus,itemCategory,query,view]);
 const wStart=useMemo(()=>d(windowStart)||new Date(),[windowStart]);
 const dates=useMemo(()=>Array.from({length:windowDays},(_,i)=>addDays(wStart,i)),[wStart,windowDays]);
 const DAY_W=50; const timelineWidth=dates.length*DAY_W;
 function machineNeed(r:any){return Math.max(0,Number(r.ieBulletin?.machineQty??r.ganttPlan?.machineQty??r.sectionData?.sewing?.machineQty??0))}
 function requiredManpower(r:any){return Math.max(0,Number(r.ieBulletin?.manpower??r.ganttPlan?.manpower??r.sectionData?.sewing?.manpower??0))}
 function standardTarget(r:any){return Math.max(0,Number(r.ieBulletin?.dailyTarget??r.ganttPlan?.standardTarget??r.ganttPlan?.baseDailyTarget??0))}
 function actualAssigned(r:any){return Math.max(0,Number(r.sectionData?.sewing?.actualPresentAssigned??r.sectionData?.sewing?.assignedManpower??r.sectionData?.sewing?.actualPresent??0))}
 function actualTarget(r:any){return Math.max(0,Number(r.sectionData?.sewing?.actualTarget??r.sectionData?.sewing?.dailyActualTarget??0))}
 function reqMap(r:any){const m=new Map<string,number>();for(const x of (r?.ieBulletin?.machineRequirements||r?.ganttPlan?.machineRequirements||[])){const k=String(x.machineType||'').trim();if(k)m.set(k,(m.get(k)||0)+Number(x.qty||0))}return m}
 function previousJob(r:any){const line=String(r?.ganttPlan?.lineCode||'').toUpperCase(),fac=String(r?.ganttPlan?.factoryCode||'NFL').toUpperCase(),start=d(r?.ganttPlan?.startDate);if(!line||!start)return null;return planned.filter(x=>x.styleId!==r.styleId&&String(x.ganttPlan?.lineCode||'').toUpperCase()===line&&String(x.ganttPlan?.factoryCode||'NFL').toUpperCase()===fac&&d(x.ganttPlan?.finishDate)&&d(x.ganttPlan?.finishDate)!<=start).sort((a,b)=>(d(b.ganttPlan.finishDate)?.getTime()||0)-(d(a.ganttPlan.finishDate)?.getTime()||0))[0]||null}
 function changeoverDelta(r:any){const old=previousJob(r);if(!old)return {old:null,rows:[] as any[]};const a=reqMap(old),b=reqMap(r),keys=Array.from(new Set([...a.keys(),...b.keys()])).sort();return {old,rows:keys.map(machineType=>{const oldQty=a.get(machineType)||0,newQty=b.get(machineType)||0;return{machineType,oldQty,newQty,delta:newQty-oldQty}}).filter(x=>x.oldQty||x.newQty)}}
 function lineMachineCount(line:LineMaster){return Math.max(0,(line.machinePools||[]).filter(x=>x.active).reduce((sum,x)=>sum+Number(x.machineCount||0),0))}
 const lineById=useMemo(()=>new Map(lines.map(l=>[l.id,l] as const)),[lines]);
 const lineByCode=useMemo(()=>new Map(lines.map(l=>[`${masterFactory(l).toUpperCase()}|${l.floor.code.toUpperCase()}|${displayLineName(l).toUpperCase()}`,l] as const)),[lines]);
 const floorCapacityIndex=useMemo(()=>{const m=new Map<string,number>();for(const l of lines){const k=`${masterFactory(l)}|${l.floor.code}`;m.set(k,(m.get(k)||0)+lineMachineCount(l))}return m},[lines]);
 function floorCapacity(factoryCode:string,floorCode:string){return floorCapacityIndex.get(`${factoryCode}|${floorCode}`)||0}
 async function saveLineMachineCount(line:LineMaster,value:number){try{setBusy(true);await api(`/masters/lines/${line.id}/machines`,{method:'PUT',body:JSON.stringify({machineCount:Math.max(0,Math.round(value||0))})});await loadLines();setMsg(`${lineLabel(line)} machine count updated.`)}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 function activeOnDate(r:any,dt:Date){const s=d(r.ganttPlan?.startDate),f=d(r.ganttPlan?.finishDate);if(!s||!f)return false;const x=new Date(dt.getFullYear(),dt.getMonth(),dt.getDate());const ss=new Date(s.getFullYear(),s.getMonth(),s.getDate());const ff=new Date(f.getFullYear(),f.getMonth(),f.getDate());return x>=ss&&x<=ff}
 function splitPctTotal(r:any){return Math.min(99,(r.ganttPlan?.splitPlan||[]).reduce((a:number,x:any)=>a+Number(x.pct||0),0))}
 function allocationPctForLine(r:any,line:LineMaster){const split=(r.ganttPlan?.splitPlan||[]).find((x:any)=>x.lineId===line.id);if(split)return Math.max(0,Math.min(100,Number(split.pct||0)));if(plannedLineMatch(r,line))return Math.max(1,100-splitPctTotal(r));return 0}
 const capacityIndex=useMemo(()=>{const floorLoad=new Map<string,number>();const lineLoad=new Map<string,number>();const windowEnd=addDays(wStart,windowDays-1);for(const r of planned){const rs=d(r.ganttPlan?.startDate),rf=d(r.ganttPlan?.finishDate);if(!rs||!rf||rf<wStart||rs>windowEnd)continue;const allocations:{line:LineMaster;pct:number}[]=[];const g=r.ganttPlan||{};let main:LineMaster|undefined=g.lineId?lineById.get(g.lineId):undefined;if(!main)main=lineByCode.get(`${String(g.factoryCode||'NFL').toUpperCase()}|${String(g.floorCode||'').toUpperCase()}|${String(g.lineCode||'').toUpperCase()}`);if(main)allocations.push({line:main,pct:Math.max(1,100-splitPctTotal(r))});for(const x of (g.splitPlan||[])){const l=lineById.get(x.lineId);if(l)allocations.push({line:l,pct:Math.max(0,Math.min(100,Number(x.pct||0)))})}const start=rs<wStart?wStart:rs;const finish=rf>windowEnd?windowEnd:rf;for(let day=new Date(start.getFullYear(),start.getMonth(),start.getDate());day<=finish;day=addDays(day,1)){const dk=dateInput(day);for(const a of allocations){const used=machineNeed(r)*a.pct/100;const lk=`${a.line.id}|${dk}`;lineLoad.set(lk,(lineLoad.get(lk)||0)+used);const fk=`${masterFactory(a.line)}|${a.line.floor.code}|${dk}`;floorLoad.set(fk,(floorLoad.get(fk)||0)+used)}}}return{floorLoad,lineLoad}},[planned,lineById,lineByCode,wStart,windowDays]);
 function floorUsedOnDate(factoryCode:string,floorCode:string,dt:Date){return capacityIndex.floorLoad.get(`${factoryCode}|${floorCode}|${dateInput(dt)}`)||0}
 const rowByStyle=useMemo(()=>new Map(planned.map(r=>[r.styleId,r] as const)),[planned]);
 const lineByFacAndCode=useMemo(()=>new Map(lines.map(l=>[`${masterFactory(l).toUpperCase()}|${displayLineName(l).toUpperCase()}`,l] as const)),[lines]);
 const jobsByLine=useMemo(()=>{
  const m=new Map<string,any[]>();
  for(const r of filteredRows){
   const g=r.ganttPlan||{};
   let main:LineMaster|undefined=g.lineId?lineById.get(g.lineId):undefined;
   if(!main)main=lineByCode.get(`${String(g.factoryCode||'NFL').toUpperCase()}|${String(g.floorCode||'').toUpperCase()}|${String(g.lineCode||'').toUpperCase()}`);
   if(!main)main=lineByFacAndCode.get(`${String(g.factoryCode||'NFL').toUpperCase()}|${String(g.lineCode||'').toUpperCase()}`);
   if(main){const a=m.get(main.id)||[];a.push(r);m.set(main.id,a)}
   for(const x of (g.splitPlan||[])){
    const l=lineById.get(x.lineId)||lineByFacAndCode.get(`${String(x.factoryCode||'NFL').toUpperCase()}|${String(x.lineCode||'').toUpperCase()}`);
    if(l){const a=m.get(l.id)||[];if(!a.some(z=>z.styleId===r.styleId))a.push(r);m.set(l.id,a)}
   }
  }
  return m;
 },[filteredRows,lineById,lineByCode,lineByFacAndCode]);
 function jobsForLine(line:LineMaster){return jobsByLine.get(line.id)||[]}
 function isFirstFloorLine(line:LineMaster,index:number){return index===0||floorKey(visibleLines[index-1])!==floorKey(line)}
 function isVisible(r:any){const s=d(r.ganttPlan?.startDate),f=d(r.ganttPlan?.finishDate);if(!s||!f)return false;return f>=wStart&&s<=addDays(wStart,windowDays-1)}
 function barStyle(r:any){const s=d(r.ganttPlan.startDate)!,f=d(r.ganttPlan.finishDate)!;const startIndex=daysBetween(wStart,s);const endIndex=daysBetween(wStart,f);const visibleStart=Math.max(0,startIndex);const visibleEnd=Math.min(windowDays-1,endIndex);const left=visibleStart*DAY_W;const width=Math.max(DAY_W,(visibleEnd-visibleStart+1)*DAY_W);return{left:`${left}px`,width:`${width}px`}}
 function label(r:any){const job=displayJobNo(r.jobNo,r.buyerCode||r.buyer);const short=r.shortBalance?` · Short ${n(r.shortBalance.qty||0)} ${r.shortBalance.status||'OPEN'}`:'';if(view==='ITEM')return `${r.itemDescription||'Item'} · ${job}${short}`; if(view==='STATUS')return `${r.presentStatus||'Status'} · ${job}${short}`; if(view==='BUYER')return `${buyerShortCode(r.buyerCode||r.buyer)} · ${job}${short}`; if(view==='STYLE')return `${r.styleNo} · ${job}${short}`; if(view==='RISK')return `${r.ganttPlan?.risk||'—'} · ${job}${short}`; if(view==='LINE')return `${r.ganttPlan?.factoryCode||'NFL'} · ${r.ganttPlan?.lineCode||'—'} · ${job}${short}`; if(view==='ACTUAL')return `${job} · ${n(r.sectionData?.sewing?.productionQty||0)}/${n(r.orderQty)}${short}`; return `${job} · ${n(r.orderQty)} pcs${short}`}
 function hoursFor(r:any){return Number(r.ganttPlan?.workingHours||8)}
 function simulate(r:any,hours:number){const g=r.ganttPlan||{};const shifting=rowIsShifting(r);hours=shifting?16:hours;const smv=Number(g.smv??r.ieBulletin?.smv??0);const manpower=Number(g.manpower??r.ieBulletin?.manpower??r.sectionData?.sewing?.manpower??0);const efficiency=Number(g.efficiencyPct??r.ieBulletin?.achievableEfficiencyPct??r.sectionData?.sewing?.efficiencyPct??65);const learning=Number(g.learningEfficiencyPct??Math.max(35,efficiency-10));const overtime=shifting?0:Number(g.overtimeHours||0);const totalHours=Math.max(1,hours+overtime);const blended=Math.min(efficiency,Math.max(1,learning+(efficiency-learning)*.65));const base=Math.max(1,Number(g.baseDailyTarget||g.dailyTarget||1400));const target=smv>0&&manpower>0?Math.max(1,Math.round((manpower*totalHours*60*(blended/100))/smv)):Math.max(1,Math.round(base*totalHours/8));const actual=Math.max(0,Number(g.actualQty??r.sectionData?.sewing?.productionQty??0));const remaining=Math.max(0,Number(r.orderQty||0)-actual);const changeover=Number(g.changeoverMinutes||0)/Math.max(60,totalHours*60);const prodDays=Math.max(1,Math.ceil(remaining/target+changeover));const start=d(g.startDate)||new Date();let finish=start;let work=1;while(work<prodDays){finish=addDays(finish,1);if(!(g.skipSunday??true)||finish.getDay()!==0)work++}const ccd=d(r.ccd);const buffer=ccd?daysBetween(finish,ccd):null;return{target,finish,buffer,risk:buffer===null?'UNKNOWN':buffer<0?'CRITICAL':buffer<=2?'RISK':'ON_TRACK',smv,manpower,efficiency,learning,blended,totalHours,overtime,actual,remaining,prodDays}}
 function effectiveSimHours(){return simHours===99?Math.max(1,Math.min(24,Number(customHours||8))):simHours}
 function applyLiveRow(next:any){setSelected(next)}
 function openEditor(row:any){setSelected({...row,ganttPlan:{...(row.ganttPlan||{}),splitPlan:[...(row.ganttPlan?.splitPlan||[])]}});setEditorTab('QUICK');setHistory([])}
 function recalcSelected(patch:any){if(!selected)return;const next={...selected,ganttPlan:{...selected.ganttPlan,...patch}};const h=Number(next.ganttPlan?.workingHours||8);const sim=simulate(next,h);next.ganttPlan={...next.ganttPlan,dailyTarget:sim.target,finishDate:dateInput(sim.finish),bufferDays:sim.buffer,risk:sim.risk,requiredDays:sim.prodDays,remainingQty:sim.remaining,totalHours:sim.totalHours};applyLiveRow(next)}
 function beginPointerDrag(e:any,row:any){if(e.button!==0||row.ganttPlan?.locked)return;const el=e.currentTarget as HTMLElement;dragRef.current={styleId:row.styleId,startX:e.clientX,startY:e.clientY,el,moving:false};suppressClickRef.current=false;el.setPointerCapture?.(e.pointerId);e.preventDefault()}
 function movePointerDrag(e:any){const s=dragRef.current;if(!s)return;const dx=e.clientX-s.startX,dy=e.clientY-s.startY;if(!s.moving&&Math.abs(dx)+Math.abs(dy)<5)return;s.moving=true;suppressClickRef.current=true;s.el.style.transform=`translate(${dx}px,${dy}px)`;s.el.style.zIndex='35'}
 function endPointerDrag(e:any){const s=dragRef.current;if(!s)return;dragRef.current=null;s.el.style.transform='';s.el.style.zIndex='';if(!s.moving){setTimeout(()=>{suppressClickRef.current=false},0);return}const row=rows.find(r=>r.styleId===s.styleId);if(!row){setTimeout(()=>{suppressClickRef.current=false},0);return}const dx=e.clientX-s.startX;const dayShift=Math.round(dx/DAY_W);const hit=document.elementFromPoint(e.clientX,e.clientY) as HTMLElement|null;const lineRow=hit?.closest('[data-line-id]') as HTMLElement|null;const line=lines.find(l=>l.id===lineRow?.dataset.lineId)||(lines.find(l=>plannedLineMatch(row,l))||lines[0]);if(!line){setTimeout(()=>{suppressClickRef.current=false},0);return}const oldStart=d(row.ganttPlan?.startDate)||wStart;const oldFinish=d(row.ganttPlan?.finishDate)||oldStart;const duration=Math.max(1,daysBetween(oldStart,oldFinish)+1);const startDate=addDays(oldStart,dayShift);const finishDate=addDays(startDate,duration-1);const next={...row,ganttPlan:{...row.ganttPlan,lineId:line.id,lineCode:displayLineName(line),factoryCode:masterFactory(line),floorCode:line.floor.code,startDate:dateInput(startDate),finishDate:dateInput(finishDate)}};setRows(prev=>prev.map(r=>r.styleId===row.styleId?next:r));if(selected?.styleId===row.styleId)setSelected(next);setPendingMove({row:next,line,startDate:dateInput(startDate),finishDate:dateInput(finishDate),originalPlan:row.ganttPlan});setTimeout(()=>{suppressClickRef.current=false},0)}
 function drop(line:LineMaster,e:any){if(!dragId)return;const row=rows.find(r=>r.styleId===dragId);if(!row)return;const lane=e.currentTarget.querySelector('.gantt-lane') as HTMLElement|null;const rect=lane?.getBoundingClientRect();const idx=rect?Math.max(0,Math.min(windowDays-1,Math.floor((e.clientX-rect.left)/DAY_W))):Math.max(0,daysBetween(wStart,d(row.ganttPlan?.startDate)||wStart));const startDate=addDays(wStart,idx);const oldStart=d(row.ganttPlan?.startDate)||startDate;const oldFinish=d(row.ganttPlan?.finishDate)||oldStart;const duration=Math.max(1,daysBetween(oldStart,oldFinish)+1);const finishDate=addDays(startDate,duration-1);setPendingMove({row,line,startDate:dateInput(startDate),finishDate:dateInput(finishDate),originalPlan:row.ganttPlan});setDragId('')}
 async function confirmMove(onOverlap?:'PUSH'|'ALLOW'){if(!pendingMove)return;setMoveError('');try{await update(pendingMove.row.styleId,{lineId:pendingMove.line.id,lineCode:displayLineName(pendingMove.line),factoryCode:masterFactory(pendingMove.line),floorCode:pendingMove.line.floor.code,workingHours:effectiveSimHours(),startDate:pendingMove.startDate,keepWorkingDays:true,status:'REVIEWED',...(onOverlap?{onOverlap}:{})},true);setPendingMove(null)}catch(e:any){setMoveError(e.message)}}
 async function jumpToSearch(){const q=query.trim();if(!q)return;try{let hit=planned.find(r=>`${displayJobNo(r.jobNo,r.buyerCode||r.buyer)} ${r.styleNo} ${r.itemDescription||''}`.toLowerCase().includes(q.toLowerCase()));if(!hit)hit=await api(`/planning/gantt/find?q=${encodeURIComponent(q)}`);if(hit?.ganttPlan?.startDate){if(hit.ganttPlan.factoryCode)setFactory(hit.ganttPlan.factoryCode);setFloor('ALL');setWindowStart(dateInput(addDays(d(hit.ganttPlan.startDate)!, -2)));openEditor(hit)}}catch(e:any){setError(e.message)}}
 function monthJump(v:string){if(v)setWindowStart(`${v}-01`)}
 function overloaded(r:any){const fc=r.ganttPlan?.factoryCode||'NFL',fl=r.ganttPlan?.floorCode,cap=floorCapacity(fc,fl);if(!cap)return false;return dates.some(dt=>activeOnDate(r,dt)&&floorUsedOnDate(fc,fl,dt)>cap)}
 function readiness(r:any){const s=r.sectionData||{};const checks:any[]=[];const add=(name:string,ok:boolean,detail:string)=>checks.push({name,ok,detail});const q=Math.max(1,Number(r.orderQty||0));add('Fabric',Number(s.finishedFabricStore?.receivedKg||s.fabricFinishing?.finishedKg||0)>0,String(s.finishedFabricStore?.status||s.fabricFinishing?.status||'Pending'));add('Cutting',Number(s.cutting?.cutQty||0)>=q*.8,String(s.cutting?.status||'Pending'));if(s.printing?.applicable!==false)add('Print',s.printing?.applicable===false||Number(s.printing?.receiveQty||0)>=q*.7,String(s.printing?.status||'N/A'));if(s.embroidery?.applicable)add('Embroidery',Number(s.embroidery?.receiveQty||0)>=q*.7,String(s.embroidery?.status||'Pending'));add('Trims',Number(s.trims?.inhousePct||0)>=85,String(s.trims?.status||'Pending'));add('IE',Boolean(r.ieBulletin?.smv||s.ie?.smv||r.ganttPlan?.smv),r.ganttPlan?.ieInputStatus||s.ie?.bulletinStatus||'Pending');const passed=checks.filter(x=>x.ok).length;return{pct:Math.round(passed/Math.max(1,checks.length)*100),checks,missing:checks.filter(x=>!x.ok).map(x=>x.name)}}
 function lineLoadOnDate(line:LineMaster,dt:Date,excludeStyleId?:string){let used=capacityIndex.lineLoad.get(`${line.id}|${dateInput(dt)}`)||0;if(excludeStyleId){const r=rowByStyle.get(excludeStyleId);if(r&&activeOnDate(r,dt))used-=machineNeed(r)*allocationPctForLine(r,line)/100}return Math.max(0,used)}
 function lineRecommendations(r:any){const s=d(r.ganttPlan?.startDate)||wStart;const f=d(r.ganttPlan?.finishDate)||s;const need=machineNeed(r);return lines.filter(l=>masterFactory(l)===(r.ganttPlan?.factoryCode||'NFL')).map(l=>{let peak=0,conflicts=0;for(let x=new Date(s);x<=f;x=addDays(x,1)){const used=lineLoadOnDate(l,x,r.styleId);peak=Math.max(peak,used);if(used+need>Math.max(1,lineMachineCount(l)))conflicts++}const avail=Math.max(0,lineMachineCount(l)-peak);const score=Math.max(0,100-conflicts*18-Math.max(0,need-avail)*2);return{line:l,score,conflicts,avail}}).sort((a,b)=>b.score-a.score).slice(0,3)}
 function bottlenecks(r:any){const rr=readiness(r);const out=[...rr.missing.map(x=>`${x} not ready`)];if(machineNeed(r)<=0)out.push('Machine need missing');if(!(r.ganttPlan?.smv||r.ieBulletin?.smv))out.push('SMV pending');if(overloaded(r))out.push('Floor machine overload');if(r.ganttPlan?.risk==='CRITICAL')out.push('CCD / ex-factory miss risk');return out}
 function baselineStyle(r:any){const s=d(r.ganttPlan?.baselineStartDate),f=d(r.ganttPlan?.baselineFinishDate);if(!s||!f)return null;const a=Math.max(0,daysBetween(wStart,s)),b=Math.min(windowDays-1,daysBetween(wStart,f));if(b<0||a>windowDays-1)return null;return{left:`${a*DAY_W}px`,width:`${Math.max(DAY_W,(b-a+1)*DAY_W)}px`}}
 function addSplit(){if(!selected||!splitLineId)return;const line=lines.find(l=>l.id===splitLineId);if(!line)return;const current=Array.isArray(selected.ganttPlan?.splitPlan)?selected.ganttPlan.splitPlan:[];const alloc={lineId:line.id,lineCode:displayLineName(line),factoryCode:masterFactory(line),floorCode:line.floor.code,pct:Math.max(1,Math.min(99,splitPct)),qty:Math.round(Number(selected.orderQty||0)*Math.max(1,Math.min(99,splitPct))/100)};applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,splitPlan:[...current.filter((x:any)=>x.lineId!==line.id),alloc]}})}
 async function undoSelected(){if(!selected)return;setBusy(true);try{const restored=await api(`/planning/gantt/styles/${selected.styleId}/undo`,{method:'POST'});setMsg('Last Gantt review restored.');setRows(prev=>prev.map(r=>r.styleId===selected.styleId?{...r,ganttPlan:restored}:r));setSelected({...selected,ganttPlan:restored})}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 function autoReplan(){if(!selected)return;const best=lineRecommendations(selected)[0];if(!best)return;const next={...selected,ganttPlan:{...selected.ganttPlan,lineId:best.line.id,lineCode:displayLineName(best.line),factoryCode:masterFactory(best.line),floorCode:best.line.floor.code,remark:`${selected.ganttPlan?.remark||''} Auto re-plan suggestion: ${lineLabel(best.line)} (${best.score}% fit)`.trim()}};recalcSelected(next.ganttPlan)}
 async function saveSelectedReview(){
  if(!selected)return;
  await update(selected.styleId,{lineId:selected.ganttPlan.lineId,lineCode:selected.ganttPlan.lineCode,factoryCode:selected.ganttPlan.factoryCode,floorCode:selected.ganttPlan.floorCode,workingHours:selectedIsShifting?16:Number(selected.ganttPlan.workingHours||8),overtimeHours:selectedIsShifting?0:Number(selected.ganttPlan.overtimeHours||0),smv:Number(selected.ganttPlan?.smv??selected.ieBulletin?.smv??0)||undefined,manpower:Number(selected.ganttPlan?.manpower??selected.ieBulletin?.manpower??selected.sectionData?.sewing?.manpower??0)||undefined,efficiencyPct:Number(selected.ganttPlan?.efficiencyPct??selected.ieBulletin?.achievableEfficiencyPct??selected.sectionData?.sewing?.efficiencyPct??65),learningEfficiencyPct:Number(selected.ganttPlan?.learningEfficiencyPct??Math.max(35,Number(selected.ganttPlan?.efficiencyPct||65)-10)),achievementPct:Number(selected.ganttPlan?.achievementPct??selected.sectionData?.sewing?.achievementPct??0),machineQty:machineNeed(selected),changeoverMinutes:Number(selected.ganttPlan?.changeoverMinutes||0),actualQty:Number(selected.ganttPlan?.actualQty??selected.sectionData?.sewing?.productionQty??0),preStartDate:dateInput(selected.ganttPlan?.preStartDate)||undefined,startDate:dateInput(selected.ganttPlan.startDate),finishDate:dateInput(selected.ganttPlan.finishDate),skipSunday:selected.ganttPlan?.skipSunday??true,locked:Boolean(selected.ganttPlan?.locked),shiftProfile:selectedIsShifting?'A+B':(selected.ganttPlan?.shiftProfile||'GENERAL'),planningStatus:selected.ganttPlan?.planningStatus||'PLANNED',splitPlanJson:JSON.stringify(selected.ganttPlan?.splitPlan||[]),remark:selected.ganttPlan?.remark||'',status:'REVIEWED'});
 }
 function exportCsv(){const cols=['Job','Buyer','Style','Line','Start','Finish','Qty','Actual','SMV','Manpower','Efficiency','Hours','Machine','Risk','Status'];const data=filteredRows.map(r=>[displayJobNo(r.jobNo,r.buyerCode||r.buyer),buyerShortCode(r.buyerCode||r.buyer),r.styleNo,r.ganttPlan?.lineCode,dateInput(r.ganttPlan?.startDate),dateInput(r.ganttPlan?.finishDate),r.orderQty,r.ganttPlan?.actualQty??r.sectionData?.sewing?.productionQty??0,r.ganttPlan?.smv??r.ieBulletin?.smv??'',r.ganttPlan?.manpower??'',r.ganttPlan?.efficiencyPct??'',r.ganttPlan?.workingHours??8,machineNeed(r),r.ganttPlan?.risk,r.ganttPlan?.status]);const csv=[cols,...data].map(row=>row.map((v:any)=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n');const blob=new Blob([csv],{type:'text/csv'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`gantt-${windowStart}-${windowDays}d.csv`;a.click();URL.revokeObjectURL(a.href)}
 const reviewed=useMemo(()=>planned.filter(r=>['DRAFT','REVIEWED'].includes(r.ganttPlan?.status)),[planned]);
 const unplanned=useMemo(()=>rows.filter(r=>!r.ganttPlan?.lineCode),[rows]);
 const summary=useMemo(()=>({draft:planned.filter(r=>r.ganttPlan?.status==='DRAFT').length,reviewed:planned.filter(r=>r.ganttPlan?.status==='REVIEWED').length,approved:planned.filter(r=>r.ganttPlan?.status==='APPROVED').length,risk:planned.filter(r=>r.ganttPlan?.risk==='RISK').length,critical:planned.filter(r=>r.ganttPlan?.risk==='CRITICAL').length,overloaded:planned.filter(overloaded).length,iePending:planned.filter(r=>r.ganttPlan?.ieInputStatus!=='READY').length,avgReadiness:planned.length?Math.round(planned.reduce((a,r)=>a+readiness(r).pct,0)/planned.length):0,actualCompletion:planned.length?Math.round(planned.reduce((a,r)=>a+Math.min(100,Number(r.ganttPlan?.actualQty??r.sectionData?.sewing?.productionQty??0)/Math.max(1,Number(r.orderQty))*100),0)/planned.length):0}),[planned,capacityIndex,floorCapacityIndex,dates]);
 const counts=useMemo(()=>({NFL:lines.filter(l=>masterFactory(l)==='NFL').length,NCL:lines.filter(l=>masterFactory(l)==='NCL').length}),[lines]);
 const selectedLine=selected?lines.find(l=>l.id===selected.ganttPlan?.lineId):null;
 const selectedIsShifting=lineIsShifting(selectedLine)||(selected?rowIsShifting(selected):false);
 const selectedSimulation=useMemo(()=>selected?simulate(selected,Number(selected.ganttPlan?.workingHours||8)):null,[selected]);
 const selectedProgress=selected&&selectedSimulation?Math.min(100,selectedSimulation.actual/Math.max(1,Number(selected.orderQty||0))*100):0;
 const selectedReadiness=useMemo(()=>selected?readiness(selected):{pct:0,checks:[],missing:[]},[selected]);
 const selectedBottlenecks=useMemo(()=>editorTab==='ADVANCED'&&selected?bottlenecks(selected):[],[editorTab,selected,capacityIndex,floorCapacityIndex,dates]);
 const selectedRecommendations=useMemo(()=>editorTab==='ADVANCED'&&selected?lineRecommendations(selected):[],[editorTab,selected,lines,capacityIndex,wStart,windowDays]);
 const selectedChangeover=useMemo(()=>selected?changeoverDelta(selected):{old:null,rows:[]},[selected,planned]);

 const ganttGrid=useMemo(()=>(
<section className="gantt-shell gantt-daily-grid panel" onClick={()=>setSelected(null)}>
   <div className="gantt-axis daily" style={{gridTemplateColumns:`210px ${timelineWidth}px`}}><div className="gantt-line-label sticky-head">Factory / Floor / Line</div><div className="gantt-date-axis daily" style={{gridTemplateColumns:`repeat(${dates.length},${DAY_W}px)`}}>{dates.map(dt=><div key={dateInput(dt)} className={dt.getDay()===0?'gantt-day sunday':'gantt-day'}><strong>{dt.getDate()}</strong><span>{dt.toLocaleDateString('en-GB',{month:'short'})}</span><small>{dt.toLocaleDateString('en-GB',{weekday:'short'})}</small></div>)}</div></div>
   {visibleLines.map((line,lineIndex)=><Fragment key={line.id}>
    {isFirstFloorLine(line,lineIndex)&&<div className="gantt-floor-load-row daily" style={{gridTemplateColumns:`210px ${timelineWidth}px`}}><div className="gantt-floor-label"><strong>{masterFactory(line)} · {line.floor.name}</strong><span>Machine load · Max {floorCapacity(masterFactory(line),line.floor.code)||'not configured'}</span></div><div className="gantt-floor-load-cells" style={{gridTemplateColumns:`repeat(${dates.length},${DAY_W}px)`}}>{dates.map(dt=>{const used=floorUsedOnDate(masterFactory(line),line.floor.code,dt);const cap=floorCapacity(masterFactory(line),line.floor.code);const pct=cap?used/cap*100:0;const cls=!cap?'unknown':pct>100?'over':pct>=90?'near':'ok';return <div key={`${floorKey(line)}-${dateInput(dt)}`} className={`floor-machine-cell ${cls} ${heatmapMode?'heatmap-on':''}`} title={`${line.floor.name} · ${fmtFull(dt)} · ${used}${cap?` / ${cap}`:''} machines`}><strong>{used}</strong><small>{cap?`/${cap}`:'/—'}</small></div>})}</div></div>}
    <div className="gantt-line-row daily" data-line-id={line.id} style={{gridTemplateColumns:`210px ${timelineWidth}px`}} onDragOver={e=>e.preventDefault()} onDrop={e=>drop(line,e)}><div className="gantt-line-label daily-label"><strong>{displayLineName(line)}</strong><span>{masterFactory(line)} · {line.floor.name}</span><label className="line-machine-edit">M/C <input type="number" min={0} defaultValue={lineMachineCount(line)} onBlur={e=>saveLineMachineCount(line,Number(e.target.value))}/></label></div><div className="gantt-lane daily-lane" style={{width:timelineWidth,backgroundSize:`${DAY_W}px 100%`}}>{jobsForLine(line).filter(r=>isVisible(r)).map(r=>{const progress=Math.max(0,Math.min(100,Number(r.ganttPlan?.actualQty??r.sectionData?.sewing?.productionQty??0)/Math.max(1,Number(r.orderQty||0))*100));const machine=machineNeed(r);const remark=r.ganttPlan?.remark||r.sectionData?.sewing?.remark||'—';return <Fragment key={r.styleId}>{showBaseline&&baselineStyle(r)&&<div className="gantt-baseline-bar" style={baselineStyle(r)!} title={`Baseline ${fmtFull(r.ganttPlan?.baselineStartDate)} → ${fmtFull(r.ganttPlan?.baselineFinishDate)}`}></div>}<button onPointerDown={e=>plannedLineMatch(r,line)&&beginPointerDrag(e,r)} onPointerMove={e=>plannedLineMatch(r,line)&&movePointerDrag(e)} onPointerUp={e=>plannedLineMatch(r,line)&&endPointerDrag(e)} onPointerCancel={e=>plannedLineMatch(r,line)&&endPointerDrag(e)} onClick={e=>{e.stopPropagation();if(suppressClickRef.current)return;openEditor(r)}} style={barStyle(r)} className={`gantt-bar ${allocationPctForLine(r,line)>0&&!plannedLineMatch(r,line)?'gantt-split-bar ':''}${overloaded(r)?'gantt-overload':riskClass(r.ganttPlan.risk)} ${r.ganttPlan.status==='APPROVED'?'approved':''}`} title={`${displayJobNo(r.jobNo,r.buyerCode||r.buyer)} · ${r.styleNo}
${r.itemDescription||''}
Qty ${n(r.orderQty)} · Machine ${machine||'—'} · ${hoursFor(r)}H
${fmtFull(r.ganttPlan.startDate)}–${fmtFull(r.ganttPlan.finishDate)} · CCD ${fmtFull(r.ccd)}
Status ${r.presentStatus||'—'} · Remark ${remark}`}>{displayMode!=='PLAN'&&<div className="actual-overlay" style={{width:`${progress}%`}}></div>}{r.itemImageUrl?<img src={r.itemImageUrl} alt="Item"/>:<span className="gantt-item-symbol" title={r.itemDescription||'Item'}><ItemIcon item={r.itemDescription||r.styleNo} size={15}/></span>}{allocationPctForLine(r,line)>0&&!plannedLineMatch(r,line)&&<span className="split-badge">{allocationPctForLine(r,line)}%</span>}<span className="gantt-bar-copy">{label(r)}<em>Q {n(r.orderQty)} · SMV {r.ieBulletin?.smv||'—'} · T {standardTarget(r)||'—'} · MP {requiredManpower(r)||'—'} · MC {machine||'—'}</em></span><i>{r.ganttPlan.status}</i><span className="gantt-hover-card"><div style={{display:'flex',alignItems:'center',gap:'8px',marginBottom:'4px'}}>{r.itemImageUrl?<img src={r.itemImageUrl} alt="Item" style={{width:24,height:24,objectFit:'cover',borderRadius:4}}/>:<ItemIcon item={r.itemDescription||r.styleNo} size={20}/>}<div><b>{displayJobNo(r.jobNo,r.buyerCode||r.buyer)} · {r.styleNo}</b></div></div><span>{r.itemDescription||'—'}</span><span>Qty: {n(r.orderQty)} pcs</span><span>Machine: {machine||'—'} · Hours: {hoursFor(r)}H</span><span>Plan: {fmtFull(r.ganttPlan.startDate)} → {fmtFull(r.ganttPlan.finishDate)}</span><span>CCD: {fmtFull(r.ccd)} · {r.presentStatus||'—'}</span><span>Remark: {remark}</span><small>{r.ganttPlan?.locked?'Locked plan · unlock to move':'Click to review / edit planning detail'}</small></span></button></Fragment>})}</div></div>
   </Fragment>)}
  </section>
 ),[visibleLines,dates,timelineWidth,heatmapMode,showBaseline,displayMode,jobsByLine,capacityIndex,floorCapacityIndex,wStart,windowDays,view,lines,rows,itemCategory]);

 return <Shell title="Sewing Line Plan">
  <section className="module-hero"><div><span className="status-pill">Central Planning authority</span><h2>Factory-wise Sewing Gantt</h2></div><div className="module-actions"><button className="btn btn-secondary" onClick={()=>document.documentElement.requestFullscreen?.()}>Full Screen</button><button className="btn btn-secondary" disabled={busy} onClick={generate}>Auto Load Approved T&A</button><button className="btn btn-primary" disabled={busy||!reviewed.length} onClick={()=>approve(reviewed.map(r=>r.styleId))}>Approve All Draft / Reviewed</button></div></section>
  {msg&&<div className="notice success-notice">{msg}</div>}{error&&<div className="notice">{error}</div>}

  <div
    style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
      gap: '10px',
      marginBottom: '14px',
    }}
  >
    <div
      onClick={() => setPlanStatus('ALL')}
      style={{
        background: '#FFFFFF',
        padding: '12px 14px',
        borderRadius: '8px',
        border: '1px solid #E2E8F0',
        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
        cursor: 'pointer',
      }}
    >
      <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>T&amp;A Approved / Unloaded</div>
      <div style={{ fontSize: '22px', fontWeight: 900, color: '#0F274E', margin: '2px 0' }}>{unplanned.length} Styles</div>
      <div style={{ fontSize: '11.5px', color: '#0284C7', fontWeight: 650 }}>Ready to schedule</div>
    </div>
    <div
      onClick={() => setPlanStatus('DRAFT')}
      style={{
        background: planStatus === 'DRAFT' ? '#FFFBEB' : '#FFFFFF',
        padding: '12px 14px',
        borderRadius: '8px',
        border: planStatus === 'DRAFT' ? '2px solid #D97706' : '1px solid #E2E8F0',
        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
        cursor: 'pointer',
      }}
    >
      <div style={{ fontSize: '11px', color: '#D97706', fontWeight: 650, textTransform: 'uppercase' }}>Draft Line Plans</div>
      <div style={{ fontSize: '22px', fontWeight: 900, color: '#B45309', margin: '2px 0' }}>{summary.draft} Styles</div>
      <div style={{ fontSize: '11.5px', color: '#B45309', fontWeight: 650 }}>In planning draft</div>
    </div>
    <div
      onClick={() => setPlanStatus('REVIEWED')}
      style={{
        background: planStatus === 'REVIEWED' ? '#F0F9FF' : '#FFFFFF',
        padding: '12px 14px',
        borderRadius: '8px',
        border: planStatus === 'REVIEWED' ? '2px solid #0284C7' : '1px solid #E2E8F0',
        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
        cursor: 'pointer',
      }}
    >
      <div style={{ fontSize: '11px', color: '#0284C7', fontWeight: 650, textTransform: 'uppercase' }}>Reviewed by Planner</div>
      <div style={{ fontSize: '22px', fontWeight: 900, color: '#0369A1', margin: '2px 0' }}>{summary.reviewed} Styles</div>
      <div style={{ fontSize: '11.5px', color: '#0284C7', fontWeight: 650 }}>Awaiting final approval</div>
    </div>
    <div
      onClick={() => setPlanStatus('APPROVED')}
      style={{
        background: planStatus === 'APPROVED' ? '#ECFDF5' : '#FFFFFF',
        padding: '12px 14px',
        borderRadius: '8px',
        border: planStatus === 'APPROVED' ? '2px solid #059669' : '1px solid #E2E8F0',
        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
        cursor: 'pointer',
      }}
    >
      <div style={{ fontSize: '11px', color: '#059669', fontWeight: 650, textTransform: 'uppercase' }}>Approved Official</div>
      <div style={{ fontSize: '22px', fontWeight: 900, color: '#047857', margin: '2px 0' }}>{summary.approved} Styles</div>
      <div style={{ fontSize: '11.5px', color: '#047857', fontWeight: 650 }}>Active line commitments</div>
    </div>
    <div
      onClick={() => setRisk('CRITICAL')}
      style={{
        background: risk === 'CRITICAL' ? '#FEF2F2' : '#FFFFFF',
        padding: '12px 14px',
        borderRadius: '8px',
        border: risk === 'CRITICAL' ? '2px solid #DC2626' : '1px solid #FECACA',
        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
        cursor: 'pointer',
      }}
    >
      <div style={{ fontSize: '11px', color: '#DC2626', fontWeight: 700, textTransform: 'uppercase' }}>Critical / Risks</div>
      <div style={{ fontSize: '22px', fontWeight: 900, color: '#DC2626', margin: '2px 0' }}>{summary.critical + summary.risk} Styles</div>
      <div style={{ fontSize: '11.5px', color: '#991B1B', fontWeight: 650 }}>{summary.critical} critical · {summary.risk} risk</div>
    </div>
    <div
      style={{
        background: summary.overloaded > 0 ? '#FEF2F2' : '#FFFFFF',
        padding: '12px 14px',
        borderRadius: '8px',
        border: summary.overloaded > 0 ? '1px solid #FECACA' : '1px solid #E2E8F0',
        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
      }}
    >
      <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>Floor Overload</div>
      <div style={{ fontSize: '22px', fontWeight: 900, color: summary.overloaded > 0 ? '#DC2626' : '#0F274E', margin: '2px 0' }}>{summary.overloaded} Styles</div>
      <div style={{ fontSize: '11.5px', color: '#64748B' }}>Machine capacity check</div>
    </div>
  </div>

  <section className="gantt-control-panel panel">
   <div className="gantt-filter-row">
    <label><span>Factory</span><select value={factory} onChange={e=>{setFactory(e.target.value);setFloor('ALL')}}><option value="ALL">All Factories ({counts.NFL+counts.NCL} lines)</option><option value="NFL">NFL · Northern Fashions Limited ({counts.NFL})</option><option value="NCL">NCL · Northern Clothing Limited ({counts.NCL})</option></select></label>
    <label><span>Floor / Section</span><select value={floor} onChange={e=>setFloor(e.target.value)}><option value="ALL">All Sewing Floors</option>{floors.map(x=>{const [f,,name]=x.split('|');return <option key={x} value={x}>{f} · {name}</option>})}</select></label>
    <label><span>Buyer</span><select value={buyer} onChange={e=>setBuyer(e.target.value)}><option value="ALL">All</option>{buyerOptions.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
    <label><span>Risk</span><select value={risk} onChange={e=>setRisk(e.target.value)}><option value="ALL">All</option><option value="ON_TRACK">On Track</option><option value="RISK">Risk</option><option value="CRITICAL">Critical</option><option value="UNKNOWN">Unknown</option></select></label>
    <label><span>Plan Status</span><select value={planStatus} onChange={e=>setPlanStatus(e.target.value)}><option value="ALL">All</option><option value="DRAFT">Draft</option><option value="REVIEWED">Reviewed</option><option value="APPROVED">Approved</option></select></label>
    <label><span>Garment Item</span><select value={itemCategory} onChange={e=>setItemCategory(e.target.value)}><option value="ALL">All Items</option><option value="SWEATSHIRT">Sweatshirt / Fleece</option><option value="TSHIRT">T-Shirt / Tee</option><option value="PANTS">Pants / Trousers</option><option value="POLO">Polo Shirt</option><option value="HOODIE">Hoodie / Jacket</option></select></label>
    <label className="gantt-search"><span>Job / Style / Item</span><input value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')jumpToSearch()}} placeholder="Search… · Enter to jump"/></label>
    <label><span>Month</span><select defaultValue="" onChange={e=>monthJump(e.target.value)}><option value="">Jump to month</option><option value="2026-08">Aug 2026</option><option value="2026-09">Sep 2026</option><option value="2026-10">Oct 2026</option><option value="2026-11">Nov 2026</option></select></label>
    <label><span>Start Date</span><input type="date" value={windowStart} onChange={e=>setWindowStart(e.target.value)}/></label>
    <label><span>Timeline</span><select value={windowDays} onChange={e=>setWindowDays(Number(e.target.value))}><option value={30}>30 days</option><option value={60}>60 days</option><option value={90}>90 days</option></select></label>
   </div>
   <div className="gantt-filter-row compact">
    <div className="sim-hours"><b>Working Hours Simulation</b>{[8,10,11,13].map(h=><button key={h} className={simHours===h?'mini-tab active':'mini-tab'} onClick={()=>setSimHours(h)}>{h}H</button>)}<button className={simHours===99?'mini-tab active':'mini-tab'} onClick={()=>setSimHours(99)}>Custom</button>{simHours===99&&<input className="hours-input" type="number" min={1} max={24} step="0.5" value={customHours} onChange={e=>setCustomHours(Number(e.target.value))}/>}<small>Simulation only — never silently changes an approved plan.</small></div>
    <div className="timeline-nav"><button className="btn btn-secondary" onClick={()=>setWindowStart(dateInput(addDays(wStart,-windowDays)))}>← Previous</button><button className="btn btn-secondary" onClick={()=>setWindowStart(dateInput(new Date()))}>Today</button><button className="btn btn-secondary" onClick={()=>setWindowStart(dateInput(addDays(wStart,windowDays)))}>Next →</button></div>
   </div>
  </section>

  <section className="gantt-toolbar panel"><div className="view-switch"><b>View By</b>{[['JOB','Job'],['ITEM','Item'],['STATUS','Present Status'],['BUYER','Buyer Code'],['STYLE','Style'],['RISK','Risk'],['LINE','Line']].map(([k,l])=><button key={k} className={view===k?'mini-tab active':'mini-tab'} onClick={()=>setView(k)}>{l}</button>)}</div><div className="view-switch"><b>Plan / Actual</b>{[['PLAN','Plan'],['ACTUAL','Actual'],['BOTH','Plan & Actual']].map(([k,l])=><button key={k} className={displayMode===k?'mini-tab active':'mini-tab'} onClick={()=>setDisplayMode(k as any)}>{l}</button>)}</div><div className="view-switch"><b>Planner Intelligence</b><button className={showBaseline?'mini-tab active':'mini-tab'} onClick={()=>setShowBaseline(v=>!v)}>Baseline</button><button className={heatmapMode?'mini-tab active':'mini-tab'} onClick={()=>setHeatmapMode(v=>!v)}>Heatmap</button><button className={showIntelligence?'mini-tab active':'mini-tab'} onClick={()=>setShowIntelligence(v=>!v)}>Insights</button><button className="mini-tab" onClick={exportCsv}>Export CSV</button><button className="mini-tab" onClick={()=>window.print()}>Snapshot / Print</button></div><div className="gantt-legend"><span className="dot ok"></span>Actual fill <span className="dot bad"></span>Overload <span className="baseline-key"></span>Baseline</div></section>

  {showIntelligence&&<section className="gantt-intelligence panel"><div className="panel-head"><div><div className="panel-title">Planner Intelligence · Control Tower</div></div><span className="status-pill neutral">{filteredRows.length} visible jobs</span></div><div className="gantt-intel-grid"><div><span>Ready ≥ 80%</span><strong>{filteredRows.filter(r=>readiness(r).pct>=80).length}</strong><small>jobs ready to feed sewing</small></div><div><span>Dependency blocked</span><strong>{filteredRows.filter(r=>readiness(r).pct<60).length}</strong><small>fabric / cutting / process / trims / IE</small></div><div><span>Machine conflicts</span><strong>{filteredRows.filter(overloaded).length}</strong><small>red plan requires action</small></div><div><span>CCD miss risk</span><strong>{filteredRows.filter(r=>r.ganttPlan?.risk==='CRITICAL').length}</strong><small>re-plan before approval</small></div></div><div className="gantt-overview-strip" title="90/60/30 day overview · darker cells indicate higher floor load">{dates.map(dt=>{const caps=visibleLines.filter((l,i)=>isFirstFloorLine(l,i)).map(l=>{const cap=floorCapacity(masterFactory(l),l.floor.code);return cap?floorUsedOnDate(masterFactory(l),l.floor.code,dt)/cap:0});const load=caps.length?Math.max(...caps):0;return <span key={dateInput(dt)} className={load>1?'hot':load>.85?'warm':load>.55?'mid':'cool'} title={`${fmtFull(dt)} · peak floor load ${Math.round(load*100)}%`}></span>})}</div></section>}

  {ganttGrid}
  {!planned.length&&<div className="empty-state"><strong>No Gantt drafts yet</strong><span>Approve T&A first, then use Auto Load Approved T&A.</span></div>}

  {pendingMove&&<div className="gantt-move-preview panel"><div><span className="status-pill">Move preview</span><h3>{displayJobNo(pendingMove.row.jobNo,pendingMove.row.buyerCode||pendingMove.row.buyer)} → {lineLabel(pendingMove.line)}</h3><p>Start {fmtFull(pendingMove.startDate)}</p></div>{(()=>{const s=simulate(pendingMove.row,effectiveSimHours());return <div className="move-preview-grid"><div><span>Hours</span><strong>{effectiveSimHours()}H</strong></div><div><span>Daily Target</span><strong>{n(s.target)}</strong></div><div><span>Expected Finish</span><strong>{fmtFull(s.finish)}</strong></div><div><span>CCD</span><strong>{fmtFull(pendingMove.row.ccd)}</strong></div><div><span>Buffer</span><strong>{s.buffer===null?'—':`${s.buffer} days`}</strong></div><div><span>Risk</span><strong>{s.risk}</strong></div></div>})()}{moveError&&<div className="nos-alert nos-alert-danger" role="alert">{moveError}</div>}<div className="gantt-drawer-actions"><button className="btn btn-secondary" onClick={()=>{setMoveError('');if(pendingMove){setRows(prev=>prev.map(r=>r.styleId===pendingMove.row.styleId?{...r,ganttPlan:pendingMove.originalPlan}:r));if(selected?.styleId===pendingMove.row.styleId)setSelected({...pendingMove.row,ganttPlan:pendingMove.originalPlan})}setPendingMove(null)}}>Cancel</button>{/already (planned|running)|is locked/.test(moveError)?<><button className="btn btn-secondary" disabled={busy} onClick={()=>confirmMove('ALLOW')}>Keep both</button><button className="btn btn-primary" disabled={busy} onClick={()=>confirmMove('PUSH')}>Move later plans</button></>:<button className="btn btn-primary" disabled={busy} onClick={()=>confirmMove()}>Confirm Move</button>}</div></div>}

  {selected&&<div className="gantt-drawer panel gantt-floating-editor" onClick={e=>e.stopPropagation()}>
   <div className="panel-head gantt-editor-head"><div style={{display:'flex',alignItems:'center',gap:'12px'}}>{selected.itemImageUrl?<img src={selected.itemImageUrl} alt="Item" style={{width:44,height:44,objectFit:'cover',borderRadius:8,border:'1px solid #cbd5e1'}}/>:<div style={{width:44,height:44,display:'grid',placeItems:'center',borderRadius:8,background:'#f1f5f9',border:'1px solid #e2e8f0',color:'#475569'}}><ItemIcon item={selected.itemDescription||selected.styleNo} size={28}/></div>}<div><div className="panel-title">{displayJobNo(selected.jobNo,selected.buyerCode||selected.buyer)} · {selected.styleNo}</div><div className="panel-sub">{selected.itemDescription} · {n(selected.orderQty)} pcs · Readiness {selectedReadiness.pct}% · {selected.ganttPlan?.ieInputStatus||'IE Pending'}</div></div></div><div className="editor-head-actions"><label className="lock-switch"><input type="checkbox" checked={Boolean(selected.ganttPlan?.locked)} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,locked:e.target.checked}})}/><span>{selected.ganttPlan?.locked?'🔒 Frozen':'🔓 Editable'}</span></label><button className="btn btn-secondary" onClick={()=>setSelected(null)}>Close</button></div></div>
   <div className="gantt-editor-tabs"><button className={editorTab==='QUICK'?'mini-tab active':'mini-tab'} onClick={()=>setEditorTab('QUICK')}>Quick Edit</button><button className={editorTab==='ADVANCED'?'mini-tab active':'mini-tab'} onClick={()=>setEditorTab('ADVANCED')}>Advanced</button><button className={editorTab==='HISTORY'?'mini-tab active':'mini-tab'} onClick={()=>setEditorTab('HISTORY')}>History</button></div>

   {editorTab==='QUICK'&&<>
    <div className="planner-popup-section compact-section"><h4>Quick planning</h4><div className="gantt-detail-grid quick-grid">
     <label><span>Factory</span><select disabled={Boolean(selected.ganttPlan?.locked)} value={selected.ganttPlan?.factoryCode||'NFL'} onChange={e=>{const targetFactory=e.target.value;const first=lines.find(l=>masterFactory(l)===targetFactory);applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,factoryCode:targetFactory,lineId:first?.id||'',lineCode:first?displayLineName(first):'',floorCode:first?.floor.code||'',workingHours:lineIsShifting(first)?16:Math.min(13,Math.max(8,Number(selected.ganttPlan?.workingHours||8))),overtimeHours:lineIsShifting(first)?0:Number(selected.ganttPlan?.overtimeHours||0),shiftProfile:lineIsShifting(first)?'A+B':'GENERAL'}})}}>{factories.map(f=><option key={f} value={f}>{f}</option>)}</select></label>
     <label><span>Line</span><select disabled={Boolean(selected.ganttPlan?.locked)} value={selected.ganttPlan?.lineId||''} onChange={e=>{const l=lines.find(x=>x.id===e.target.value);if(l)applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,lineId:l.id,lineCode:displayLineName(l),factoryCode:masterFactory(l),floorCode:l.floor.code,workingHours:lineIsShifting(l)?16:Math.min(13,Math.max(8,Number(selected.ganttPlan?.workingHours||8))),overtimeHours:lineIsShifting(l)?0:Number(selected.ganttPlan?.overtimeHours||0),shiftProfile:lineIsShifting(l)?'A+B':'GENERAL'}})}}>{lines.filter(l=>masterFactory(l)===(selected.ganttPlan?.factoryCode||'NFL')).map(l=><option key={l.id} value={l.id}>{l.floor.name} · {displayLineName(l)}</option>)}</select></label>
     <label><span>Status</span><select disabled={Boolean(selected.ganttPlan?.locked)} value={selected.ganttPlan?.planningStatus||'PLANNED'} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,planningStatus:e.target.value}})}><option>PLANNED</option><option>CONFIRMED</option><option>HOLD</option><option>COMPLETED</option></select></label>
     <label><span>Sewing Start</span><input disabled={Boolean(selected.ganttPlan?.locked)} type="date" value={dateInput(selected.ganttPlan?.startDate)} onChange={e=>recalcSelected({startDate:e.target.value})}/></label>
     <label><span>Auto / End Date</span><input disabled={Boolean(selected.ganttPlan?.locked)} type="date" value={dateInput(selected.ganttPlan?.finishDate)} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,finishDate:e.target.value}})}/></label>
     <label><span>Working Hours</span><select disabled={Boolean(selected.ganttPlan?.locked)||selectedIsShifting} value={selectedIsShifting?16:Number(selected.ganttPlan?.workingHours||8)} onChange={e=>recalcSelected({workingHours:Number(e.target.value)})}>{(selectedIsShifting?[16]:[8,9,10,11,12,13]).map(h=><option key={h} value={h}>{h}H</option>)}</select></label>
     <label><span>OT Hours</span><input disabled={Boolean(selected.ganttPlan?.locked)||selectedIsShifting} type="number" min="0" max="8" step="0.5" value={selectedIsShifting?0:Number(selected.ganttPlan?.overtimeHours||0)} onChange={e=>recalcSelected({overtimeHours:Number(e.target.value)})}/></label>
     <label><span>SMV · IE</span><input disabled type="number" value={Number(selected.ieBulletin?.smv??selected.ganttPlan?.smv??0)||''}/></label>
     <label><span>Standard Target · IE</span><input disabled type="number" value={standardTarget(selected)||''}/></label>
     <label><span>Required Manpower · IE</span><input disabled type="number" value={requiredManpower(selected)||''}/></label>
     <label><span>Actual Present / Assigned</span><input disabled type="number" value={actualAssigned(selected)||''} placeholder="Daily assign report"/></label>
     <label><span>Actual Target</span><input disabled type="number" value={actualTarget(selected)||''} placeholder="Daily assign report"/></label>
     <label><span>Efficiency % · IE</span><input disabled type="number" value={Number(selected.ieBulletin?.achievableEfficiencyPct??selected.ganttPlan?.efficiencyPct??65)}/></label>
     <label><span>Required Machine · IE</span><input disabled type="number" value={machineNeed(selected)||''}/></label>
     <label><span>Actual Qty</span><input type="number" min="0" max={Number(selected.orderQty||0)} value={Number(selected.ganttPlan?.actualQty??selected.sectionData?.sewing?.productionQty??0)} onChange={e=>recalcSelected({actualQty:Number(e.target.value)})}/></label>
     <label className="gantt-remark-field"><span>Planner Remark</span><textarea disabled={Boolean(selected.ganttPlan?.locked)} value={selected.ganttPlan?.remark||''} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,remark:e.target.value}})} placeholder="Planning remark / change reason"/></label>
    </div></div>
    {selectedSimulation&&<div className="planner-popup-section compact-section"><h4>Live forecast</h4><div className="planner-metric-grid quick-metrics"><div><span>Daily Target</span><strong>{n(selectedSimulation.target)}</strong><small>pcs/day</small></div><div><span>Remaining</span><strong>{n(selectedSimulation.remaining)}</strong><small>{selectedProgress.toFixed(1)}% complete</small></div><div><span>Required Days</span><strong>{selectedSimulation.prodDays}</strong><small>{selectedSimulation.totalHours} hr/day</small></div><div><span>Forecast Finish</span><strong>{fmtFull(selectedSimulation.finish)}</strong><small>CCD {fmtFull(selected.ccd)}</small></div><div><span>Buffer</span><strong>{selectedSimulation.buffer===null?'—':`${selectedSimulation.buffer} d`}</strong><small>{selectedSimulation.risk}</small></div><div><span>Shift</span><strong>{selectedIsShifting?'A+B · 16H':(selected.ganttPlan?.shiftProfile||'GENERAL')}</strong><small>{selectedIsShifting?'No OT':'General line'}</small></div></div><div className="progress-forecast"><div><span style={{width:`${selectedProgress}%`}}></span></div></div></div>}
    {selectedChangeover.old&&<div className="planner-popup-section compact-section"><h4>Changeover machine requirement</h4><div className="panel-sub">Previous: {displayJobNo(selectedChangeover.old.jobNo,selectedChangeover.old.buyerCode||selectedChangeover.old.buyer)} · New: {displayJobNo(selected.jobNo,selected.buyerCode||selected.buyer)}</div><div className="table-scroll"><table className="data-table compact-table"><thead><tr><th>Machine</th><th>Old Job</th><th>New Job</th><th>Action</th></tr></thead><tbody>{selectedChangeover.rows.map((x:any)=><tr key={x.machineType}><td>{x.machineType}</td><td>{x.oldQty}</td><td>{x.newQty}</td><td><strong>{x.delta>0?`Add ${x.delta}`:x.delta<0?`Remove ${Math.abs(x.delta)}`:'No change'}</strong></td></tr>)}{!selectedChangeover.rows.length&&<tr><td colSpan={4}>Type-wise machine detail is not available in one of the two IE Bulletins.</td></tr>}</tbody></table></div></div>}
   </>}

   {editorTab==='ADVANCED'&&<>
    <div className="planner-popup-section compact-section"><h4>Advanced capacity settings</h4><div className="gantt-detail-grid">
     <label><span>Shift Profile</span><select disabled={Boolean(selected.ganttPlan?.locked)||selectedIsShifting} value={selectedIsShifting?'A+B':(selected.ganttPlan?.shiftProfile||'GENERAL')} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,shiftProfile:e.target.value}})}>{selectedIsShifting?<option value="A+B">A + B Shift · 16H</option>:<><option value="GENERAL">General</option><option value="EXTENDED">Extended</option><option value="RECOVERY">Recovery</option><option value="CUSTOM">Custom</option></>}</select></label>
     <label><span>Pre-Start</span><input disabled={Boolean(selected.ganttPlan?.locked)} type="date" value={dateInput(selected.ganttPlan?.preStartDate)} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,preStartDate:e.target.value}})}/></label>
     <label><span>Learning Start Eff. %</span><input disabled={Boolean(selected.ganttPlan?.locked)} type="number" min="1" max="100" step="0.1" value={Number(selected.ganttPlan?.learningEfficiencyPct??Math.max(35,Number(selected.ganttPlan?.efficiencyPct||65)-10))} onChange={e=>recalcSelected({learningEfficiencyPct:Number(e.target.value)})}/></label>
     <label><span>Achievement %</span><input disabled={Boolean(selected.ganttPlan?.locked)} type="number" min="0" max="200" step="0.1" value={Number(selected.ganttPlan?.achievementPct??selected.sectionData?.sewing?.achievementPct??0)} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,achievementPct:Number(e.target.value)}})}/></label>
     <label><span>Changeover Minutes</span><input disabled={Boolean(selected.ganttPlan?.locked)} type="number" min="0" step="15" value={Number(selected.ganttPlan?.changeoverMinutes||0)} onChange={e=>recalcSelected({changeoverMinutes:Number(e.target.value)})}/></label>
     <label className="checkbox-field"><span>Working Calendar</span><span><input disabled={Boolean(selected.ganttPlan?.locked)} type="checkbox" checked={selected.ganttPlan?.skipSunday??true} onChange={e=>recalcSelected({skipSunday:e.target.checked})}/> Skip Sunday</span></label>
    </div></div>
    <div className="planner-popup-section compact-section"><h4>Readiness & bottleneck</h4><div className="readiness-head"><strong>{selectedReadiness.pct}% Ready</strong><span>{selectedBottlenecks.length?`${selectedBottlenecks.length} action(s) required`:'Ready for sewing'}</span></div><div className="readiness-grid">{selectedReadiness.checks.map((x:any)=><div key={x.name} className={x.ok?'ready':'blocked'}><b>{x.ok?'✓':'!'}</b><span>{x.name}</span><small>{x.detail}</small></div>)}</div>{selectedBottlenecks.length>0&&<div className="bottleneck-list">{selectedBottlenecks.map((x,i)=><span key={i}>⚠ {x}</span>)}</div>}</div>
    <div className="planner-popup-section compact-section"><h4>Smart line recommendation</h4><div className="recommend-grid">{selectedRecommendations.map((x:any,i:number)=><button key={x.line.id} type="button" disabled={Boolean(selected.ganttPlan?.locked)} className={i===0?'recommend-card best':'recommend-card'} onClick={()=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,lineId:x.line.id,lineCode:displayLineName(x.line),factoryCode:masterFactory(x.line),floorCode:x.line.floor.code}})}><span>{i===0?'Best fit':'Alternative'}</span><strong>{lineLabel(x.line)}</strong><small>{x.score}% fit · {x.conflicts} conflict day(s) · {x.avail} M/C spare</small></button>)}</div><div className="whatif-row"><button type="button" className="btn btn-secondary" disabled={Boolean(selected.ganttPlan?.locked)} onClick={autoReplan}>Auto Re-plan Best Line</button><span>Advanced calculations load only on this tab.</span></div></div>
    <div className="planner-popup-section compact-section"><h4>Split / multi-line planning</h4><div className="split-controls"><select disabled={Boolean(selected.ganttPlan?.locked)} value={splitLineId} onChange={e=>setSplitLineId(e.target.value)}><option value="">Select 2nd line…</option>{lines.filter(l=>l.id!==selected.ganttPlan?.lineId&&masterFactory(l)===(selected.ganttPlan?.factoryCode||'NFL')).map(l=><option key={l.id} value={l.id}>{lineLabel(l)}</option>)}</select><input disabled={Boolean(selected.ganttPlan?.locked)} type="number" min="1" max="99" value={splitPct} onChange={e=>setSplitPct(Number(e.target.value))}/><button type="button" className="btn btn-secondary" disabled={!splitLineId||Boolean(selected.ganttPlan?.locked)} onClick={addSplit}>Add Allocation</button></div><div className="split-list">{(selected.ganttPlan?.splitPlan||[]).length?(selected.ganttPlan.splitPlan||[]).map((x:any)=><span key={x.lineId}><b>{x.lineCode}</b> {x.pct}% · {n(x.qty)} pcs <button type="button" disabled={Boolean(selected.ganttPlan?.locked)} onClick={()=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,splitPlan:selected.ganttPlan.splitPlan.filter((y:any)=>y.lineId!==x.lineId)}})}>×</button></span>):<small>No parallel allocation. Main line carries 100%.</small>}</div></div>
   </>}

   {editorTab==='HISTORY'&&<div className="planner-popup-section compact-section"><h4>Baseline, revision & change history</h4><div className="baseline-compare"><div><span>Original Baseline</span><strong>{fmtFull(selected.ganttPlan?.baselineStartDate)} → {fmtFull(selected.ganttPlan?.baselineFinishDate)}</strong></div><div><span>Current Revised</span><strong>{fmtFull(selected.ganttPlan?.startDate)} → {fmtFull(selected.ganttPlan?.finishDate)}</strong></div><div><span>Variance</span><strong>{selected.ganttPlan?.baselineFinishDate?`${daysBetween(d(selected.ganttPlan.baselineFinishDate)!,d(selected.ganttPlan.finishDate)!)} day(s)`:'Baseline created on first approval'}</strong></div></div><div className="history-list">{history.slice(0,8).map((h:any)=><div key={h.id}><span>{fmtFull(h.createdAt)}</span><strong>{String(h.action||'').replaceAll('_',' ')}</strong></div>)}{!history.length&&<small>Loading or no saved Gantt revisions yet.</small>}</div></div>}

   <div className="gantt-drawer-actions sticky-actions"><button className="btn btn-secondary" disabled={busy||Boolean(selected.ganttPlan?.locked)} onClick={undoSelected}>Undo Last Saved Change</button><button className="btn btn-primary" disabled={busy} onClick={saveSelectedReview}>Save Review</button>{selected.ganttPlan?.status!=='APPROVED'&&<button className="btn btn-primary" disabled={busy||Boolean(selected.ganttPlan?.locked)||selectedReadiness.pct<40} onClick={()=>approve([selected.styleId])}>Approve Official Plan</button>}</div>
  </div>}
 </Shell>
}
