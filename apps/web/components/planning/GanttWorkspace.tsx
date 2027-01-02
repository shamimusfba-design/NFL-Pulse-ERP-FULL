'use client';
import { monthOf, monthText, weekText } from '../../lib/week';
import { DateInput } from '../ui/DateInput';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { buyerName } from '../../lib/buyer';
import { displayJobNo, jobWithBuyer, jobSearch } from '../../lib/display';
import { fmtDate, fmtDay } from '../../lib/format';
import { weekOf } from '../../lib/quality';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { closedDays, DayEntry, Calendar, dayColumns, dayPart, DELAY_REASONS, delayName, floorLoads, isOff, spreadTargets, lineBars, lineGaps, DAY_RANGES, dayWidth, fitText, itemMix, planOn, suitOf, newTrial, Trial, withTrial } from '../../lib/gantt';
import { LEARNING_DAYS, largestShare, runningPace, sewingDays } from '../../lib/planning-curve';
import { readStore, writeStore } from '../shell/store';
import { useBarCard } from './bar-card';
import { BarCard, BarPic, DayTargets, FollowTable, Tray, TrialBar } from './GanttParts';
import { ClashPanel, DayPanel, DropPanel, Fix, FixList, FloorPanel, LinePanel, OffDaysPanel, Revision, RevisionBar, WeekLoad } from './GanttSide';
import { Better, betterKey, BetterPanel, Replan, ReplanPanel, Watch } from './GanttWatch';
import { floorText, LineRating, RatedLine } from './LineRating';
import { ItemIcon } from '../ItemIcon';
import { PickList, Tabs, Text, Tools } from '../fabric/kit';
import { Alert, Button, FactorySelect, FilterSelect } from '../ui';
import '../quality/quality.css';
import './planning.css';
import './gantt.css';

type LineMaster = {
  id:string; code:string; name:string;
  floor:{code:string;name:string;section:{code:string;name:string;factory:{code:string;name:string}}};
  machinePools?:{id:string;name:string;machineCount:number;capability?:any;active:boolean}[];
};

const DAY_MS=86400000,FLOOR_KEY='nfl-gantt-floor',SEEN_KEY='nfl-gantt-better';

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
function fmtFull(v:any){const x=d(v);return x?fmtDate(x):'—'}
function n(v:any){return Number(v||0).toLocaleString()}
/** the same limits as the server */
const riskFor=(ccd:string|null,finish:string)=>{if(!ccd)return 'UNKNOWN';const left=daysBetween(new Date(finish),new Date(ccd.slice(0,10)));return left<0?'CRITICAL':left<=2?'RISK':'ON_TRACK'};
function riskClass(r:string){return r==='CRITICAL'?'gantt-critical':r==='RISK'?'gantt-risk':r==='ON_TRACK'?'gantt-ok':'gantt-normal'}
function addDays(v:Date,days:number){const x=new Date(v);x.setDate(x.getDate()+days);return x}
function daysBetween(a:Date,b:Date){return Math.round((Date.UTC(b.getFullYear(),b.getMonth(),b.getDate())-Date.UTC(a.getFullYear(),a.getMonth(),a.getDate()))/DAY_MS)}
/** days since 1970 */
const absDay=(x:Date)=>daysBetween(new Date(1970,0,1),x);
function masterFactory(l:LineMaster){return l.floor.section.factory.code}
function displayLineName(l:LineMaster){return String(l.name||l.code||'').trim()}
function naturalLineCompare(a:LineMaster,b:LineMaster){return displayLineName(a).localeCompare(displayLineName(b),undefined,{numeric:true,sensitivity:'base'})}
function lineLabel(l:LineMaster){return `${masterFactory(l)} · ${l.floor.name} · ${displayLineName(l)}`}
function plannedLineMatch(r:any,l:LineMaster){
 const g=r.ganttPlan||{}; if(g.lineId)return g.lineId===l.id;
 return String(g.factoryCode||'NFL').toUpperCase()===masterFactory(l).toUpperCase()&&String(g.lineCode||'').toUpperCase()===displayLineName(l).toUpperCase();
}
function floorKey(l:LineMaster){return `${masterFactory(l)}|${l.floor.code}`}
function floorId(l:LineMaster){return `${floorKey(l)}|${l.floor.name}`}
// A plan from the factory's line plan sheet keeps the hours of the sheet.
function rowIsShifting(r:any){return !r?.ganttPlan?.fromLinePlan&&String(r?.ganttPlan?.factoryCode||'').toUpperCase()==='NFL'&&NFL_SHIFTING_LINES.has(String(r?.ganttPlan?.lineCode||'').toUpperCase())}
function lineIsShifting(l?:LineMaster|null){return Boolean(l&&masterFactory(l)==='NFL'&&NFL_SHIFTING_LINES.has(displayLineName(l).toUpperCase()))}


export function SewingGantt({top}:{top?:React.ReactNode}){
 const [revs,setRevs]=useState<{holidays:DayEntry[];limits?:Record<string,number>;can:boolean;floors:Revision[]}|null>(null);
 // A Sunday can be open on one floor only, so every floor has its own days ("NFL|Sewing-01"; '' is the factory).
 const calendar=useMemo(()=>{const made=new Map<string,Calendar>();return (floor='')=>{let c=made.get(floor);if(!c)made.set(floor,c=closedDays(revs?.holidays,floor||undefined));return c}},[revs]),holidayName=useMemo(()=>new Map((revs?.holidays||[]).filter(h=>h.name).map(h=>[String(h.date).slice(0,10),h.name!])),[revs]);
 const [lineOpen,setLineOpen]=useState(''),[dayOpen,setDayOpen]=useState<{dates:string[];floor?:string;work?:'GENERAL'|'OT';hours?:number}|null>(null),[offOpen,setOffOpen]=useState(false),[floorOpen,setFloorOpen]=useState(''),[tools,setTools]=useState(false);
 const [clashLine,setClashLine]=useState(''); const [weekOn,setWeekOn]=useState(''); const [undoId,setUndoId]=useState('');
 // Called after every save: what needs another plan, and which line is better now, follows from the plans of this moment.
 const loadRevs=()=>{api('/planning/lines/watch').then(x=>{if(Array.isArray(x?.replan))setWatch(x)}).catch(()=>undefined);return api('/planning/line-plan/revisions').then(x=>{if(Array.isArray(x?.floors))setRevs(x)}).catch(()=>undefined)};
 const [watch,setWatch]=useState<Watch>({replan:[],better:[]}),[watchOpen,setWatchOpen]=useState<''|'REPLAN'|'BETTER'>(''),[seen,setSeen]=useState<Set<string>>(new Set()),[found,setFound]=useState('');
 const [savedRows,setRows]=useState<any[]>([]);
 const [lines,setLines]=useState<LineMaster[]>([]);
 // A plan can carry the id of a line record that is no longer listed. Such a plan is matched by its line name.
 const withLine=useMemo(()=>{const ids=new Set(lines.map(l=>l.id));return (r:any)=>{const g=r?.ganttPlan;if(!g?.lineCode||ids.has(g.lineId))return r;const bare={...r,ganttPlan:{...g,lineId:undefined}},line=lines.find(l=>plannedLineMatch(bare,l));return line?{...r,ganttPlan:{...g,lineId:line.id,floorCode:line.floor.code}}:bare}},[lines]);
 const [trial,setTrial]=useState<Trial|null>(null); const [onlyUsed,setOnlyUsed]=useState(false);
 const [busy,setBusy]=useState(false); const [msg,setMsg]=useState(''); const [error,setError]=useState('');
 const [view,setView]=useState('JOB'); const [displayMode,setDisplayMode]=useState<'PLAN'|'ACTUAL'|'BOTH'>('BOTH'); const [selected,setSelected]=useState<any>(null); const [pendingMove,setPendingMove]=useState<{row:any;line:LineMaster;startDate:string;finishDate:string;originalPlan:any;/** overtime only: the days are given, the line stays */patch?:Record<string,unknown>}|null>(null);
 // On the saved plans lie, in this order, the plans of a what-if and the bar that was just dropped. The saved rows themselves only change after a save.
 const rows=useMemo(()=>withTrial(savedRows,trial).map(r=>withLine(pendingMove?.row.styleId===r.styleId?{...pendingMove!.row,ganttPlan:{...pendingMove!.row.ganttPlan,risk:riskFor(pendingMove!.row.ccd,pendingMove!.finishDate)}}:r)),[savedRows,withLine,trial,pendingMove]);
 const [factory,setFactory]=useState('ALL'); const [floorPick,setFloorPick]=useState(''); const [buyer,setBuyer]=useState('ALL'); const [risk,setRisk]=useState('ALL'); const [planStatus,setPlanStatus]=useState('ALL'); const [query,setQuery]=useState('');
 const [itemCategory,setItemCategory]=useState('ALL'); const [month,setMonth]=useState(''); const [week,setWeek]=useState(''); const [mr,setMr]=useState('');
 const [windowDays,setWindowDays]=useState(30); const [windowStart,setWindowStart]=useState(()=>dateInput(addDays(new Date(),-7)));
 const [moveHours,setMoveHours]=useState(0); // 0 = the hours already in the plan
 const [showBaseline,setShowBaseline]=useState(true); const [history,setHistory]=useState<any[]>([]);
 const [splitLineId,setSplitLineId]=useState(''); const [splitPct,setSplitPct]=useState(50);
 const [moveError,setMoveError]=useState('');
 const [editorTab,setEditorTab]=useState<'QUICK'|'ADVANCED'|'HISTORY'>('QUICK');
 const dragRef=useRef<{styleId:string;ghost?:HTMLElement;startX:number;startY:number;el:HTMLElement;moving:boolean}|null>(null);
 const [suit,setSuit]=useState<{by:Map<string,{tone:string;start:string;finish:string}>}|null>(null);
 const suppressClickRef=useRef(false),[dragId,setDragId]=useState('');
 const card=useBarCard<any>(r=>openEditor(r)); const [trayOpen,setTrayOpen]=useState(false); const [full,setFull]=useState(false);
 useEffect(()=>{if(!full)return;const out=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented)setFull(false)};window.addEventListener('keydown',out);return()=>window.removeEventListener('keydown',out)},[full]);
 useEffect(()=>{setFloorPick(readStore(FLOOR_KEY,''))},[]);
 function setFloor(v:string){setFloorPick(v);writeStore(FLOOR_KEY,v)}
 async function loadLines(){try{const l=await api('/masters/lines');setLines((l||[]).filter((x:LineMaster)=>['NFL','NCL'].includes(masterFactory(x))).sort((a:LineMaster,b:LineMaster)=>masterFactory(a).localeCompare(masterFactory(b))||a.floor.code.localeCompare(b.floor.code,undefined,{numeric:true})||naturalLineCompare(a,b)))}catch(e:any){setError(e.message)}}
 const firstLoad=useRef(false); // when nothing is planned around today, open at the last planned weeks
 async function loadRows(){try{setError('');const start=d(windowStart)||new Date();const end=addDays(start,Math.max(1,windowDays)-1);const params=new URLSearchParams({from:dateInput(start),to:dateInput(end)});if(factory!=='ALL')params.set('factory',factory);const g=await api(`/planning/gantt?${params.toString()}`);if(!firstLoad.current){firstLoad.current=true;if(Array.isArray(g)&&!g.length){const starts=(await api('/planning/gantt')).map((r:any)=>dateInput(r.ganttPlan?.startDate)).filter(Boolean).sort();const last=d(starts.at(-1));if(last){setWindowStart(dateInput(addDays(last,-30)));return}}}setRows(Array.isArray(g)?g:[])}catch(e:any){setError(e.message)}}
 
 useEffect(()=>{loadLines();loadRevs()},[]);
 useEffect(()=>{const timer=setTimeout(()=>{loadRows()},180);return()=>clearTimeout(timer)},[windowStart,windowDays,factory]);
 useEffect(()=>{let active=true;if(editorTab!=='HISTORY'||!selected?.styleId){if(editorTab!=='HISTORY')setHistory([]);return}api(`/planning/gantt/styles/${selected.styleId}/history`).then((x:any)=>{if(active)setHistory(Array.isArray(x)?x:[])}).catch(()=>{if(active)setHistory([])});return()=>{active=false}},[selected?.styleId,editorTab]);
 async function generate(){setBusy(true);try{const r=await api('/planning/gantt/generate',{method:'POST'});setMsg(r.message);await loadRows();loadRevs()}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function update(styleId:string,patch:any,rethrow=false){setBusy(true);setError('');try{
  if(trial){await tryPlan([...trial.changes,{styleId,...patch}]);return}
  const {follow,...plan}=await api(`/planning/gantt/styles/${styleId}`,{method:'PUT',body:JSON.stringify(patch)});setMsg(plan.pushedPlans?`Plan saved. ${plan.pushedPlans} ${plan.pushedPlans===1?'job':'jobs'} moved.`:'Plan saved.');setUndoId(styleId);if(plan.pushedPlans)loadRows();loadRevs();setRows(prev=>prev.map(r=>r.styleId===styleId?{...r,ganttPlan:plan,follow}:r));setSelected((prev:any)=>prev?.styleId===styleId?{...prev,ganttPlan:plan,follow}:prev);
 }catch(e:any){if(rethrow)throw e;setError(e.message)}finally{setBusy(false)}}
 // What-if: the server calculates all changes together and saves nothing, until the planner keeps them.
 async function tryPlan(changes:any[]){
  if(!changes.length){setTrial(newTrial());setSelected(null);return}
  const {plans}=await api('/planning/gantt/what-if',{method:'POST',body:JSON.stringify({changes})}),known=new Map([...savedRows,...(trial?.saved.values()||[])].map(r=>[r.styleId,r] as const)),missing=plans.filter((p:any)=>!known.has(p.styleId));
  if(missing.length)for(const r of await api('/planning/gantt'))if(missing.some((p:any)=>p.styleId===r.styleId))known.set(r.styleId,r);
  setMsg('');setTrial({changes,plans:new Map(plans.map((p:any)=>[p.styleId,p])),saved:new Map(plans.flatMap((p:any)=>known.has(p.styleId)?[[p.styleId,known.get(p.styleId)]]:[]) as [string,any][])});
  setSelected((prev:any)=>{const p=prev&&plans.find((x:any)=>x.styleId===prev.styleId);return p?{...prev,ganttPlan:p.ganttPlan,follow:p.follow}:prev});
 }
 const putPlan=(styleId:string,change:any)=>update(styleId,change,true);
 async function undoLast(){if(!undoId)return;setBusy(true);setError('');try{await api(`/planning/gantt/styles/${undoId}/undo`,{method:'POST'});setMsg('Last change taken back.');setUndoId('');setSelected(null);await loadRows();loadRevs()}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function submitPlan(f:string){setBusy(true);setError('');try{const x=await api('/planning/line-plan/revisions',{method:'POST',body:JSON.stringify({floor:f})});setMsg(x.revision?`Revision ${x.revision} submitted.`:'Line plan submitted.');setUndoId('');await loadRevs()}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function trialStep(work:()=>Promise<void>){setBusy(true);setError('');try{await work()}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 const undoTrial=()=>trialStep(()=>tryPlan(trial!.changes.slice(0,-1)));
 const keepTrial=()=>trialStep(async()=>{const r=await api('/planning/gantt/what-if',{method:'POST',body:JSON.stringify({changes:trial!.changes,keep:true})});setTrial(null);setSelected(null);setMsg(`Plan saved. ${r.plans.length} ${r.plans.length===1?'job':'jobs'} changed.`);await loadRows();loadRevs()});
 function dropTrial(){setTrial(null);setPendingMove(null);setMoveError('');setSelected(null);setError('')}
 async function approve(ids?:string[]){setBusy(true);try{const r=await api('/planning/gantt/approve',{method:'POST',body:JSON.stringify(ids?.length?{styleIds:ids}:{})});setMsg(r.message);await loadRows();loadRevs()}catch(e:any){setError(e.message)}finally{setBusy(false)}}

 const planned=useMemo(()=>rows.filter(r=>r.ganttPlan?.lineCode&&r.ganttPlan?.startDate&&r.ganttPlan?.finishDate),[rows]);
 const factories=useMemo(()=>Array.from(new Set(lines.map(masterFactory))),[lines]);
 const floors=useMemo(()=>Array.from(new Set(lines.filter(l=>factory==='ALL'||masterFactory(l)===factory).map(floorId))),[lines,factory]);
 // One floor at a time: the one chosen last, else the first with a plan.
 const floor=useMemo(()=>floorPick==='ALL'||floors.includes(floorPick)?floorPick:floors.find(f=>lines.some(l=>floorId(l)===f&&planned.some(r=>plannedLineMatch(r,l))))||floors[0]||'ALL',[floorPick,floors,lines,planned]);
 const visibleLines=useMemo(()=>lines.filter(l=>(factory==='ALL'||masterFactory(l)===factory)&&(floor==='ALL'||floorId(l)===floor)),[lines,factory,floor]);
 const itemOptions=useMemo(()=>[...new Set(planned.map(r=>r.itemGroup))].filter(Boolean).sort() as string[],[planned]);
 const buyerOptions=useMemo(()=>Array.from(new Set(planned.map(r=>buyerName(r.buyerCode||r.buyer)))).sort(),[planned]);
 const monthOptions=useMemo(()=>[...new Set([...planned.map(r=>monthOf(r.ccd)),month])].filter(Boolean).sort(),[planned,month]);
 const weekOptions=useMemo(()=>[...new Set([...planned.map(r=>weekOf(r.ccd)),week])].filter(Boolean).filter(w=>!month||w===week||planned.some(r=>weekOf(r.ccd)===w&&monthOf(r.ccd)===month)).sort(),[planned,week,month]);
 const mrOptions=useMemo(()=>[...new Set([...planned.map(r=>r.merchandiser),mr])].filter(Boolean).sort(),[planned,mr]);
 const filteredRows=useMemo(()=>planned.filter(r=>{
   if(factory!=='ALL'&&(r.ganttPlan?.factoryCode||'NFL')!==factory)return false;
   if(buyer!=='ALL'&&buyerName(r.buyerCode||r.buyer)!==buyer)return false;
   if(risk!=='ALL'&&r.ganttPlan?.risk!==risk)return false;
   if(month&&monthOf(r.ccd)!==month)return false;
   if(week&&weekOf(r.ccd)!==week)return false;
   if(mr&&r.merchandiser!==mr)return false;
   if(view==='RISK'&&(r.ganttPlan?.risk==='ON_TRACK'||!r.ganttPlan?.risk))return false;
   if(planStatus!=='ALL'&&r.ganttPlan?.status!==planStatus)return false;
   if(itemCategory!=='ALL'&&r.itemGroup!==itemCategory)return false;
   if(query.trim()&&!`${jobSearch(r.jobNo,r.buyerCode||r.buyer)} ${r.styleNo} ${r.itemDescription}`.toLowerCase().includes(query.trim().toLowerCase()))return false;
   return true;
 }),[planned,factory,buyer,risk,planStatus,itemCategory,query,view,month,week,mr]);
 const shownFloor=useMemo(()=>{if(floor==='ALL')return '';const [f,,name]=floor.split('|');return `${f}|${name}`},[floor]);
 // In the week and month view one heading stands for the days from Monday to Sunday.
 const wStart=useMemo(()=>d(windowStart)||new Date(),[windowStart]);
 // A day off of every floor on the screen has no place in the chart: only working days are columns.
 const columns=useMemo(()=>{const cals=floor==='ALL'?[...new Set(visibleLines.map(l=>`${masterFactory(l)}|${l.floor.name}`))].map(f=>calendar(f)):[calendar(shownFloor)];return dayColumns(dateInput(wStart),windowDays,day=>(cals.length?cals:[calendar()]).every(c=>isOff(day,c)))},[wStart,windowDays,calendar,floor,visibleLines,shownFloor]);
 const dates=useMemo(()=>columns.days.map(x=>d(`${x}T00:00:00`)!),[columns]);
 const weeks=useMemo(()=>{const out:{key:string;first:Date;days:number}[]=[];for(const dt of dates){const key=dateInput(addDays(dt,-((dt.getDay()+6)%7)));if(out.at(-1)?.key!==key)out.push({key,first:dt,days:0});out[out.length-1].days++}return out},[dates]);
 const shell=useRef<HTMLElement>(null),[room,setRoom]=useState({width:0,font:12});
 useEffect(()=>{const el=shell.current;if(!el)return;const see=()=>{const label=el.querySelector<HTMLElement>('.gantt-axis>.gantt-line-label')?.offsetWidth||0,text=el.querySelector('.gantt-bar-copy'),next={width:el.clientWidth-label-1,font:text?parseFloat(getComputedStyle(text).fontSize):12};setRoom(had=>had.width===next.width&&had.font===next.font?had:next)},o=new ResizeObserver(see);o.observe(el);see();return()=>o.disconnect()},[savedRows,full,windowDays]);
 const DAY_W=dayWidth(room.width,dates.length,windowDays),timelineWidth=dates.length*DAY_W,zoom=DAY_W>=38?'DAY':DAY_W>=14?'WEEK':'MONTH',/** few days: two rows of text in a bar */rich=windowDays<=15;
 /** Other days: with today in the chart they start at today, otherwise where the chart stands. */
 function showDays(count:number){const today=new Date();if(today>=wStart&&today<=addDays(wStart,windowDays))setWindowStart(dateInput(addDays(today,count<=15?-1:-7)));setWindowDays(count)}
 function machineNeed(r:any){return Math.max(0,Number(r.ieBulletin?.machineQty??r.ganttPlan?.machineQty??0))}
 function requiredManpower(r:any){return Math.max(0,Number(r.ieBulletin?.manpower??r.ganttPlan?.manpower??0))}
 function standardTarget(r:any){return Math.max(0,Number(r.ieBulletin?.dailyTarget??r.ganttPlan?.standardTarget??r.ganttPlan?.baseDailyTarget??0))}
 function reqMap(r:any){const m=new Map<string,number>();for(const x of (r?.ieBulletin?.machineRequirements||r?.ganttPlan?.machineRequirements||[])){const k=String(x.machineType||'').trim();if(k)m.set(k,(m.get(k)||0)+Number(x.qty||0))}return m}
 function previousJob(r:any){const line=String(r?.ganttPlan?.lineCode||'').toUpperCase(),fac=String(r?.ganttPlan?.factoryCode||'NFL').toUpperCase(),start=d(r?.ganttPlan?.startDate);if(!line||!start)return null;return planned.filter(x=>x.styleId!==r.styleId&&String(x.ganttPlan?.lineCode||'').toUpperCase()===line&&String(x.ganttPlan?.factoryCode||'NFL').toUpperCase()===fac&&d(x.ganttPlan?.finishDate)&&d(x.ganttPlan?.finishDate)!<=start).sort((a,b)=>(d(b.ganttPlan.finishDate)?.getTime()||0)-(d(a.ganttPlan.finishDate)?.getTime()||0))[0]||null}
 function changeoverDelta(r:any){const old=previousJob(r);if(!old)return {old:null,rows:[] as any[]};const a=reqMap(old),b=reqMap(r),keys=Array.from(new Set([...a.keys(),...b.keys()])).sort();return {old,rows:keys.map(machineType=>{const oldQty=a.get(machineType)||0,newQty=b.get(machineType)||0;return{machineType,oldQty,newQty,delta:newQty-oldQty}}).filter(x=>x.oldQty||x.newQty)}}
 function lineMachineCount(line:LineMaster){return Math.max(0,(line.machinePools||[]).filter(x=>x.active).reduce((sum,x)=>sum+Number(x.machineCount||0),0))}
 const lineById=useMemo(()=>new Map(lines.map(l=>[l.id,l] as const)),[lines]);
 const lineByCode=useMemo(()=>new Map(lines.map(l=>[`${masterFactory(l).toUpperCase()}|${l.floor.code.toUpperCase()}|${displayLineName(l).toUpperCase()}`,l] as const)),[lines]);
 /** Start and finish on one line: a job on two lines can have other dates on each. */
 const spanOn=(r:any,l:LineMaster)=>{const g=planOn(r.ganttPlan,masterFactory(l),displayLineName(l));return{start:dateInput(g.startDate),finish:dateInput(g.finishDate)}};
 const floorKeyName=(l:LineMaster)=>`${masterFactory(l)}|${l.floor.name}`;
 const floorCapacityIndex=useMemo(()=>{const m=new Map<string,number>();for(const l of lines){const k=floorKeyName(l);m.set(k,(m.get(k)||0)+lineMachineCount(l))}return m},[lines]);
 /** the figure Planning wrote for the floor; without one the machines of its lines, which only warn */
 const floorLimit=(f:string)=>Number(revs?.limits?.[f]||0),floorCapacity=(f:string)=>floorLimit(f)||floorCapacityIndex.get(f)||0;
 const floorDays=(line?:LineMaster|null)=>calendar(line?`${masterFactory(line)}|${line.floor.name}`:''),daysOf=(r:any)=>floorDays(lines.find(l=>plannedLineMatch(r,l)));
 function activeOnDate(r:any,dt:Date){const s=d(r.ganttPlan?.startDate),f=d(r.ganttPlan?.finishDate);if(!s||!f)return false;const x=new Date(dt.getFullYear(),dt.getMonth(),dt.getDate());const ss=new Date(s.getFullYear(),s.getMonth(),s.getDate());const ff=new Date(f.getFullYear(),f.getMonth(),f.getDate());return x>=ss&&x<=ff}
 function splitPctTotal(r:any){return Math.min(99,(r.ganttPlan?.splitPlan||[]).reduce((a:number,x:any)=>a+Number(x.pct||0),0))}
 function allocationPctForLine(r:any,line:LineMaster){const split=(r.ganttPlan?.splitPlan||[]).find((x:any)=>x.lineId===line.id);if(split)return Math.max(0,Math.min(100,Number(split.pct||0)));if(plannedLineMatch(r,line))return Math.max(1,100-splitPctTotal(r));return 0}
 const capacityIndex=useMemo(()=>{const from=dateInput(wStart),to=dateInput(addDays(wStart,windowDays-1)),jobs=planned.filter(r=>!['COMPLETED','CANCELLED'].includes(String(r.ganttPlan?.planningStatus||'').toUpperCase())).flatMap(r=>{const g=r.ganttPlan,main=lineById.get(g.lineId)||lineByCode.get(`${String(g.factoryCode||'NFL').toUpperCase()}|${String(g.floorCode||'').toUpperCase()}|${String(g.lineCode||'').toUpperCase()}`);
  return [{line:main,pct:100-splitPctTotal(r)},...(g.splitPlan||[]).map((x:any)=>({line:lineById.get(x.lineId),pct:Number(x.pct||0)}))].flatMap(x=>x.line?[{floor:floorKeyName(x.line),line:x.line.id,machines:machineNeed(r)*x.pct/100,...spanOn(r,x.line)}]:[])});return floorLoads(jobs,from,to)},[planned,lineById,lineByCode,wStart,windowDays]);
 const floorUsedOnDate=(f:string,dt:Date)=>capacityIndex.get(`${f}~${dateInput(dt)}`)||0;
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
 // What Approve all and Excel take: the jobs of the floor on the screen.
 const floorRows=useMemo(()=>floor==='ALL'?filteredRows:[...new Set(visibleLines.flatMap(jobsForLine))],[floor,filteredRows,visibleLines,jobsByLine]);
 const floorTabs=useMemo(()=>[...floors.map(f=>{const [fac,,name]=f.split('|');return [f,floorText(fac,name),new Set(lines.filter(l=>floorId(l)===f).flatMap(jobsForLine).filter(isVisible).map(r=>r.styleId)).size]}),['ALL','All floors']] as [string,string,number?][],[floors,lines,jobsByLine,wStart,windowDays]);
 // A filter for jobs leaves only the lines that have such a job in these days.
 const jobFilter=buyer!=='ALL'||risk!=='ALL'||planStatus!=='ALL'||itemCategory!=='ALL'||!!month||!!week||!!mr||!!query.trim();
 // Kept between draws: a new list here would draw the whole board again on every key typed in the job editor.
 const shownLines=useMemo(()=>{const floorOf=(l:any)=>`${masterFactory(l)}|${l.floor.code}`,plannedFloors=new Set(visibleLines.filter(l=>jobsForLine(l).length).map(floorOf));
  // Floors with a plan come first: an empty floor on top would hide the plan below the screen.
  return jobFilter||onlyUsed?visibleLines.filter(l=>jobsForLine(l).some(isVisible)):[...visibleLines.filter(l=>plannedFloors.has(floorOf(l))),...visibleLines.filter(l=>!plannedFloors.has(floorOf(l)))];},[jobFilter,onlyUsed,visibleLines,jobsByLine,wStart,windowDays]);
 function isFirstFloorLine(line:LineMaster,index:number){return index===0||floorKey(shownLines[index-1])!==floorKey(line)}
 function isVisible(r:any){const s=d(r.ganttPlan?.startDate),f=d(r.ganttPlan?.finishDate);if(!s||!f)return false;return f>=wStart&&s<=addDays(wStart,windowDays-1)}
 /** What stands in a bar of this width: 60 days only the job, 30 days also item and quantity, 15 days and less a second row. */
 function label(r:any,width:number):[string,string]{const job=displayJobNo(r.jobNo),buyer=buyerName(r.buyerCode||r.buyer),qty=displayMode==='ACTUAL'?`${n(r.ganttPlan?.actualQty)} of ${n(r.orderQty)}`:`${n(r.orderQty)} pcs`,short=r.shortBalance&&`Short ${n(r.shortBalance.qty||0)}`,item=r.itemGroup||'',more=view==='STYLE'?r.styleNo:view==='ITEM'?r.itemDescription:view==='STATUS'?r.presentStatus:'',cw=room.font*.57;
  if(rich)return[fitText([job,more,buyer,qty,short],width,cw),fitText([item,r.ccd&&`Ship ${fmtDay(r.ccd)}`,view!=='STATUS'&&r.presentStatus],width,(room.font-1)*.55)];
  return[fitText(windowDays<=30?[job,more,item,qty,buyer,short]:[job,more],width,cw),'']}
 function hoursFor(r:any){return Number(r.ganttPlan?.workingHours||8)}
 function workDates(start:Date,count:number,skipSunday:boolean,off:Calendar,hours:number){const out:Date[]=[];let done=0;for(let x=start;done<count-1e-6&&out.length<800;x=addDays(x,1))if(skipSunday?!isOff(dateInput(x),off):!off.has(dateInput(x))){out.push(x);done+=dayPart(dateInput(x),off,hours)}return out}
 // The same calculation as applyGantt on the server, for the numbers while typing. 
 function simulate(r:any,hours:number){const g=r.ganttPlan||{};const shifting=rowIsShifting(r);hours=shifting?16:hours;const smv=Number(g.smv??r.ieBulletin?.smv??0);const manpower=Number(g.manpower??r.ieBulletin?.manpower??0);const efficiency=Number(g.efficiencyPct??r.ieBulletin?.achievableEfficiencyPct??65);const learning=Number(g.learningEfficiencyPct??Math.max(35,efficiency-10));const learningDays=Number(g.learningDays??LEARNING_DAYS);const overtime=shifting?0:Number(g.overtimeHours||0);const totalHours=Math.max(1,hours+overtime);const perHour=Number(g.targetPerHour||0);/* the target in the plan already carries the plan's hours */const off=daysOf(r),had=Math.max(1,Number(g.totalHours||0)||totalHours),base=g.dailyTarget?Number(g.dailyTarget)*totalHours/had:1400*totalHours/8;
  const target=Math.max(1,Math.round(smv>0&&manpower>0?manpower*totalHours*60*(efficiency/100)/smv:perHour>0?perHour*totalHours*(efficiency/100):base));
  const actual=Math.max(0,Number(g.actualQty??0));const remaining=Math.max(0,Number(r.orderQty||0)-actual);const skip=g.skipSunday??true,start=d(g.startDate)||new Date(),now=new Date(),running=actual>0&&daysBetween(start,now)>0,worked=running?Math.max(1,workDays(start,addDays(now,-1),off,totalHours)):0;const days=sewingDays(runningPace({qty:remaining*largestShare(g.splitPlan),fullTarget:target*Number(g.sharePct||100)/100,startPct:learning,fullPct:efficiency,learningDays,changeoverDays:Number(g.changeoverMinutes||0)/Math.max(60,totalHours*60)},worked));
  const dates=workDates(running?now:start,days.length,skip,off,totalHours),perDay=spreadTargets(days,dates.map(x=>dayPart(dateInput(x),off,totalHours))),finish=!remaining&&d(g.finishDate)||dates.at(-1)!;const ccd=d(r.ccd);const buffer=ccd?daysBetween(finish,ccd):null;return{target,days:perDay,dates,finish,buffer,risk:buffer===null?'UNKNOWN':buffer<0?'CRITICAL':buffer<=2?'RISK':'ON_TRACK',smv,manpower,efficiency,learning,totalHours,overtime,actual,remaining,prodDays:days.length}}
 function applyLiveRow(next:any){setSelected(next)}
 function openEditor(saved:any){const row=withLine(rows.find(r=>r.styleId===saved.styleId)||saved),first=row.ganttPlan?.lineCode?{}:{factoryCode:row.ganttPlan?.factoryCode||'NFL',startDate:row.ganttPlan?.startDate||row.sewingStart||dateInput(new Date())};setSelected({...row,ganttPlan:{...(row.ganttPlan||{}),...first,splitPlan:[...(row.ganttPlan?.splitPlan||[])]}});setEditorTab('QUICK');setHistory([])}
 function recalcSelected(patch:any){if(!selected)return;patch={totalHours:selected.ganttPlan?.totalHours||Number(selected.ganttPlan?.workingHours||8)+Number(selected.ganttPlan?.overtimeHours||0),...patch,autoFinish:true};const next={...selected,ganttPlan:{...selected.ganttPlan,...patch}};const h=Number(next.ganttPlan?.workingHours||8);const sim=simulate(next,h);next.ganttPlan={...next.ganttPlan,dailyTarget:sim.target,finishDate:dateInput(sim.finish),bufferDays:sim.buffer,risk:sim.risk,requiredDays:sim.prodDays,remainingQty:sim.remaining,totalHours:sim.totalHours};applyLiveRow(next)}
 function beginPointerDrag(e:any,row:any){if(e.button!==0||row.ganttPlan?.locked)return;const el=e.currentTarget as HTMLElement;dragRef.current={styleId:row.styleId,startX:e.clientX,startY:e.clientY,el,moving:false};suppressClickRef.current=false;el.setPointerCapture?.(e.pointerId);e.preventDefault()}
 function movePointerDrag(e:any){const s=dragRef.current;if(!s)return;const dx=e.clientX-s.startX,dy=e.clientY-s.startY;if(!s.moving&&Math.abs(dx)+Math.abs(dy)<5)return;s.moving=true;suppressClickRef.current=true;if(s.ghost){if(!s.ghost.isConnected){document.body.append(s.ghost);setDragId(s.styleId)}s.ghost.style.transform=`translate(${dx}px,${dy}px)`;return}s.el.style.transform=`translate(${dx}px,${dy}px)`;s.el.style.zIndex='35';if(dragId!==s.styleId)setDragId(s.styleId)}
 // A card of the tray moves as a copy: the tray itself scrolls and would cut it off.
 function beginTrayDrag(e:any,row:any){if(e.button!==0)return;const el=e.currentTarget as HTMLElement,box=el.getBoundingClientRect(),ghost=el.cloneNode(true) as HTMLElement;ghost.className='gantt-ghost';Object.assign(ghost.style,{left:`${box.left}px`,top:`${box.top}px`,width:`${box.width}px`});dragRef.current={styleId:row.styleId,ghost,startX:e.clientX,startY:e.clientY,el,moving:false};suppressClickRef.current=false;el.setPointerCapture?.(e.pointerId)}
 function endPointerDrag(e:any){const s=dragRef.current;if(!s)return;dragRef.current=null;setDragId('');s.ghost?.remove();s.el.style.transform='';s.el.style.zIndex='';setTimeout(()=>{suppressClickRef.current=false},0);if(!s.moving||e.type==='pointercancel')return;const row=rows.find(r=>r.styleId===s.styleId);if(!row)return;const hit=document.elementFromPoint(e.clientX,e.clientY) as HTMLElement|null;const lineRow=hit?.closest('[data-line-id]') as HTMLElement|null;const dropped=lines.find(l=>l.id===lineRow?.dataset.lineId);let line=dropped,startDate:Date,finishDate:Date;
  if(s.ghost){const lane=lineRow?.querySelector('.gantt-lane');if(!dropped||!lane)return;startDate=dates[Math.max(0,Math.min(dates.length-1,Math.floor((e.clientX-lane.getBoundingClientRect().left)/DAY_W)))]||wStart;finishDate=simulate({...row,ganttPlan:{...row.ganttPlan,startDate:dateInput(startDate)}},hoursFor(row)).finish}
  else{line=dropped||lines.find(l=>plannedLineMatch(row,l))||lines[0];if(!line)return;const oldStart=d(row.ganttPlan?.startDate)||wStart,oldFinish=d(row.ganttPlan?.finishDate)||oldStart;const hours=totalOf(row);startDate=stepDays(oldStart,Math.round((e.clientX-s.startX)/DAY_W),floorDays(line));finishDate=workDates(startDate,Math.max(1,workDays(oldStart,oldFinish,daysOf(row),hours)),true,floorDays(line),hours).at(-1)!}
  const next={...row,ganttPlan:{...row.ganttPlan,lineDates:undefined,lineId:line!.id,lineCode:displayLineName(line!),factoryCode:masterFactory(line!),floorCode:line!.floor.code,startDate:dateInput(startDate),finishDate:dateInput(finishDate)}};setMoveError('');setPendingMove({row:next,line:line!,startDate:dateInput(startDate),finishDate:dateInput(finishDate),originalPlan:row.ganttPlan})}
 const totalOf=(r:any)=>Number(r.ganttPlan?.totalHours)||Number(r.ganttPlan?.workingHours||8)+Number(r.ganttPlan?.overtimeHours||0);
 /** As many columns further as the bar was moved: days off have no column. */
 function stepDays(from:Date,n:number,off:Calendar){let x=from;for(let k=Math.abs(n);k>0;){x=addDays(x,n<0?-1:1);if(!isOff(dateInput(x),off))k--}return x}
 function workDays(a:Date,b:Date,off:Calendar,hours:number){let k=0;for(let x=a;daysBetween(x,b)>=0;x=addDays(x,1))if(!isOff(dateInput(x),off))k+=dayPart(dateInput(x),off,hours);return Math.floor(k+1e-6)}
 function closeMove(){setMoveError('');setPendingMove(null);setMoveHours(0)}
 // New hours, or a first plan, need new days; a job that only moves keeps its number of days.
 const keepsDays=(m:{row:any;originalPlan:any})=>Boolean(m.originalPlan?.lineCode)&&(!moveHours||moveHours===hoursFor(m.row));
 const moveChange=(m:NonNullable<typeof pendingMove>)=>m.patch?{...m.patch,status:'REVIEWED'}:({lineId:m.line.id,lineCode:displayLineName(m.line),factoryCode:masterFactory(m.line),floorCode:m.line.floor.code,workingHours:moveHours||hoursFor(m.row),startDate:m.startDate,...(keepsDays(m)?{keepWorkingDays:true}:{}),status:'REVIEWED'});
 const savedById=useMemo(()=>new Map(rows.map(r=>[r.styleId,r.styleId===pendingMove?.row.styleId?{...r,ganttPlan:pendingMove!.originalPlan||r.ganttPlan}:r] as const)),[rows,pendingMove]);
 async function confirmMove(onOverlap?:'PUSH'|'ALLOW'){if(!pendingMove)return;setMoveError('');try{await update(pendingMove.row.styleId,{...moveChange(pendingMove),...(onOverlap?{onOverlap}:{})},true);closeMove()}catch(e:any){setMoveError(e.message)}}
 async function jumpToSearch(){const q=query.trim();if(!q)return;try{let hit=planned.find(r=>`${jobSearch(r.jobNo,r.buyerCode||r.buyer)} ${r.styleNo} ${r.itemDescription||''}`.toLowerCase().includes(q.toLowerCase()));if(!hit)hit=await api(`/planning/gantt/find?q=${encodeURIComponent(q)}`);if(hit?.ganttPlan?.startDate){if(hit.ganttPlan.factoryCode)setFactory(hit.ganttPlan.factoryCode);const on=lines.find(l=>plannedLineMatch(withLine(hit),l));setFloor(on?floorId(on):'ALL');setWindowStart(dateInput(addDays(d(hit.ganttPlan.startDate)!, -2)));openEditor(hit)}}catch(e:any){setError(e.message)}}
 function monthJump(v:string){if(v)setWindowStart(`${v}-01`)}
 /** The first day on which the floor of this job runs more machines than it has. */
 function overloaded(r:any){const line=lines.find(l=>plannedLineMatch(r,l)),f=line?floorKeyName(line):'',cap=floorCapacity(f),dt=cap?dates.find(x=>activeOnDate(r,x)&&floorUsedOnDate(f,x)>cap):undefined;return dt&&machineNeed(r)?{day:dt,used:floorUsedOnDate(f,dt),cap}:null}
 // How far the job is, from what the stores and the floor have entered.
 function readiness(r:any){const s=r.ready||{},q=Math.max(1,Number(r.orderQty||0)),pcs=(v:any)=>`${n(v)} of ${n(q)} pcs`;const checks:{name:string;ok:boolean;detail:string}[]=[
  {name:'Fabric',ok:Number(s.fabricPct||0)>=97,detail:s.fabricPct==null?'No data':`${s.fabricPct}% received`},
  {name:'Trims',ok:!!s.trims?.items&&s.trims.inHouse>=s.trims.items,detail:s.trims?.items?`${s.trims.inHouse} of ${s.trims.items} items`:'No data'},
  {name:'Cutting',ok:Number(s.cut||0)>=q*.8,detail:pcs(s.cut)},
  ...(s.print!=null?[{name:'Printing',ok:Number(s.print)>=q*.7,detail:`${pcs(s.print)} back`}]:[]),...(s.emb!=null?[{name:'Embroidery',ok:Number(s.emb)>=q*.7,detail:`${pcs(s.emb)} back`}]:[]),
  {name:'IE bulletin',ok:Boolean(r.ieBulletin?.smv||r.ganttPlan?.smv),detail:r.ieBulletin?.smv?`SMV ${r.ieBulletin.smv}`:'Pending'}];
  const passed=checks.filter(x=>x.ok).length;return{pct:Math.round(passed/checks.length*100),checks,missing:checks.filter(x=>!x.ok).map(x=>x.name)}}
 function bottlenecks(r:any){const rr=readiness(r);const out=[...rr.missing.map(x=>`${x} not ready`)];if(machineNeed(r)<=0)out.push('Machine need missing');if(!(r.ganttPlan?.smv||r.ieBulletin?.smv))out.push('SMV pending');if(overloaded(r))out.push('Floor machine overload');if(r.ganttPlan?.risk==='CRITICAL')out.push('CCD / ex-factory miss risk');return out}
 function baselineStyle(r:any){const s=d(r.ganttPlan?.baselineStartDate),f=d(r.ganttPlan?.baselineFinishDate);if(!s||!f)return null;if(f<wStart||daysBetween(wStart,s)>=windowDays)return null;const a=columns.at(absDay(s)),b=columns.at(absDay(f)+1);return{left:`${a*DAY_W}px`,width:`${Math.max(DAY_W,(b-a)*DAY_W)}px`}}
 function addSplit(){if(!selected||!splitLineId)return;const line=lines.find(l=>l.id===splitLineId);if(!line)return;const current=Array.isArray(selected.ganttPlan?.splitPlan)?selected.ganttPlan.splitPlan:[];const alloc={lineId:line.id,lineCode:displayLineName(line),factoryCode:masterFactory(line),floorCode:line.floor.code,pct:Math.max(1,Math.min(99,splitPct)),qty:Math.round(Number(selected.orderQty||0)*Math.max(1,Math.min(99,splitPct))/100)};applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,splitPlan:[...current.filter((x:any)=>x.lineId!==line.id),alloc]}})}
 async function undoSelected(){if(!selected)return;setBusy(true);try{const restored=await api(`/planning/gantt/styles/${selected.styleId}/undo`,{method:'POST'});setMsg('Last change taken back.');setRows(prev=>prev.map(r=>r.styleId===selected.styleId?{...r,ganttPlan:restored}:r));setSelected({...selected,ganttPlan:restored})}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function saveSelectedReview(){
  if(!selected)return;
  if(!selected.ganttPlan?.lineId){setError('Choose the line');return}
  const learningDays=selected.ganttPlan?.learningDays;
  await update(selected.styleId,{lineId:selected.ganttPlan.lineId,lineCode:selected.ganttPlan.lineCode,factoryCode:selected.ganttPlan.factoryCode,floorCode:selected.ganttPlan.floorCode,workingHours:selectedIsShifting?16:Number(selected.ganttPlan.workingHours||8),overtimeHours:selectedIsShifting?0:Number(selected.ganttPlan.overtimeHours||0),smv:Number(selected.ganttPlan?.smv??selected.ieBulletin?.smv??0)||undefined,manpower:Number(selected.ganttPlan?.manpower??selected.ieBulletin?.manpower??0)||undefined,efficiencyPct:Number(selected.ganttPlan?.efficiencyPct??selected.ieBulletin?.achievableEfficiencyPct??65),learningEfficiencyPct:Number(selected.ganttPlan?.learningEfficiencyPct??Math.max(35,Number(selected.ganttPlan?.efficiencyPct||65)-10)),machineQty:machineNeed(selected),changeoverMinutes:Number(selected.ganttPlan?.changeoverMinutes||0),preStartDate:dateInput(selected.ganttPlan?.preStartDate)||undefined,startDate:dateInput(selected.ganttPlan.startDate),finishDate:selected.ganttPlan.autoFinish?undefined:dateInput(selected.ganttPlan.finishDate)||undefined,learningDays:learningDays===undefined?undefined:Number(learningDays),delayReason:selected.ganttPlan.delayReason||'',skipSunday:selected.ganttPlan?.skipSunday??true,locked:Boolean(selected.ganttPlan?.locked),shiftProfile:selectedIsShifting?'A+B':(selected.ganttPlan?.shiftProfile||'GENERAL'),planningStatus:selected.ganttPlan?.planningStatus||'PLANNED',splitPlanJson:JSON.stringify(selected.ganttPlan?.splitPlan||[]),remark:selected.ganttPlan?.remark||'',status:'REVIEWED'});
 }
 function exportCsv(){const cols=['Buyer','Job','Style','Line','Start','Finish','Qty','Actual','SMV','Manpower','Efficiency','Hours','Machine','Risk','Status','Reason for delay'];const data=floorRows.map(r=>[buyerName(r.buyerCode||r.buyer),displayJobNo(r.jobNo),r.styleNo,r.ganttPlan?.lineCode,dateInput(r.ganttPlan?.startDate),dateInput(r.ganttPlan?.finishDate),r.orderQty,r.ganttPlan?.actualQty??0,r.ganttPlan?.smv??r.ieBulletin?.smv??'',r.ganttPlan?.manpower??'',r.ganttPlan?.efficiencyPct??'',r.ganttPlan?.workingHours??8,machineNeed(r),r.ganttPlan?.risk,r.ganttPlan?.status,delayName(r.ganttPlan?.delayReason)]);const csv=[cols,...data].map(row=>row.map((v:any)=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n');const blob=new Blob([csv],{type:'text/csv'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`gantt-${windowStart}-${windowDays}d.csv`;a.click();URL.revokeObjectURL(a.href)}
 const [sure,setSure]=useState(false);
 const reviewed=useMemo(()=>floorRows.filter(r=>['DRAFT','REVIEWED'].includes(r.ganttPlan?.status)),[floorRows]);
 useEffect(()=>{setSure(false)},[reviewed]);
 const unplanned=useMemo(()=>rows.filter(r=>!r.ganttPlan?.lineCode||!r.ganttPlan?.startDate),[rows]);
 const toLoad=unplanned.filter(r=>r.taApproved!==false&&!r.ganttPlan?.fromLinePlan).length;
 const tray=useMemo(()=>unplanned.filter(r=>(factory==='ALL'||(r.ganttPlan?.factoryCode||'NFL')===factory)&&(buyer==='ALL'||buyerName(r.buyerCode||r.buyer)===buyer)&&(!month||monthOf(r.ccd)===month)&&(!week||weekOf(r.ccd)===week)&&(!mr||r.merchandiser===mr)&&(!query.trim()||`${jobSearch(r.jobNo,r.buyerCode||r.buyer)} ${r.styleNo} ${r.itemDescription}`.toLowerCase().includes(query.trim().toLowerCase()))).sort((a,b)=>String(a.ganttPlan?.startDate||a.sewingStart||'9').localeCompare(String(b.ganttPlan?.startDate||b.sewingStart||'9'))),[unplanned,factory,buyer,week,mr,query]);
 const selectedLine=selected?lines.find(l=>l.id===selected.ganttPlan?.lineId):null;
 const selectedIsShifting=!selected?.ganttPlan?.fromLinePlan&&(lineIsShifting(selectedLine)||(selected?rowIsShifting(selected):false));
 const selectedSimulation=useMemo(()=>selected?simulate(selected,Number(selected.ganttPlan?.workingHours||8)):null,[selected]);
 const selectedProgress=selected&&selectedSimulation?Math.min(100,selectedSimulation.actual/Math.max(1,Number(selected.orderQty||0))*100):0;
 const selectedReadiness=useMemo(()=>selected?readiness(selected):{pct:0,checks:[],missing:[]},[selected]);
 const selectedBottlenecks=useMemo(()=>editorTab==='ADVANCED'&&selected?bottlenecks(selected):[],[editorTab,selected,capacityIndex,floorCapacityIndex,dates]);
 const selectedChangeover=useMemo(()=>selected?changeoverDelta(selected):{old:null,rows:[]},[selected,planned]);

 // On paper all days shown have to fit across one A4 landscape page.
 // The panel takes the keyboard when it opens; Esc closes it and goes back to the bar.
 const editor=useRef<HTMLDivElement>(null),openId=selected?.styleId;
 useEffect(()=>{if(!openId)return;const back=document.activeElement as HTMLElement|null;editor.current?.focus({preventScroll:true});const out=(e:KeyboardEvent)=>{if(e.key!=='Escape'||e.defaultPrevented||(e.target as Element).closest?.('[aria-expanded=true]'))return;e.preventDefault();setSelected(null);back?.isConnected&&back.focus({preventScroll:true})};window.addEventListener('keydown',out);return()=>window.removeEventListener('keydown',out)},[openId]);
 useEffect(()=>{const fit=()=>{const el=shell.current;if(el)el.style.setProperty('--print-zoom',String(Math.min(1,1040/el.scrollWidth)))};window.addEventListener('beforeprint',fit);return()=>window.removeEventListener('beforeprint',fit)},[]);
 // The day on top belongs to the floor on the screen. A Sunday, a holiday or an opened day that is still to come is opened or closed by a click.
 const dayEntry=(day:string)=>(revs?.holidays||[]).filter(h=>String(h.date).slice(0,10)===day&&Number(h.factor||0)>0&&(!h.floor||h.floor===shownFloor)).at(-1),workOf=(day:string)=>{const on=dayEntry(day);return on?.work||(on?'GENERAL':undefined)};
 // Days off still to come in the days of the chart, and the ones that were opened.
 const comingOff=()=>{const off=calendar(shownFloor),today=dateInput(new Date());return Array.from({length:windowDays},(_,i)=>dateInput(addDays(wStart,i))).filter(x=>x>today&&(isOff(x,off)||off.has(`+${x}`))).map(day=>({day,name:holidayName.get(day),open:off.has(`+${day}`),hours:off.hours?.get(day)}))};
 const dayHead=(dt:Date)=>{const day=dateInput(dt),off=calendar(shownFloor),shut=isOff(day,off),open=off.has(`+${day}`),cls=`gantt-day${shut?' sunday':''}${off.has(day)?' is-closed':''}${open?' is-open':''}`,text=<><strong>{fmtDay(dt)}</strong><small>{open&&off.hours?.get(day)?`${off.hours.get(day)} h`:dt.toLocaleDateString('en-GB',{weekday:'short'})}</small></>;
  return (shut||open)&&revs?.can&&!trial&&day>dateInput(new Date())?<button key={day} type="button" className={cls} title={holidayName.get(day)||(open?'Working day':'Off day')} onClick={e=>{e.stopPropagation();setDayOpen({dates:[day],floor:shownFloor||undefined,work:workOf(day),hours:off.hours?.get(day)})}}>{text}</button>:<div key={day} className={cls} title={holidayName.get(day)}>{text}</div>};
 const ganttGrid=useMemo(()=>(
<section ref={shell} className={`gantt-shell gantt-daily-grid is-sewing${rich?' is-rich':''}`} onClick={()=>setSelected(null)}>
   <div className="gantt-axis daily" style={{gridTemplateColumns:`var(--gantt-label) ${timelineWidth}px`}}><div className="gantt-line-label">Line{revs?.can&&!trial&&<button type="button" className="gantt-off-btn" onClick={e=>{e.stopPropagation();setOffOpen(true)}}>Off days</button>}</div><div className="gantt-date-axis daily" style={{gridTemplateColumns:`repeat(${dates.length},${DAY_W}px)`}}>{zoom==='DAY'?dates.map(dt=>dayHead(dt)):weeks.map(w=><div key={w.key} className="gantt-day" style={{gridColumn:`span ${w.days}`}}>{w.days*DAY_W>=40&&<><strong>{fmtDay(w.first)}</strong></>}</div>)}</div></div>
   {shownLines.map((line,lineIndex)=>{const fk=floorKeyName(line),cap=floorCapacity(fk);return <Fragment key={line.id}>
    {isFirstFloorLine(line,lineIndex)&&<div className="gantt-floor-load-row daily" style={{gridTemplateColumns:`var(--gantt-label) ${timelineWidth}px`}}><div className="gantt-floor-label"><button type="button" className="gantt-line-btn" title="Highest machines of the floor in one day" onClick={e=>{e.stopPropagation();setFloorOpen(fk)}}><strong>{floorText(masterFactory(line),line.floor.name)}</strong><span className={floorLimit(fk)?'is-set':''}>{floorLimit(fk)?`Max ${n(floorLimit(fk))}`:'Set max'}</span></button></div><div className="gantt-floor-load-cells" style={{gridTemplateColumns:`repeat(${dates.length},${DAY_W}px)`}}>{dates.map(dt=>{if(isOff(dateInput(dt),floorDays(line)))return <div key={`${floorKey(line)}-${dateInput(dt)}`} className="floor-machine-cell"/>;const used=floorUsedOnDate(fk,dt);const pct=cap?used/cap*100:0;const cls=!cap?'unknown':pct>100?'over':pct>=90?'near':'ok';return <div key={`${floorKey(line)}-${dateInput(dt)}`} className={`floor-machine-cell ${cls} heatmap-on`} title={`${line.floor.name} · ${fmtFull(dt)} · ${Math.round(used)}${cap?` / ${cap}`:''} machines`}>{zoom==='DAY'&&<strong>{Math.round(used)}</strong>}</div>})}</div></div>}
    {(()=>{const all=jobsForLine(line),off=floorDays(line),{bars,clashes,lanes}=lineBars(all,(r:any)=>({...spanOn(r,line),shared:Number(r.ganttPlan.sharePct||100)<100})),first=absDay(wStart),col=columns.at,todayAt=dateInput(new Date()),open=clashes.filter(([a,b])=>spanOn(a,line).finish>=todayAt&&spanOn(b,line).finish>=todayAt),shownBars=bars.filter(b=>b.to>first&&b.from<first+windowDays),mix=itemMix(shownBars.map(b=>b.row)),fit=suit?.by.get(line.id);
    return <div className="gantt-line-row daily" data-line-id={line.id} data-suit={fit?.tone} style={{gridTemplateColumns:`var(--gantt-label) ${timelineWidth}px`,'--lanes':lanes} as React.CSSProperties}><div className="gantt-line-label daily-label"><button type="button" className="gantt-line-btn" onClick={e=>{e.stopPropagation();setLineOpen(line.id)}}><strong>{displayLineName(line)}</strong>{open.length>0&&<i role="img" aria-label="2 jobs on the same dates" title="2 jobs on the same dates"/>}{!!lineMachineCount(line)&&<span className="gantt-mc" title="Machines of the line">M/C {lineMachineCount(line)}</span>}{fit?<span className="gantt-mix is-free">{fit.tone==='x'?'Late':'Free'} {fmtDay(fit.start)}</span>:<span className="gantt-mix" title={mix}>{mix}</span>}</button></div><div className="gantt-lane daily-lane" style={{width:timelineWidth,backgroundSize:`${DAY_W}px 100%`,...(zoom==='MONTH'?{backgroundImage:'none'}:{})}}>
     {zoom==='MONTH'&&weeks.map((w,i)=>i>0&&<i key={w.key} className="gantt-weekline" style={{left:weeks.slice(0,i).reduce((a,x)=>a+x.days,0)*DAY_W}}/>)}
     {dates.map((dt,i)=>isOff(dateInput(dt),off)?<i key={i} className={off.has(dateInput(dt))?'gantt-off is-closed':'gantt-off'} style={{left:i*DAY_W,width:DAY_W}}/>:null)}
     {!jobFilter&&lineGaps(bars,todayAt>dateInput(wStart)?todayAt:dateInput(wStart),off).filter(g=>daysBetween(wStart,d(g.start)!)<windowDays).map(g=>{const prev=[...bars].reverse().find(b=>b.finish<g.start)||bars[0],target=Number(prev?.row.ganttPlan?.dailyTarget||0),x=col(absDay(d(g.start)!))*DAY_W,w=col(absDay(d(g.finish)!)+1)*DAY_W-x;return w<34?null:<span key={g.start} className="gantt-gap" style={{left:x,width:w}} title={`Free ${g.days} ${g.days===1?'day':'days'}, about ${n(Math.round(g.days*target/100)*100)} pcs`}>{w>=120&&target?`${g.days} ${g.days===1?'day':'days'} · ${n(Math.round(g.days*target/100)*100)} pcs`:`${g.days} d`}</span>})}
     {fit&&fit.tone!=='x'&&col(absDay(d(fit.finish)!)+1)>col(absDay(d(fit.start)!))&&<span className="gantt-spot" style={{left:col(absDay(d(fit.start)!))*DAY_W,width:(col(absDay(d(fit.finish)!)+1)-col(absDay(d(fit.start)!)))*DAY_W}}/>}
     {shownBars.map(({row:r,from,to,lane})=>{const own=plannedLineMatch(r,line),share=Number(r.ganttPlan.sharePct||0),split=own?share<100?share:0:allocationPctForLine(r,line),x0=col(from),x1=col(to),wide=(x1-x0)*DAY_W,badge=split>0&&wide>=60&&(!rich||wide>=110),pic=windowDays>30?0:rich?(wide>=110?30:wide>=62?18:0):wide>=150?18:0,text=label(r,wide-16-(badge?36:0)-(pic&&(r.itemImageUrl||(r.itemGroup&&r.itemGroup!=='Other'))?pic+(wide<110?0:6):0)),progress=Math.max(0,Math.min(100,Number(r.ganttPlan?.actualQty??0)/Math.max(1,Number(r.orderQty||0))*100)),base=showBaseline&&baselineStyle(r);return <Fragment key={r.styleId}>{base&&<div className="gantt-baseline-bar" style={{...base,'--lane':lane} as React.CSSProperties} title={`First plan ${fmtFull(r.ganttPlan?.baselineStartDate)} to ${fmtFull(r.ganttPlan?.baselineFinishDate)}`}/>}<button type="button" aria-label={`${jobWithBuyer(r.jobNo,r.buyerCode||r.buyer)}, ${fmtFull(r.ganttPlan.startDate)} to ${fmtFull(r.ganttPlan.finishDate)}`} onKeyDown={card.onKeyDown} onPointerDown={e=>{if(own)beginPointerDrag(e,r)}} onPointerMove={e=>own&&movePointerDrag(e)} onPointerUp={e=>own&&endPointerDrag(e)} onPointerCancel={e=>own&&endPointerDrag(e)} onClick={e=>{e.stopPropagation();if(suppressClickRef.current){card.close();return}setSelected(null);card.click(e,r.styleId,r)}} style={{left:x0*DAY_W,width:Math.max(6,wide-1),'--lane':lane} as React.CSSProperties} className={`gantt-bar ${found===r.styleId?'is-found ':''}${r.trial?'is-trial ':''}${split?'gantt-split-bar ':''}${weekOn&&weekOf(r.ccd)!==weekOn?'is-dim ':''}${riskClass(r.ganttPlan.risk)}`}>{dates.slice(Math.floor(x0),Math.ceil(x1)).map((dt,i)=>{const at=Math.floor(x0)+i;return isOff(dateInput(dt),off)?<i key={at} className="bar-off" style={{left:Math.max(0,at-x0)*DAY_W-1,width:(Math.min(x1,at+1)-Math.max(x0,at))*DAY_W}}/>:null})}{displayMode!=='PLAN'&&<div className="actual-overlay" style={{width:`${progress}%`}}/>}{pic>0&&<BarPic row={r} size={pic}/>}{badge&&<span className="split-badge">{split}%</span>}<span className="gantt-bar-copy">{text[0]}{text[1]&&<small>{text[1]}</small>}</span></button></Fragment>})}
    </div></div>})()}
   </Fragment>})}
  </section>
 ),[shownLines,dates,timelineWidth,showBaseline,displayMode,jobsByLine,capacityIndex,floorCapacityIndex,wStart,windowDays,view,lines,rows,itemCategory,zoom,weeks,trial,calendar,columns,revs,floor,jobFilter,room,suit,found,weekOn]);

 const setOf=(value:string,set:(v:string)=>void,label:string,any:string,options:(string|[string,string])[],none='ALL')=><FilterSelect aria-label={label} value={value} onChange={e=>set(e.target.value)}><option value={none}>{any}</option>{options.map(o=>{const [v,l]=Array.isArray(o)?o:[o,o];return <option key={v} value={v}>{l}</option>})}</FilterSelect>;
 const filtered=jobFilter||factory!=='ALL';
 const clashesOf=(l:LineMaster)=>lineBars(jobsForLine(l),(r:any)=>({...spanOn(r,l),shared:Number(r.ganttPlan.sharePct||100)<100})).clashes.filter(p=>p.every(r=>spanOn(r,l).finish>=dateInput(new Date())));
 const clashAt=lines.find(l=>l.id===clashLine),clashPairs=clashAt?clashesOf(clashAt):[];
 // The same day rate of a floor as on Pending Approval and the Dashboard.
 const [rates,setRates]=useState<{floor:string;perDay:number}[]>([]);useEffect(()=>{api('/planning/floor-rates').then(d=>Array.isArray(d)&&setRates(d)).catch(()=>{})},[]);
 const perDay=useMemo(()=>{const [f,,name]=floor.split('|');return rates.filter(r=>floor==='ALL'||r.floor===`${f}|${name}`).reduce((a,r)=>a+r.perDay,0)},[rates,floor]);
 const revision=revs?.floors.find(r=>{const [f,,name]=floor.split('|');return r.floor===`${f}|${name}`});
 const lineOf=(l:RatedLine)=>lines.find(x=>x.id===l.lineId)||lines.find(x=>masterFactory(x)===l.factory&&displayLineName(x)===l.line);
 const pickLine=(row:any,l:RatedLine)=>{const line=lineOf(l);if(!line)return;setMoveError('');setFloor(floorId(line));setPendingMove({row:{...row,ganttPlan:{...row.ganttPlan,lineDates:undefined,lineId:line.id,lineCode:displayLineName(line),factoryCode:masterFactory(line),floorCode:line.floor.code,startDate:l.start,finishDate:l.finish}},line,startDate:l.start,finishDate:l.finish,originalPlan:null})};
 // A way out for a late job: a place on a line goes through the same check as a drop; a Sunday opens the day.
 const takeFix=(row:any,f:Fix)=>{card.close();setMoveError('');const g=row.ganttPlan;
  if(f.kind==='SUNDAY'){setDayOpen({dates:f.sundays!,floor:f.floor,work:'OT',hours:totalOf(row)});return}
  const line=lines.find(x=>x.id===f.lineId)||lines.find(l=>f.kind==='OTHER'?`${masterFactory(l)}|${l.floor.name}`===f.floor&&displayLineName(l)===f.line:plannedLineMatch(row,l));if(!line)return;
  if(f.kind==='OTHER')setFloor(floorId(line));
  const own=f.kind!=='OTHER',place=own?{lineId:g.lineId,lineCode:g.lineCode,factoryCode:g.factoryCode,floorCode:g.floorCode}:{lineId:line.id,lineCode:displayLineName(line),factoryCode:masterFactory(line),floorCode:line.floor.code};
  setFound('');showDate(f.start);setPendingMove({row:{...row,ganttPlan:{...g,lineDates:undefined,...place,startDate:f.start,finishDate:f.finish}},line,startDate:f.start,finishDate:f.finish,originalPlan:g,patch:f.kind==='OT'?{overtimeHours:f.overtime,startDate:f.start,finishDate:f.finish}:{...(own?{}:place),startDate:f.start,keepWorkingDays:true}})};
 // With a figure for the floor the server refuses the move; without one the machines of the lines give a warning.
 const moveOver=(m:NonNullable<typeof pendingMove>)=>{const x=floorLimit(floorKeyName(m.line))?null:overloaded(m.row);return x?`${x.used} machines on ${fmtFull(x.day)}, the lines of the floor have ${x.cap}`:''};
 const openLine=lines.find(l=>l.id===lineOpen);
 // While a job is held, its card is open or its move is being decided, every line shows how it suits.
 const heldId=dragId||pendingMove?.row.styleId||card.card?.id||'';
 useEffect(()=>{if(!heldId){setSuit(null);return}let live=true;const row=savedRows.find(r=>r.styleId===heldId),start=dateInput(row?.ganttPlan?.startDate||row?.sewingStart);
  api(`/planning/lines/rate?styleId=${encodeURIComponent(heldId)}${start?`&start=${start}`:''}`).then(x=>{if(live&&Array.isArray(x?.lines))setSuit({by:new Map(x.lines.flatMap((l:RatedLine)=>{const line=lineOf(l);return line?[[line.id,{tone:suitOf(l),start:l.start,finish:l.finish}]]:[]}))})}).catch(()=>undefined);return()=>{live=false}},[heldId]);
 const onFloor=(f?:string)=>{const [fac,,name]=floor.split('|');return floor==='ALL'?factory==='ALL'||!!f?.startsWith(`${factory}|`):f===`${fac}|${name}`};
 const replan=useMemo(()=>watch.replan.filter(x=>onFloor(x.floor)),[watch,floor,factory]),better=useMemo(()=>watch.better.filter(x=>{const l=lines.find(l=>plannedLineMatch(withLine(x.row),l));return onFloor(l&&floorKeyName(l))||onFloor(x.floor)}),[watch,floor,factory,lines]),fresh=better.filter(b=>!seen.has(betterKey(b))).length;
 useEffect(()=>{setSeen(new Set(readStore(SEEN_KEY,'').split('\n').filter(Boolean)))},[]);
 function closeBetter(){const all=new Set(watch.better.map(betterKey)),next=[...seen].filter(k=>all.has(k)).concat(better.map(betterKey));setSeen(new Set(next));writeStore(SEEN_KEY,[...new Set(next)].join('\n'));setWatchOpen('')}
 /** Moves the chart only when the day is not in it. */
 function showDate(day:string){const x=d(day);if(x&&(x<wStart||x>addDays(wStart,windowDays-2)))setWindowStart(dateInput(addDays(x,-2)))}
 /** The jobs of a shipment week stand out on the plan. When none of them is in the days shown, the plan goes to the first one. */
 function pickWeek(w:string){setWeekOn(w===weekOn?'':w);if(w===weekOn)return;const plans=floorRows.filter((r:any)=>weekOf(r.ccd)===w&&r.ganttPlan?.startDate).map((r:any)=>[dateInput(r.ganttPlan.startDate),dateInput(r.ganttPlan.finishDate)]).sort();
  if(plans.length&&!plans.some(([a,b])=>b>=windowStart&&a<dateInput(addDays(wStart,windowDays))))showDate((plans.find(([,b])=>b>=dateInput(new Date()))||plans[0])[0])}
 function showJob(row:any){const line=lines.find(l=>plannedLineMatch(withLine(row),l));setWatchOpen('');if(line)setFloor(floorId(line));showDate(dateInput(row.ganttPlan.startDate));setFound(row.styleId)}
 // Material is late: the next job goes into its place, or, when its first day is over, it goes behind that job.
 function nextFirst(x:Replan){const a=withLine(x.row),b=withLine(x.next),today=dateInput(new Date()),sa=dateInput(a.ganttPlan.startDate),swap=sa>today,row=swap?b:a,start=swap?sa:dateInput(addDays(d(b.ganttPlan.finishDate)!,1)),off=daysOf(row),h=totalOf(row);setWatchOpen('');
  const finish=dateInput(workDates(d(start)!,Math.max(1,workDays(d(row.ganttPlan.startDate)!,d(row.ganttPlan.finishDate)!,off,h)),true,off,h).at(-1));takeFix(row,{kind:'BEFORE',line:row.ganttPlan.lineCode,lineId:row.ganttPlan.lineId,start,finish,late:0})}
 /** The jobs before and after the new place, with their items. */
 const besideOf=(m:NonNullable<typeof pendingMove>)=>{const own=jobsForLine(m.line).filter(r=>r.styleId!==m.row.styleId).map(r=>({r,at:spanOn(r,m.line).start})).sort((a,b)=>a.at.localeCompare(b.at)),name=(x?:{r:any})=>x&&`${displayJobNo(x.r.jobNo)}, ${x.r.itemGroup||'Other'}`,a=name(own.filter(x=>x.at<m.startDate).at(-1)),b=name(own.find(x=>x.at>=m.startDate));return[a&&`After ${a}`,b&&`before ${b}`].filter(Boolean).join(' · ')};
 return <>
  <div className="gantt-control-panel" style={{marginTop:0}}>
  <Tools>{top}
   <span className="spacer"/>
   <Button disabled={busy||!!trial} onClick={generate}>Load approved T&amp;A{toLoad?` (${toLoad})`:''}</Button>
   <Button variant="primary" disabled={busy||!!trial||!reviewed.length} onClick={()=>sure?approve(reviewed.map(r=>r.styleId)):setSure(true)}>{sure?`Yes, approve ${reviewed.length}`:`Approve all (${reviewed.length})`}</Button>{sure&&<Button onClick={()=>setSure(false)}>No</Button>}
  </Tools>
  <div className="qc-filter">
   <Text aria-label="Search job, style or item" placeholder="Job, style or item" className={query?'is-on':''} value={query} onText={setQuery} onKeyDown={e=>{if(e.key==='Enter')jumpToSearch()}}/>
   {setOf(month,setMonth,'Shipment month','All shipment months',monthOptions.map(m=>[m,monthText(m)]),'')}{setOf(week,setWeek,'Shipment week','All shipment weeks',weekOptions.map(w=>[w,weekText(w)]),'')}{setOf(mr,setMr,'Merchandiser','All merchandisers',mrOptions as string[],'')}{setOf(buyer,setBuyer,'Buyer','All buyers',buyerOptions)}
   {tools&&<><FactorySelect keep={false} value={factory} none="ALL" onPick={setFactory}/>{setOf(planStatus,setPlanStatus,'Plan status','Any plan status',[['DRAFT','Draft'],['REVIEWED','Reviewed'],['APPROVED','Approved']])}
   {setOf(risk,setRisk,'Risk','Any risk',[['ON_TRACK','On time'],['RISK','Risk'],['CRITICAL','Late for shipment'],['UNKNOWN','No ship date']])}{setOf(itemCategory,setItemCategory,'Item','All items',itemOptions)}</>}
   {filtered&&<Button size="sm" variant="quiet" onClick={()=>{setFactory('ALL');setBuyer('ALL');setRisk('ALL');setPlanStatus('ALL');setItemCategory('ALL');setMonth('');setWeek('');setMr('');setQuery('')}}>Clear</Button>}
  </div>
  </div>
  <div className={`gantt-work${full?' is-full':''}`}>
  <Tools>
   <Tabs value={floor} onChange={setFloor} items={floorTabs}/><Tabs value={String(windowDays)} onChange={v=>showDays(Number(v))} items={DAY_RANGES.map(x=>[String(x),`${x} days`] as [string,string])}/>
   <span className="gantt-when"><Button aria-label="Earlier" onClick={()=>setWindowStart(dateInput(addDays(wStart,-windowDays)))}><ChevronLeft size={16}/></Button><Text type="month" aria-label="Month" value={windowStart.slice(0,7)} onText={monthJump} /><Button aria-label="Later" onClick={()=>setWindowStart(dateInput(addDays(wStart,windowDays)))}><ChevronRight size={16}/></Button><Button onClick={()=>setWindowStart(dateInput(addDays(new Date(),windowDays<=15?-1:-7)))}>Today</Button></span><span className="spacer"/>
   {!trial&&<><Button onClick={()=>setWatchOpen('REPLAN')}>Replan{replan.length?<em className="gantt-count is-red">{replan.length}</em>:null}</Button><Button onClick={()=>setWatchOpen('BETTER')}>Better line{better.length?<em className={`gantt-count${fresh?' is-new':''}`} title={fresh?`${fresh} new`:undefined}>{better.length}</em>:null}</Button></>}
   {tools&&<><PickList aria-label="Days shown" value={String(windowDays)} onText={v=>showDays(Number(v))} options={[...DAY_RANGES,90,180].map(x=>[String(x),`${x} days`] as [string,string])}/>{!full&&<PickList aria-label="Lines shown" value={onlyUsed?'USED':'ALL'} onText={v=>setOnlyUsed(v==='USED')} options={[['ALL','All lines'],['USED','Lines with a plan']]}/>}<PickList aria-label="Text on the bars" value={view} onText={setView} options={[['JOB','Show job'],['STYLE','Show style'],['ITEM','Show item'],['STATUS','Show status'],['RISK','Risk only']]}/><PickList aria-label="Plan or actual" value={displayMode} onText={v=>setDisplayMode(v as any)} options={[['BOTH','Plan and sewn'],['PLAN','Plan only'],['ACTUAL','Sewn only']]}/>{!trial&&<Button onClick={()=>{setTrial(newTrial());setMsg('')}}>What-if</Button>}<Button aria-pressed={showBaseline} variant={showBaseline?'primary':'secondary'} onClick={()=>setShowBaseline(v=>!v)}>First plan</Button><Button onClick={exportCsv}>Export</Button><Button onClick={()=>window.print()}>Print</Button></>}
   {!!tray.length&&<Button aria-pressed={trayOpen} variant={trayOpen?'primary':'secondary'} onClick={()=>setTrayOpen(v=>!v)}>No line yet ({tray.length})</Button>}<Button aria-expanded={tools} onClick={()=>setTools(v=>!v)}>{tools?'Less':'More'}</Button><Button aria-pressed={full} variant={full?'primary':'secondary'} onClick={()=>setFull(v=>!v)}>Full screen</Button>
  </Tools>
  {error&&<Alert tone="danger">{error}</Alert>}{!error&&msg&&<Alert action={undoId&&!trial?<Button size="sm" disabled={busy} onClick={undoLast}>Undo</Button>:undefined}>{msg}</Alert>}
  <div className="gantt-top"><WeekLoad rows={floorRows} perDay={perDay} closed={calendar(shownFloor)} from={dateInput(new Date())} on={weekOn} onWeek={pickWeek}/><RevisionBar r={revision} can={!!revs?.can&&!trial} busy={busy} onSubmit={()=>revision&&submitPlan(revision.floor)}/></div>

  {trial&&<TrialBar trial={trial} busy={busy} onBack={undoTrial} onKeep={keepTrial} onDrop={dropTrial} onJob={openEditor}/>}
  {trayOpen&&!!tray.length&&<Tray rows={tray} onOpen={r=>{if(!suppressClickRef.current)openEditor(r)}} drag={r=>({onPointerDown:(e:any)=>beginTrayDrag(e,r),onPointerMove:movePointerDrag,onPointerUp:endPointerDrag,onPointerCancel:endPointerDrag})}/>}
  {ganttGrid}
  {card.card&&<BarCard row={card.card.row} box={card.card.box} machine={machineNeed(card.card.row)} manpower={requiredManpower(card.card.row)} target={standardTarget(card.card.row)} hours={hoursFor(card.card.row)} missing={readiness(card.card.row).missing} fixes={revs?.can?<FixList key={card.card.id} styleId={card.card.row.styleId} trial={!!trial} onPick={f=>takeFix(card.card!.row,f)}/>:null} onClose={card.close} onChange={card.open}/>}
  {!shownLines.length&&<div className="gantt-none">No line plan in these days</div>}

  {pendingMove&&<DropPanel key={`${pendingMove.row.styleId}${pendingMove.line.id}${pendingMove.startDate}`} row={pendingMove.row} line={displayLineName(pendingMove.line)} start={pendingMove.startDate} change={moveChange(pendingMove)} before={trial?.changes||[]} rows={savedById} busy={busy} hours={moveHours||hoursFor(pendingMove.row)} onHours={h=>{setMoveHours(h);setPendingMove(p=>p&&{...p,patch:undefined})}} error={moveError} over={moveOver(pendingMove)} beside={besideOf(pendingMove)} onSave={confirmMove} onOther={l=>pickLine({...pendingMove.row,ganttPlan:pendingMove.originalPlan||pendingMove.row.ganttPlan},l)} onClose={closeMove}/>}
  {clashAt&&!!clashPairs.length&&<ClashPanel line={displayLineName(clashAt)} pairs={clashPairs} rows={savedById} busy={busy} onPut={putPlan} onClose={()=>setClashLine('')}/>}
  {openLine&&<LinePanel key={openLine.id} title={`Line ${displayLineName(openLine)}, ${floorText(masterFactory(openLine),openLine.floor.name)}`} lineId={openLine.id} machines={lineMachineCount(openLine)} can={!!revs?.can&&!trial} rows={jobsForLine(openLine).filter(isVisible).map(r=>({...r,ganttPlan:planOn(r.ganttPlan,masterFactory(openLine),displayLineName(openLine))}))} clashes={clashesOf(openLine).length} onClash={()=>{setLineOpen('');setClashLine(openLine.id)}} onJob={r=>{setLineOpen('');openEditor(r)}} onSaved={()=>{setLineOpen('');setMsg(`Line ${displayLineName(openLine)} saved.`);loadLines()}} onClose={()=>setLineOpen('')}/>}
  {dayOpen&&<DayPanel key={dayOpen.dates.join()} dates={dayOpen.dates} name={holidayName.get(dayOpen.dates[0])} floor={dayOpen.floor} work={dayOpen.work} hours={dayOpen.hours} onClose={()=>setDayOpen(null)} onSaved={moved=>{setDayOpen(null);setUndoId('');setMsg(moved?`Saved. ${moved} ${moved===1?'job has':'jobs have'} a new finish date.`:'Saved.');loadRevs();loadRows()}}/>}
  {offOpen&&!dayOpen&&<OffDaysPanel days={comingOff()} floor={shownFloor||undefined} onPick={x=>{setOffOpen(false);setDayOpen({dates:[x.day],floor:shownFloor||undefined,work:x.open?workOf(x.day):undefined,hours:x.hours})}} onClose={()=>setOffOpen(false)}/>}
  {floorOpen&&<FloorPanel key={floorOpen} floor={floorOpen} max={floorLimit(floorOpen)} lines={floorCapacityIndex.get(floorOpen)||0} loads={dates.filter(x=>dateInput(x)>=dateInput(new Date())).map(x=>({day:dateInput(x),used:floorUsedOnDate(floorOpen,x)}))} can={!!revs?.can&&!trial} onSaved={()=>{setFloorOpen('');setMsg('Saved.');loadRevs()}} onClose={()=>setFloorOpen('')}/>}
  {watchOpen==='REPLAN'&&<ReplanPanel list={replan} can={!!revs?.can} fixes={x=><FixList key={x.row.styleId} styleId={x.row.styleId} trial={false} onPick={f=>{setWatchOpen('');takeFix(withLine(x.row),f)}}/>} onNext={nextFirst} onChange={r=>{setWatchOpen('');openEditor(r)}} onShow={x=>showJob(x.row)} onClose={()=>setWatchOpen('')}/>}
  {watchOpen==='BETTER'&&<BetterPanel list={better} seen={seen} can={!!revs?.can} onPick={b=>{closeBetter();takeFix(withLine(b.row),{kind:'OTHER',line:b.line,lineId:b.lineId,floor:b.floor,start:b.start,finish:b.finish,late:0})}} onClose={closeBetter}/>}
  </div>

  {selected&&<div ref={editor} tabIndex={-1} className="gantt-floating-editor" onClick={e=>e.stopPropagation()}>
   <div className="gantt-editor-head"><div style={{display:'flex',alignItems:'center',gap:'12px'}}>{selected.itemImageUrl?<img src={selected.itemImageUrl} alt="Item" className="gantt-pic"/>:<div className="gantt-pic"><ItemIcon item={selected.itemDescription||selected.styleNo} size={28}/></div>}<div><div className="gantt-title">{jobWithBuyer(selected.jobNo,selected.buyerCode||selected.buyer)} · {selected.styleNo}</div><div className="gantt-sub">{selected.itemDescription} · {n(selected.orderQty)} pcs · Readiness {selectedReadiness.pct}% · {selected.ready?.bulletin==='RELEASED'?'IE bulletin released':'SMV not confirmed'}</div></div></div><div className="editor-head-actions"><label className="lock-switch"><input type="checkbox" checked={Boolean(selected.ganttPlan?.locked)} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,locked:e.target.checked}})}/><span>{selected.ganttPlan?.locked?'Locked':'Open'}</span></label><button className="nos-btn nos-btn-secondary" onClick={()=>setSelected(null)}>Close</button></div></div>
   <div className="gantt-editor-tabs"><Tabs value={editorTab} onChange={setEditorTab} items={[['QUICK','Quick edit'],['ADVANCED','Advanced'],['HISTORY','History']]}/></div>

   {editorTab==='QUICK'&&<>
    <div className="planner-popup-section"><h4>Quick planning</h4><div className="gantt-detail-grid">
     <label><span>Factory</span><select disabled={Boolean(selected.ganttPlan?.locked)} value={selected.ganttPlan?.factoryCode||'NFL'} onChange={e=>{const targetFactory=e.target.value;const first=lines.find(l=>masterFactory(l)===targetFactory);applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,factoryCode:targetFactory,lineId:first?.id||'',lineCode:first?displayLineName(first):'',floorCode:first?.floor.code||'',workingHours:lineIsShifting(first)?16:Math.min(13,Math.max(8,Number(selected.ganttPlan?.workingHours||8))),overtimeHours:lineIsShifting(first)?0:Number(selected.ganttPlan?.overtimeHours||0),shiftProfile:lineIsShifting(first)?'A+B':'GENERAL'}})}}>{factories.map(f=><option key={f} value={f}>{f}</option>)}</select></label>
     <label><span>Line</span><select disabled={Boolean(selected.ganttPlan?.locked)} value={selected.ganttPlan?.lineId||''} onChange={e=>{const l=lines.find(x=>x.id===e.target.value);if(l)applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,lineId:l.id,lineCode:displayLineName(l),factoryCode:masterFactory(l),floorCode:l.floor.code,workingHours:selected.ganttPlan?.fromLinePlan?Number(selected.ganttPlan.workingHours||10):lineIsShifting(l)?16:Math.min(13,Math.max(8,Number(selected.ganttPlan?.workingHours||8))),overtimeHours:lineIsShifting(l)?0:Number(selected.ganttPlan?.overtimeHours||0),shiftProfile:lineIsShifting(l)?'A+B':'GENERAL'}})}}>{!selected.ganttPlan?.lineId&&<option value="">Choose…</option>}{lines.filter(l=>masterFactory(l)===(selected.ganttPlan?.factoryCode||'NFL')).map(l=><option key={l.id} value={l.id}>{l.floor.name} · {displayLineName(l)}</option>)}</select></label>
     <label><span>Status</span><select disabled={Boolean(selected.ganttPlan?.locked)} value={selected.ganttPlan?.planningStatus||'PLANNED'} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,planningStatus:e.target.value}})}><option>PLANNED</option><option>CONFIRMED</option><option>HOLD</option><option>COMPLETED</option></select></label>
     <label><span>Sewing Start</span><DateInput disabled={Boolean(selected.ganttPlan?.locked)} value={dateInput(selected.ganttPlan?.startDate)} onChange={e=>recalcSelected({startDate:e.target.value})}/></label>
     <label><span>Auto / End Date</span><DateInput disabled={Boolean(selected.ganttPlan?.locked)} value={dateInput(selected.ganttPlan?.finishDate)} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,finishDate:e.target.value,autoFinish:false}})}/></label>
     <label><span>Working Hours</span><select disabled={Boolean(selected.ganttPlan?.locked)||selectedIsShifting} value={selectedIsShifting?16:Number(selected.ganttPlan?.workingHours||8)} onChange={e=>recalcSelected({workingHours:Number(e.target.value)})}>{(selectedIsShifting?[16]:[...new Set([8,9,10,11,12,13,Number(selected.ganttPlan?.workingHours||8)])]).map(h=><option key={h} value={h}>{h}H</option>)}</select></label>
     <label><span>OT Hours</span><input disabled={Boolean(selected.ganttPlan?.locked)||selectedIsShifting} type="number" min="0" max="8" step="0.5" value={selectedIsShifting?0:Number(selected.ganttPlan?.overtimeHours||0)} onChange={e=>recalcSelected({overtimeHours:Number(e.target.value)})}/></label>
     <label><span>SMV · IE</span><input disabled type="number" value={Number(selected.ieBulletin?.smv??selected.ganttPlan?.smv??0)||''}/></label>
     <label><span>Standard Target · IE</span><input disabled type="number" value={standardTarget(selected)||''}/></label>
     <label><span>Required Manpower · IE</span><input disabled type="number" value={requiredManpower(selected)||''}/></label>
     <label><span>Efficiency % · IE</span><input disabled type="number" value={Number(selected.ieBulletin?.achievableEfficiencyPct??selected.ganttPlan?.efficiencyPct??65)}/></label>
     <label><span>Required Machine · IE</span><input disabled type="number" value={machineNeed(selected)||''}/></label>
     <label><span>Sewn (floor entries)</span><input disabled type="number" value={Number(selected.ganttPlan?.actualQty||0)}/></label>
     <label><span>Reason for delay</span><select disabled={Boolean(selected.ganttPlan?.locked)} value={selected.ganttPlan?.delayReason||''} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,delayReason:e.target.value}})}><option value="">Not late</option>{DELAY_REASONS.map(([k,name])=><option key={k} value={k}>{name}</option>)}</select></label>
     <label className="gantt-remark-field"><span>Planner Remark</span><textarea disabled={Boolean(selected.ganttPlan?.locked)} value={selected.ganttPlan?.remark||''} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,remark:e.target.value}})} placeholder="Planning remark / change reason"/></label>
    </div></div>
    {selectedSimulation&&<div className="planner-popup-section"><h4>Live forecast</h4><div className="planner-metric-grid"><div><span>Daily Target</span><strong>{n(selectedSimulation.target)}</strong><small>pcs/day</small></div><div><span>Remaining</span><strong>{n(selectedSimulation.remaining)}</strong><small>{selectedProgress.toFixed(1)}% complete</small></div><div><span>Required Days</span><strong>{selectedSimulation.prodDays}</strong><small>{selectedSimulation.totalHours} hr/day</small></div><div><span>Forecast Finish</span><strong>{fmtFull(selectedSimulation.finish)}</strong><small>CCD {fmtFull(selected.ccd)}</small></div><div><span>Buffer</span><strong>{selectedSimulation.buffer===null?'—':`${selectedSimulation.buffer} d`}</strong><small>{selectedSimulation.risk}</small></div><div><span>Shift</span><strong>{selectedIsShifting?'A+B · 16H':(selected.ganttPlan?.shiftProfile||'GENERAL')}</strong><small>{selectedIsShifting?'No OT':'General line'}</small></div></div><div className="progress-forecast"><div><span style={{width:`${selectedProgress}%`}}></span></div></div></div>}
    {selectedSimulation&&<div className="planner-popup-section"><h4>Target for each day</h4><DayTargets days={selectedSimulation.days} dates={selectedSimulation.dates}/></div>}
    {!selected.ganttPlan?.locked&&<div className="planner-popup-section"><h4>Best lines</h4><LineRating styleId={selected.styleId} start={dateInput(selected.ganttPlan?.startDate)} disabled={busy} onPick={l=>{const row=selected;setSelected(null);pickLine(row,l)}}/></div>}
    <FollowTable follow={selected.follow}/>
    {selectedChangeover.old&&<div className="planner-popup-section"><h4>Changeover machine requirement</h4><div className="gantt-sub">Previous: {jobWithBuyer(selectedChangeover.old.jobNo,selectedChangeover.old.buyerCode||selectedChangeover.old.buyer)} · New: {jobWithBuyer(selected.jobNo,selected.buyerCode||selected.buyer)}</div><div className="gantt-table"><table><thead><tr><th>Machine</th><th>Old Job</th><th>New Job</th><th>Action</th></tr></thead><tbody>{selectedChangeover.rows.map((x:any)=><tr key={x.machineType}><td>{x.machineType}</td><td>{x.oldQty}</td><td>{x.newQty}</td><td><strong>{x.delta>0?`Add ${x.delta}`:x.delta<0?`Remove ${Math.abs(x.delta)}`:'No change'}</strong></td></tr>)}{!selectedChangeover.rows.length&&<tr><td colSpan={4}>Type-wise machine detail is not available in one of the two IE Bulletins.</td></tr>}</tbody></table></div></div>}
   </>}

   {editorTab==='ADVANCED'&&<>
    <div className="planner-popup-section"><h4>Advanced capacity settings</h4><div className="gantt-detail-grid">
     <label><span>Shift Profile</span><select disabled={Boolean(selected.ganttPlan?.locked)||selectedIsShifting} value={selectedIsShifting?'A+B':(selected.ganttPlan?.shiftProfile||'GENERAL')} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,shiftProfile:e.target.value}})}>{selectedIsShifting?<option value="A+B">A + B Shift · 16H</option>:<><option value="GENERAL">General</option><option value="EXTENDED">Extended</option><option value="RECOVERY">Recovery</option><option value="CUSTOM">Custom</option></>}</select></label>
     <label><span>Pre-Start</span><DateInput disabled={Boolean(selected.ganttPlan?.locked)} value={dateInput(selected.ganttPlan?.preStartDate)} onChange={e=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,preStartDate:e.target.value}})}/></label>
     <label><span>Learning Start Eff. %</span><input disabled={Boolean(selected.ganttPlan?.locked)} type="number" min="1" max="100" step="0.1" value={Number(selected.ganttPlan?.learningEfficiencyPct??Math.max(35,Number(selected.ganttPlan?.efficiencyPct||65)-10))} onChange={e=>recalcSelected({learningEfficiencyPct:Number(e.target.value)})}/></label>
     <label><span>Days to full speed</span><input disabled={Boolean(selected.ganttPlan?.locked)} type="number" min="0" max="60" value={Number(selected.ganttPlan?.learningDays??LEARNING_DAYS)} onChange={e=>recalcSelected({learningDays:Math.min(60,Math.max(0,Math.round(Number(e.target.value))))})}/></label>
     <label><span>Changeover Minutes</span><input disabled={Boolean(selected.ganttPlan?.locked)} type="number" min="0" step="15" value={Number(selected.ganttPlan?.changeoverMinutes||0)} onChange={e=>recalcSelected({changeoverMinutes:Number(e.target.value)})}/></label>
     <label className="checkbox-field"><span>Working Calendar</span><span><input disabled={Boolean(selected.ganttPlan?.locked)} type="checkbox" checked={selected.ganttPlan?.skipSunday??true} onChange={e=>recalcSelected({skipSunday:e.target.checked})}/> Skip Sunday</span></label>
    </div></div>
    <div className="planner-popup-section"><h4>Readiness & bottleneck</h4><div className="readiness-head"><strong>{selectedReadiness.pct}% Ready</strong><span>{selectedBottlenecks.length?`${selectedBottlenecks.length} action(s) required`:'Ready for sewing'}</span></div><div className="readiness-grid">{selectedReadiness.checks.map((x:any)=><div key={x.name} className={x.ok?'ready':'blocked'}><b>{x.ok?'✓':'!'}</b><span>{x.name}</span><small>{x.detail}</small></div>)}</div>{selectedBottlenecks.length>0&&<div className="bottleneck-list">{selectedBottlenecks.map((x,i)=><span key={i}>{x}</span>)}</div>}</div>
    <div className="planner-popup-section"><h4>Split / multi-line planning</h4><div className="split-controls"><select disabled={Boolean(selected.ganttPlan?.locked)} value={splitLineId} onChange={e=>setSplitLineId(e.target.value)}><option value="">Select 2nd line…</option>{lines.filter(l=>l.id!==selected.ganttPlan?.lineId&&masterFactory(l)===(selected.ganttPlan?.factoryCode||'NFL')).map(l=><option key={l.id} value={l.id}>{lineLabel(l)}</option>)}</select><input disabled={Boolean(selected.ganttPlan?.locked)} type="number" min="1" max="99" value={splitPct} onChange={e=>setSplitPct(Number(e.target.value))}/><button type="button" className="nos-btn nos-btn-secondary" disabled={!splitLineId||Boolean(selected.ganttPlan?.locked)} onClick={addSplit}>Add Allocation</button></div><div className="split-list">{(selected.ganttPlan?.splitPlan||[]).length?(selected.ganttPlan.splitPlan||[]).map((x:any)=><span key={x.lineId}><b>{x.lineCode}</b> {x.pct}% · {n(x.qty)} pcs <button type="button" disabled={Boolean(selected.ganttPlan?.locked)} onClick={()=>applyLiveRow({...selected,ganttPlan:{...selected.ganttPlan,splitPlan:selected.ganttPlan.splitPlan.filter((y:any)=>y.lineId!==x.lineId)}})}>×</button></span>):<small>No second line</small>}</div></div>
   </>}

   {editorTab==='HISTORY'&&<div className="planner-popup-section"><h4>Baseline, revision & change history</h4><div className="baseline-compare"><div><span>Original Baseline</span><strong>{fmtFull(selected.ganttPlan?.baselineStartDate)} → {fmtFull(selected.ganttPlan?.baselineFinishDate)}</strong></div><div><span>Current Revised</span><strong>{fmtFull(selected.ganttPlan?.startDate)} → {fmtFull(selected.ganttPlan?.finishDate)}</strong></div><div><span>Variance</span><strong>{selected.ganttPlan?.baselineFinishDate?`${daysBetween(d(selected.ganttPlan.baselineFinishDate)!,d(selected.ganttPlan.finishDate)!)} day(s)`:'Baseline created on first approval'}</strong></div></div><div className="history-list">{history.slice(0,8).map((h:any)=><div key={h.id}><span>{fmtFull(h.createdAt)}</span><strong>{String(h.action||'').replaceAll('_',' ')}</strong></div>)}{!history.length&&<small>Loading or no saved Gantt revisions yet.</small>}</div></div>}

   <div className="gantt-drawer-actions sticky-actions"><button className="nos-btn nos-btn-secondary" disabled={busy||!!trial||!selected.ganttPlan?.status||Boolean(selected.ganttPlan?.locked)} onClick={undoSelected}>Undo Last Saved Change</button><button className="nos-btn nos-btn-primary" disabled={busy} onClick={saveSelectedReview}>{trial?'Try this':'Save Review'}</button>{!trial&&selected.ganttPlan?.status&&selected.ganttPlan.lineCode&&selected.ganttPlan.status!=='APPROVED'&&<button className="nos-btn nos-btn-primary" disabled={busy||Boolean(selected.ganttPlan?.locked)} onClick={()=>approve([selected.styleId])}>Approve Official Plan</button>}</div>
  </div>}
 </>
}
