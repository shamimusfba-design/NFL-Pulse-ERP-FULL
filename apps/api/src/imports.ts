import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from './auth';
import { PrismaService } from './prisma.service';
import * as XLSX from 'xlsx';
import { detectReportType, extractWorkbook, REPORT_TYPE_LABELS, ReportType, sheetEfficiency, text } from './report-profiles';
import { PlanningController } from './planning';
import { largestShare, sewingDays } from './planning.curve';
import { addWorkingDays, firstCcd } from './planning.rules';
import { cleanBuyer } from './master-cleaner';
import { closeIeWork, isReleased } from './ie/bulletin.release';
import { importLibrary, takeBackLibrary } from './ie/library';
import { targetPerHour } from './ie/floor.rules';
import { actorOf, audit } from './merch/merch.common';
import { canAct } from './merch/merch.rules';

/** The import functions take the client or an open transaction. */
type Db = PrismaService | Prisma.TransactionClient;
/** One import: the steps back are collected and written at the end, and a buyer, factory or line is looked up once. */
type Run = { batchId: string; userId: string; steps: { batchId: string; entityType: string; entityId: string; action: string; before: Prisma.InputJsonValue; after: Prisma.InputJsonValue }[]; seen: Map<string, Promise<any>>; machines: Map<string, number> };
const once = <T>(run: Run, key: string, find: () => Promise<T>): Promise<T> => { if (!run.seen.has(key)) run.seen.set(key, find()); return run.seen.get(key)!; };

const json = (v:any) => JSON.parse(JSON.stringify(v ?? {})) as Prisma.InputJsonValue;
const normalizedKey = (v:any) => text(v).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const safeInt = (v:any, fallback=0) => { const n=Number(v); return Number.isFinite(n)?Math.max(0,Math.round(n)):fallback; };

async function ensureReference(prisma:Db,category:string,value:any,batchId?:string){
  const val=text(value); if(!val||val==='0'||val.startsWith('#')) return;
  const normalized=normalizedKey(val); if(!normalized) return;
  await prisma.referenceValue.upsert({where:{category_normalized:{category,normalized}},update:{active:true,value:val},create:{category,value:val,normalized,source:'FACTORY_REPORT_IMPORT',sourceBatchId:batchId}});
}
async function ensureFactory(prisma:Db,code='NFL',name?:string){return prisma.factory.upsert({where:{code},update:{active:true},create:{code,name:name||code,active:true}})}
async function ensureBuyer(prisma:Db,buyerValue:any){
  const cleaned=cleanBuyer(buyerValue);
  if(!cleaned.value){
    return prisma.buyer.upsert({where:{code:'UNMAPPED'},update:{name:'Pending Buyer Review',active:false},create:{code:'UNMAPPED',name:'Pending Buyer Review',active:false}});
  }
  const name=cleaned.value; const code=name.slice(0,80);
  return prisma.buyer.upsert({where:{code},update:{name,active:true},create:{code,name,active:true}});
}
const NFL_FLOOR_BY_LINE:Record<string,string>={
  A1:'Sewing-01',A2:'Sewing-01',B:'Sewing-01',B2:'Sewing-01',C:'Sewing-01',C2:'Sewing-01',D1:'Sewing-01',D2:'Sewing-01',E1:'Sewing-01',E2:'Sewing-01',F:'Sewing-01',G1:'Sewing-01',G2:'Sewing-01',H1:'Sewing-01',H2:'Sewing-01',
  J1:'Sewing-02',J2:'Sewing-02',K1:'Sewing-02',K2:'Sewing-02',L1:'Sewing-02',L2:'Sewing-02',M1:'Sewing-02',M2:'Sewing-02',N1:'Sewing-02',N2:'Sewing-02',O1:'Sewing-02',O2:'Sewing-02',P1:'Sewing-02',P2:'Sewing-02',Q1:'Sewing-02',Q2:'Sewing-02',R1:'Sewing-02',R2:'Sewing-02',R3:'Sewing-02',
  S1:'Sewing-03',S2:'Sewing-03',T1:'Sewing-03',T2:'Sewing-03',U1:'Sewing-03',U2:'Sewing-03',X1:'Sewing-03',Y1:'Sewing-03',Y2:'Sewing-03',Z1:'Sewing-03',Z2:'Sewing-03',U:'Sewing-03',V1:'Sewing-03',V2:'Sewing-03',W1:'Sewing-03',W2:'Sewing-03',ZA1:'Sewing-03',ZA2:'Sewing-03'
};
function nclFloorForLine(line:string){
  if(/^[1-7]$/.test(line))return 'S-01';
  const m=line.match(/^(\d{1,2})[AB]$/); if(!m)return null; const no=Number(m[1]);
  if(no>=8&&no<=15)return 'S-02'; if(no>=16&&no<=23)return 'S-03'; return null;
}
function floorIdentity(n:any){
  const line=text(n.line).toUpperCase(); const rawFloor=text(n.floor||n.sewingFloor); const f=rawFloor.toUpperCase(); const explicit=text(n.factory||n.factoryCode).toUpperCase();
  const factory=(explicit==='NCL'||f==='NCL'||/^S-?0?[123]$/.test(f))?'NCL':'NFL';
  if(factory==='NCL'){
    const aliases:Record<string,string>={'S1':'S-01','S-1':'S-01','S-01':'S-01','S2':'S-02','S-2':'S-02','S-02':'S-02','S3':'S-03','S-3':'S-03','S-03':'S-03'};
    const floorCode=aliases[f]||nclFloorForLine(line)||'S-UNASSIGNED'; return {factory,floorCode,floorName:floorCode};
  }
  const aliases:Record<string,string>={'NFL1':'Sewing-01','SEWING-1':'Sewing-01','SEWING-01':'Sewing-01','NFL2':'Sewing-02','SEWING-2':'Sewing-02','SEWING-02':'Sewing-02','NFL3':'Sewing-03','SEWING-3':'Sewing-03','SEWING-03':'Sewing-03'};
  const floorCode=aliases[f]||NFL_FLOOR_BY_LINE[line]||NFL_FLOOR_BY_LINE[`${line}1`]||'Sewing-Unassigned'; return {factory:'NFL',floorCode,floorName:floorCode};
}
async function ensureLine(prisma:Db,n:any){
  const lineValue=text(n.line); if(!lineValue) return null;
  const fi=floorIdentity(n); const factory=await ensureFactory(prisma,fi.factory,fi.factory==='NCL'?'Northern Clothing Limited':'Northern Fashions Limited');
  let floor=await prisma.floor.findFirst({where:{code:fi.floorCode,section:{factoryId:factory.id}}});
  if(!floor){
    const sectionCode=fi.floorCode.toUpperCase();
    const section=await prisma.section.upsert({where:{factoryId_code:{factoryId:factory.id,code:sectionCode}},update:{active:true},create:{factoryId:factory.id,code:sectionCode,name:fi.floorName,active:true}});
    floor=await prisma.floor.upsert({where:{sectionId_code:{sectionId:section.id,code:fi.floorCode}},update:{active:true},create:{sectionId:section.id,code:fi.floorCode,name:fi.floorName,active:true}});
  }
  return prisma.line.upsert({where:{floorId_code:{floorId:floor.id,code:lineValue}},update:{active:true},create:{floorId:floor.id,code:lineValue,name:lineValue,active:true},include:{floor:{include:{section:{include:{factory:true}}}},machinePools:true}});
}
async function setMachineCount(prisma:Db,line:any,machineQty:any){
  // IE/T&A No of M/C is the JOB requirement, not the physical line capacity.
  // Never inflate a seeded line's machine pool from an imported job. Only create a fallback pool
  // for an otherwise-unconfigured custom line; approved NFL/NCL lines are seeded by master-cleanup.
  const qty=safeInt(machineQty); if(!line||!qty)return;
  const pool=await prisma.machinePool.findFirst({where:{lineId:line.id,active:true}}); if(pool)return;
  await prisma.machinePool.create({data:{lineId:line.id,name:'Fallback Machine Pool',machineCount:Math.max(1,qty),active:true,capability:{source:'IMPORT_FALLBACK_ONLY'}}});
}
function mutation(run:Run,entityType:string,entityId:string,action:string,before:any,after:any){run.steps.push({batchId:run.batchId,entityType,entityId,action,before:json(before),after:json(after)})}

/** The plan of one job from the factory's line plan sheet: their start, machines, SMV and target; the days as their "Require Days" column counts them. */
export function linePlanOf(before:any,n:any,line:any){
  const parts:any[]=(n.lineParts||[]).filter((x:any)=>x.lineId&&x.lineId!==line?.id),lines=parts.length+1,share=Math.floor(100/lines);
  const efficiencyPct=sheetEfficiency(Number(n.machineQty||0)),workingHours=10,perHour=Number(n.targetPerHour||0),qty=safeInt(n.__qty??n.orderQty);
  const dailyTarget=perHour>0?Math.max(1,Math.round(perHour*workingHours*efficiencyPct/100)):0,splitPlan=parts.map((x:any)=>({lineId:x.lineId,lineCode:x.line,factoryCode:x.factoryCode,floorCode:x.floorCode,pct:share,qty:Math.round(qty*share/100)}));
  const dayTargets=dailyTarget?sewingDays({qty:qty*largestShare(splitPlan),fullTarget:dailyTarget,startPct:efficiencyPct,fullPct:efficiencyPct,learningDays:0}):[];
  const start=n.sewingStartDate?new Date(n.sewingStartDate):null,finish=start&&dayTargets.length?addWorkingDays(start,dayTargets.length,n.__holidays||[]):null,ccd=n.__ccd?new Date(n.__ccd):null,buffer=finish&&ccd?Math.floor((ccd.getTime()-finish.getTime())/86400000):null;
  const place=line?{lineId:line.id,lineCode:line.name||line.code,factoryCode:line.floor.section.factory.code,floorCode:line.floor.code}:{};
  const fixed=before.status==='APPROVED';
  return {...before,...place,fromLinePlan:true,sheetPlace:n.lineRaw||undefined,startDate:start?.toISOString()??before.startDate,finishDate:finish?.toISOString()??(start?start.toISOString():before.finishDate),workingHours,overtimeHours:0,totalHours:workingHours,
    smv:n.smv??before.smv,machineQty:n.machineQty??before.machineQty,targetPerHour:perHour||undefined,efficiencyPct,learningEfficiencyPct:efficiencyPct,learningDays:0,dailyTarget:dailyTarget||before.dailyTarget,baseDailyTarget:dailyTarget||before.baseDailyTarget,dayTargets,requiredDays:dayTargets.length||undefined,splitPlan,
    baselineStartDate:before.baselineStartDate||(fixed?before.startDate:undefined),baselineFinishDate:before.baselineFinishDate||(fixed?before.finishDate:undefined),
    bufferDays:buffer,risk:buffer===null?'UNKNOWN':buffer<0?'CRITICAL':buffer<=2?'RISK':'ON_TRACK',remark:[n.remarks,n.delayText].filter(Boolean).join(' · ')||before.remark,planningStatus:/sewing completed/i.test(n.presentStatus||'')?'COMPLETED':before.planningStatus||'PLANNED',status:'REVIEWED',skipSunday:true};
}

function mergeMetadata(current:any,sourceType:ReportType,n:any,line:any){
  const sm={...(current||{})}; const sectionData={...(sm.sectionData||{})};
  if(sourceType==='ERP_MASTER_IMPORT'){
    if(n.item)sm.item=n.item;
    sm.merchandisingFollowUp={...(sm.merchandisingFollowUp||{}),presentStatus:n.presentStatus,merchandiser:n.merchandiser,ppStatus:n.ppStatus,remarks:n.remarks,overallStage:n.overallStage,dataQuality:n.dataQuality};
    sm.production={...(sm.production||{}),fabricRequired:n.fabricRequiredKg,fabricReceived:n.fabricReceived,fabricBalance:n.fabricBalance,cuttingQty:n.cuttingQty,inputQty:n.inputQty,packingQty:n.packingQty,shipQty:n.shipQty};
    sm.fabricProfile={...(sm.fabricProfile||{}),fabricType:n.fabricType,gsm:n.gsm,widthDia:n.widthDia,additionalProcess:n.additionalProcess,dyeingFactory:n.dyeingFactory,batchNo:n.batchNo,colors:n.colors,colorCount:n.colorCount,consumptionKgDozen:n.consumptionKgDozen};
    sm.planning={...(sm.planning||{}),taStatus:'APPROVED',taPlanDate:n.taPlanDate,taApprovedAt:n.tnaApprovedDate,taApprovedByName:n.approvedBy||'Demo ERP Workflow',yarnDyeingStart:n.yarnDyeingStart,yarnDyeingEnd:n.yarnDyeingEnd,knittingStart:n.knittingStart,knittingEnd:n.knittingEnd,dyeingFinishingStart:n.dyeingFinishingStart,dyeingFinishingEnd:n.dyeingFinishingEnd,trimsInhouseDate:n.trimsInhouseDate,fileHandoverDate:n.fileHandoverDate,ppMeetingDate:n.ppMeetingDate,cuttingStart:n.cuttingStart,cuttingEnd:n.cuttingEnd,sewingStartDate:n.sewingStartDate,sewingEnd:n.sewingEnd,garmentWashStart:n.garmentWashStart,garmentWashEnd:n.garmentWashEnd,finishingEnd:n.finishingEnd,preFinalInspection:n.preFinalInspection,finalInspection:n.finalInspection,exFactoryDate:n.exFactoryDate,cargoClosingDate:n.cargoClosingDate,line:n.line,floor:n.floor};
    sm.ieBulletin={...(sm.ieBulletin||{}),status:n.ieBulletinStatus||'RELEASED',smv:n.smv,machineQty:n.machineQty,manpower:n.manpower,achievableEfficiencyPct:n.efficiencyPct,dailyTarget:n.dailyTarget,targetPerHour:n.targetPerHour,releaseDate:n.ieReleaseDate,dataSource:n.ieDataSource,approvedBy:n.approvedBy||'IE'};
    sectionData.yarnStore={requiredKg:n.yarnReqKg,receivedKg:n.yarnReceivedKg,issuedKg:n.yarnIssuedKg,balanceKg:n.yarnBalanceKg,lotNo:n.yarnLotNo,status:n.yarnStoreStatus};
    sectionData.yarnDyeing={requiredKg:n.yarnReqKg,planStart:n.yarnDyeingStart,planEnd:n.yarnDyeingEnd,status:n.yarnStoreStatus};
    sectionData.knitting={requiredKg:n.greyRequiredKg,productionKg:n.greyProducedKg,balanceKg:n.greyBalanceKg,planStart:n.knittingStart,planEnd:n.knittingEnd,status:n.knittingStatus};
    sectionData.dyeing={factory:n.dyeingFactory,batchNo:n.batchNo,requiredKg:n.dyeingRequiredKg,receivedKg:n.dyeingReceivedKg,balanceKg:n.dyeingBalanceKg,planStart:n.dyeingFinishingStart,planEnd:n.dyeingFinishingEnd,status:n.dyeingStatus};
    sectionData.fabricFinishing={processes:n.additionalProcesses||[],finishedKg:n.fabricReceived,status:n.fabricStatus||n.dyeingStatus};
    sectionData.finishedFabricStore={receivedKg:n.fabricReceived,balanceKg:n.fabricBalance,status:n.fabricStatus||'READY'};
    sectionData.trims={inhousePct:n.trimsReadinessPct,status:n.trimsStatus};
    sectionData.cutting={cutQty:n.cuttingQty,productionQty:n.cuttingQty,balanceQty:n.cuttingBalance,planStart:n.cuttingStart,planEnd:n.cuttingEnd,status:n.cuttingStatus};
    sectionData.printing={applicable:String(n.printEmbType||'').includes('Printing'),requiredQty:n.printEmbRequired,sendQty:n.printSend,receiveQty:n.printReceived,balanceQty:n.printReceiveBalance,status:n.printEmbStatus};
    sectionData.embroidery={applicable:String(n.printEmbType||'').includes('Embroidery'),requiredQty:n.printEmbRequired,sendQty:n.printSend,receiveQty:n.printReceived,balanceQty:n.printReceiveBalance,status:n.printEmbStatus};
    sectionData.ie={smv:n.smv,machineQty:n.machineQty,manpower:n.manpower,efficiencyPct:n.efficiencyPct,dailyTarget:n.dailyTarget,bulletinStatus:n.ieBulletinStatus||'RELEASED'};
    sectionData.sewing={readyForInput:n.readyForInput,inputQty:n.inputQty,inputBalance:n.inputBalance,productionQty:n.sewingActualQty,balanceQty:n.sewingBalance,achievementPct:n.achievementPct,machineQty:n.machineQty,manpower:n.manpower,efficiencyPct:n.efficiencyPct,status:n.sewingStatus};
    sectionData.finishing={productionQty:n.finishingQty,balanceQty:n.finishingBalance,packingQty:n.packingQty,packingBalance:n.packingBalance,status:n.finishingStatus||n.packingStatus};
    sectionData.shipment={shipQty:n.shipQty,shipBalance:n.shipBalance,status:n.shipmentStatus,exFactoryDate:n.exFactoryDate,cargoClosingDate:n.cargoClosingDate,inspectionStatus:n.inspectionStatus};
    if(line){sm.ganttPlan={...(sm.ganttPlan||{}),lineId:line.id,lineCode:line.name||line.code,factoryCode:line.floor.section.factory.code,floorCode:line.floor.code,lineType:n.lineType,shiftProfile:n.shiftMode||'GENERAL',workingHours:n.workingHours||8,overtimeHours:n.overtimeHours||0,totalHours:(n.workingHours||8)+(n.overtimeHours||0),smv:n.smv,machineQty:n.machineQty,manpower:n.manpower,efficiencyPct:n.efficiencyPct,dailyTarget:n.dailyTarget,startDate:n.sewingStartDate||n.linePlanStart,finishDate:n.sewingEnd||n.linePlanEnd,status:'APPROVED',planningStatus:n.linePlanStatus||'RELEASED',released:true,approvedAt:n.linePlanApprovedDate||n.tnaApprovedDate,approvedByName:n.approvedBy||'Central Planning',actualQty:n.sewingActualQty,achievementPct:n.achievementPct,risk:n.riskStatus||'ON_TRACK',locked:false,importedFromMasterDemo:true,lineAssignments:[n.line]};}
  } else if(sourceType==='TNA_PLAN_EXECUTION'&&n.__dataset==='line-execution'){
    sectionData.sewing={...(sectionData.sewing||{}),machineQty:n.machineQty,planQty:n.planQty,fabricRequiredKg:n.fabricRequiredKg,fabricDeliveredKg:n.fabricDeliveredKg,fabricBalanceKg:n.fabricBalanceKg,preProductionStatus:n.preProductionStatus,presentStatus:n.presentStatus};
    if(n.machineQty) sm.ieBulletin={...(sm.ieBulletin||{}),machineQty:n.machineQty};
    if(line) sm.ganttPlan={...(sm.ganttPlan||{}),lineId:line.id,lineCode:line.name||line.code,factoryCode:line.floor.section.factory.code,floorCode:line.floor.code,machineQty:n.machineQty??sm.ganttPlan?.machineQty,status:sm.ganttPlan?.status||'DRAFT',lineAssignments:n.lineAssignments||[n.line]};
  } else if(sourceType==='TNA_PLAN_EXECUTION'){
    if(n.item) sm.item=n.item;
    sm.merchandisingFollowUp={...(sm.merchandisingFollowUp||{}),presentStatus:n.presentStatus||sm.merchandisingFollowUp?.presentStatus,merchandiser:n.merchandiser||sm.merchandisingFollowUp?.merchandiser,ppStatus:n.ppStatus||sm.merchandisingFollowUp?.ppStatus,ppSentDate:n.ppSentDate||sm.merchandisingFollowUp?.ppSentDate,remarks:n.remarks||sm.merchandisingFollowUp?.remarks};
    sm.production={...(sm.production||{}),fabricRequired:n.fabricRequiredKg??sm.production?.fabricRequired,fabricReceived:n.fabricReceived??sm.production?.fabricReceived,fabricBalance:n.fabricBalance??sm.production?.fabricBalance,cuttingQty:n.cuttingQty??sm.production?.cuttingQty,inputQty:n.inputQty??sm.production?.inputQty,packingQty:n.packingQty??sm.production?.packingQty,shipQty:n.shipQty??sm.production?.shipQty};
    sectionData.cutting={...(sectionData.cutting||{}),productionQty:n.cuttingQty,balanceQty:n.cuttingBalance,planStart:n.cuttingStart,planEnd:n.cuttingEnd};
    sectionData.printing={...(sectionData.printing||{}),requiredQty:n.printEmbRequired,sendQty:n.printSend,receiveQty:n.printReceived,balanceQty:n.printReceiveBalance,position:n.printPosition,description:n.printEmbDescription,planStart:n.printingStart,planEnd:n.printingEnd};
    sectionData.embroidery={...(sectionData.embroidery||{}),requiredQty:n.printEmbRequired,sendQty:n.printSend,receiveQty:n.printReceived,balanceQty:n.printReceiveBalance,position:n.embroideryPosition,description:n.printEmbDescription,planStart:n.embroideryStart,planEnd:n.embroideryEnd};
    sectionData.sewing={...(sectionData.sewing||{}),inputQty:n.inputQty,inputBalance:n.inputBalance,readyForInput:n.readyForInput};
    sectionData.finishing={...(sectionData.finishing||{}),packingQty:n.packingQty,packingBalance:n.packingBalance,shipQty:n.shipQty,shipBalance:n.shipBalance};
    sm.planning={...(sm.planning||{}),taStatus:'APPROVED',taPlanDate:n.taPlanDate||sm.planning?.taPlanDate,yarnDyeingStart:n.yarnDyeingStart,yarnDyeingEnd:n.yarnDyeingEnd,knittingStart:n.knittingStart,knittingEnd:n.knittingEnd,dyeingFinishingStart:n.dyeingFinishingStart,dyeingFinishingEnd:n.dyeingFinishingEnd,aopStart:n.aopStart,aopEnd:n.aopEnd,trimsInhouseDate:n.trimsInhouseDate,fileHandoverDate:n.fileHandoverDate,ppMeetingDate:n.ppMeetingDate,cuttingStart:n.cuttingStart,cuttingEnd:n.cuttingEnd,printingStart:n.printingStart,printingEnd:n.printingEnd,stoneStart:n.stoneStart,stoneEnd:n.stoneEnd,embroideryStart:n.embroideryStart,embroideryEnd:n.embroideryEnd,sewingStartDate:n.sewingStartDate,sewingEnd:n.sewingEnd,garmentWashStart:n.garmentWashStart,garmentWashEnd:n.garmentWashEnd,finishingEnd:n.finishingEnd,preFinalInspection:n.preFinalInspection,finalInspection:n.finalInspection,exFactoryDate:n.exFactoryDate,cargoClosingDate:n.cargoClosingDate,line:n.line,floor:n.floor,slot:n.slot,week:n.week};
    if(line&&n.sewingStartDate){sm.ganttPlan={...(sm.ganttPlan||{}),status:sm.ganttPlan?.status||'DRAFT',lineId:line.id,lineCode:line.name||line.code,factoryCode:line.floor.section.factory.code,floorCode:line.floor.code,startDate:n.sewingStartDate,finishDate:n.sewingEnd||n.sewingStartDate,workingHours:sm.ganttPlan?.workingHours||8,importedFromTna:true,lineAssignments:n.lineAssignments||[n.line]};}
    if(n.machineQty){sm.ieBulletin={...(sm.ieBulletin||{}),machineQty:n.machineQty};}
  }
  if(sourceType==='CUTTING_PRINT_INPUT'){
    // Cutting and IE may import this kind of file, so its status text is not taken: a section never sets the status of another one.
    sm.merchandisingFollowUp={...(sm.merchandisingFollowUp||{}),remarks:n.remarks||sm.merchandisingFollowUp?.remarks};
    sectionData.cutting={...(sectionData.cutting||{}),todayQty:n.todayCutting,productionQty:n.totalCutting,balanceQty:n.cuttingBalance,cutBalancePct:n.cutBalancePct,shortQty:n.cutBalance};
    sectionData.printing={...(sectionData.printing||{}),firstSentDate:n.firstPrintSentDate,todaySendQty:n.todayPrintSent,sendQty:n.totalPrintSend,todayReceiveQty:n.todayPrintReceived,receiveQty:n.totalPrintReceive,balanceQty:n.printBalance,shortQty:n.printReceiveShort,type:n.printEmbType,factory:n.factoryName};
    sectionData.sewing={...(sectionData.sewing||{}),readyForInput:n.readyForInput,todayInput:n.todayInput,inputQty:n.totalInput,inputBalance:n.inputBalance,inputShort:n.inputShort,sewingFloor:n.sewingFloor};
  }
  if(sourceType==='FINISH_FABRIC_DYEING'){
    sectionData.knitting={...(sectionData.knitting||{}),requiredKg:n.totalRequiredKg,planStart:n.knittingStart,planEnd:n.knittingEnd,greyBodyKg:n.greyBodyKg,greyLRibKg:n.greyLRibKg,greySJerseyKg:n.greySJerseyKg,greyReady:n.greyReady};
    sectionData.dyeing={...(sectionData.dyeing||{}),factory:n.dyeingFactory,batchNo:n.batchNo,dyeingDate:n.dyeingDate,sendDate:n.dyeingSendDate,sendQty:n.dyeingSendQtyKg,receiveDate:n.dyeingReceiveDate,productionQty:n.totalDyeingKg,deliveryPlanStart:n.dyeingDeliveryPlanStart,deliveryPlanEnd:n.dyeingDeliveryPlanEnd,actualDeliveryStart:n.actualDyeingDeliveryStart,actualDeliveryEnd:n.actualDyeingDeliveryEnd};
    sectionData.fabricFinishing={...(sectionData.fabricFinishing||{}),additionalProcess:n.additionalProcess,aop:{factory:n.aopFactory,sendDate:n.aopSendDate,sendQty:n.aopSendQtyKg,receiveDate:n.aopReceiveDate,receiveQty:n.aopReceiveQtyKg,balanceQty:n.aopBalanceKg},peach:{factory:n.peachFactory,sendDate:n.peachSendDate,sendQty:n.peachSendQtyKg,receiveDate:n.peachReceiveDate,receiveQty:n.peachReceiveQtyKg,balanceQty:n.peachBalanceKg},brush:{factory:n.brushFactory,sendDate:n.brushSendDate,sendQty:n.brushSendQtyKg,receiveDate:n.brushReceiveDate,receiveQty:n.brushReceiveQtyKg,balanceQty:n.brushBalanceKg},shearing:{factory:n.shearingFactory,sendDate:n.shearingSendDate,sendQty:n.shearingSendQtyKg,receiveDate:n.shearingReceiveDate,receiveQty:n.shearingReceiveQtyKg,balanceQty:n.shearingBalanceKg},singeing:{factory:n.singeingFactory,sendDate:n.singeingSendDate,sendQty:n.singeingSendQtyKg,receiveDate:n.singeingReceiveDate,receiveQty:n.singeingReceiveQtyKg,balanceQty:n.singeingBalanceKg},finishing:{factory:n.finishingFactory,sendDate:n.finishingSendDate,sendQty:n.finishingSendQtyKg,receiveDate:n.finishingReceiveDate,receiveQty:n.finishingReceiveQtyKg,balanceQty:n.finishingBalanceKg}};
    sectionData.finishedFabric={...(sectionData.finishedFabric||{}),requiredKg:n.totalRequiredKg,receivedKg:n.finishingReceiveQtyKg??n.totalDyeingKg,totalDeliveryKg:n.totalDeliveryKg,totalBalanceKg:n.totalBalanceKg,balancePct:n.balancePct,bodyDeliveredKg:n.bodyDeliveredKg,lRibDeliveredKg:n.lRibDeliveredKg,sJerseyDeliveredKg:n.sJerseyDeliveredKg,bodyChallanNo:n.bodyChallanNo,lRibChallanNo:n.lRibChallanNo,sJerseyChallanNo:n.sJerseyChallanNo,deliveryPendingKg:n.deliveryPendingKg};
    sectionData.finishedFabricStore={...(sectionData.finishedFabricStore||{}),requiredKg:n.totalRequiredKg,receivedKg:n.finishingReceiveQtyKg??n.totalDyeingKg,deliveredKg:n.totalDeliveryKg,balanceKg:n.totalBalanceKg,balancePct:n.balancePct,bodyDeliveredKg:n.bodyDeliveredKg,lRibDeliveredKg:n.lRibDeliveredKg,sJerseyDeliveredKg:n.sJerseyDeliveredKg,status:Number(n.totalDeliveryKg||0)>0?'DELIVERED':'IN_STORE'};
    sm.fabricProfile={...(sm.fabricProfile||{}),additionalProcess:n.additionalProcess,gsm:n.gsm,widthDia:n.widthDia,color:n.color,fabricDescription:n.fabricDescription,brand:n.brand,merchandiser:n.merchandiser,slotNo:n.slotNo};
  }
  if(sourceType==='IE_BULLETIN'&&n.planRow){
    // The summary fills the line plan only where Planning has not made one; a newer summary replaces an older one.
    const g=sm.ganttPlan||{};if(!g.locked&&(!g.startDate||(g.fromSummary&&g.status!=='APPROVED')))sm.ganttPlan={...linePlanOf(g,n,line),fromSummary:true};
    n={...n,dailyTarget:sm.ganttPlan?.dailyTarget||null,workingHours:sm.ganttPlan?.workingHours||null};
  }
  // A job without an SMV has no bulletin yet, and a bulletin with its processes says more than a line of the summary.
  if(sourceType==='IE_BULLETIN'&&(n.smv||!n.planRow)&&!(n.planRow&&sm.ieBulletin?.operations?.length)){
    const previous=sm.ieBulletin||{};
    const operator=n.operator??previous.operator??null, helper=n.helper??previous.helper??null, finishingManpower=n.finishingManpower??previous.finishingManpower??null;
    const calculatedManpower=(Number(operator||0)+Number(helper||0)+Number(finishingManpower||0))||null;
    const manpower=n.manpower??calculatedManpower??previous.manpower??null;
    const machineRequirements=Array.isArray(n.machineRequirements)&&n.machineRequirements.length?n.machineRequirements:(previous.machineRequirements||[]);
    // The operation bulletin has no revision number: one that comes again for a released job is the next revision.
    const sheet=Array.isArray(n.operations)&&n.operations.length>0,last=Number(previous.releasedRevision||previous.revision||1)||1;
    const revision=sheet?(isReleased(previous.status)&&Number(previous.smv)>0&&previous.sourceBatchId!==n.__batchId?last+1:last):Number(n.revision??previous.revision??1)||1;
    const now=new Date().toISOString();
    if(sheet){const hours=Number(previous.workingHours)||8,perHour=targetPerHour(n.smv,manpower,n.efficiencyPct??previous.achievableEfficiencyPct??0);n={...n,workingHours:hours,targetPerHour:perHour,dailyTarget:Math.floor(perHour*hours)||null}}
    sm.ieBulletin={...previous,status:'RELEASED',smv:n.smv??previous.smv,machineQty:n.machineQty??previous.machineQty,dailyTarget:n.dailyTarget??previous.dailyTarget,operator,helper,finishingManpower,manpower,achievableEfficiency:n.efficiencyPct??previous.achievableEfficiency,achievableEfficiencyPct:n.efficiencyPct??previous.achievableEfficiencyPct,machineRequirements,bulletinDate:n.bulletinDate??previous.bulletinDate??now,revision,releasedRevision:revision,releaseDate:now,releasedAt:now,sourceFileName:n.__sourceFileName||previous.sourceFileName||null,sourceBatchId:n.__batchId||previous.sourceBatchId||null,dataSource:'IE_BULLETIN_IMPORT',...(n.operations?.length?{garment:n.item||previous.garment||'',preparedBy:n.preparedBy||'',itemGroup:'',subItem:''}:{}),cuttingSmv:n.cuttingSmv??previous.cuttingSmv,costingSmv:n.costingSmv??previous.costingSmv,cmPerDozen:n.cmPerDozen??previous.cmPerDozen,costDevPerPcs:n.costDevPerPcs??previous.costDevPerPcs,remarks:n.remarks||previous.remarks,merchandiser:n.merchandiser||previous.merchandiser,...(n.planRow?{targetPerHour:n.targetPerHour??previous.targetPerHour,workingHours:n.workingHours??previous.workingHours}:{}),...(sheet?{operations:n.operations,operationSmvTotal:n.smv,workingHours:n.workingHours,targetPerHour:n.targetPerHour,changeoverMinutes:n.changeoverMinutes??null,fabricDescription:n.fabricDescription||'',bulletinLine:n.bulletinLine||'',totalManpower:manpower}:{})};
    sm.sectionData={...(sm.sectionData||{}),ie:{...(sm.sectionData?.ie||{}),smv:sm.ieBulletin.smv,machineQty:sm.ieBulletin.machineQty,manpower:sm.ieBulletin.manpower,operator,helper,finishingManpower,dailyTarget:sm.ieBulletin.dailyTarget,efficiencyPct:sm.ieBulletin.achievableEfficiencyPct,machineRequirements,bulletinStatus:'RELEASED',revision}};
    if(n.planRow)sm.ganttPlan={...sm.ganttPlan,ieStatus:'RELEASED',ieRevision:revision,machineRequirements};
    else if(line){sm.ganttPlan={...(sm.ganttPlan||{}),lineId:line.id,lineCode:line.name||line.code,factoryCode:line.floor.section.factory.code,floorCode:line.floor.code,startDate:n.sewingStartDate||sm.ganttPlan?.startDate,machineQty:n.machineQty??sm.ganttPlan?.machineQty,smv:n.smv??sm.ganttPlan?.smv,manpower:manpower??sm.ganttPlan?.manpower,dailyTarget:n.dailyTarget??sm.ganttPlan?.dailyTarget,ieStatus:'RELEASED',ieRevision:revision,machineRequirements,status:sm.ganttPlan?.status||'DRAFT',lineAssignments:n.lineAssignments||[n.line]};}
    else {sm.ganttPlan={...(sm.ganttPlan||{}),machineQty:n.machineQty??sm.ganttPlan?.machineQty,smv:n.smv??sm.ganttPlan?.smv,manpower:manpower??sm.ganttPlan?.manpower,dailyTarget:n.dailyTarget??sm.ganttPlan?.dailyTarget,ieStatus:'RELEASED',ieRevision:revision,machineRequirements};}
  }
  if(sourceType==='SEWING_LINE_PLAN'){
    if(n.item)sm.item=n.item;
    sm.merchandisingFollowUp={...(sm.merchandisingFollowUp||{}),presentStatus:n.presentStatus||sm.merchandisingFollowUp?.presentStatus,merchandiser:n.merchandiser||sm.merchandisingFollowUp?.merchandiser,ppStatus:n.ppStatus||sm.merchandisingFollowUp?.ppStatus};
    if(!sm.ganttPlan?.locked)sm.ganttPlan=linePlanOf(sm.ganttPlan||{},n,line);
  }
  sm.sectionData=sectionData; sm.importTrace={...(sm.importTrace||{}),lastReportType:sourceType,lastImportedAt:new Date().toISOString()};
  return sm;
}

const plainStyle=(v:unknown)=>text(v).toLowerCase().replace(/[^a-z0-9]/g,'');
async function upsertDomain(prisma:Db,run:Run,sourceType:ReportType,n:any){
  const jobNo=text(n.jobNo); let styleNo=text(n.styleNo)||'UNSPECIFIED'; if(!jobNo||typeof n.standard==='string')return null;
  // An operation bulletin belongs to a job that merchandising already has: it brings no quantity, buyer or item of its own there.
  const sheet=sourceType==='IE_BULLETIN'&&Array.isArray(n.operations)&&n.operations.length>0;
  // The IE bulletin summary says where and when a job is sewn, the same as the line plan sheet.
  const planned=sourceType==='SEWING_LINE_PLAN'||!!n.planRow,known=sheet||planned;
  if(sheet&&!await prisma.order.findUnique({where:{jobNo},select:{id:true}}))return null; // a job that is not in the ERP: its bulletin goes to the library only
  const {batchId}=run,buyer=await once(run,`buyer ${text(n.buyer)}`,()=>ensureBuyer(prisma,n.buyer)); const fi=floorIdentity(n); const factory=await once(run,`factory ${fi.factory}`,()=>ensureFactory(prisma,fi.factory,fi.factory==='NCL'?'Northern Clothing Limited':'Northern Fashions Limited'));
  const lineValues=Array.isArray(n.lineAssignments)&&n.lineAssignments.length?n.lineAssignments:(text(n.line)?[text(n.line)]:[]); const importedLines:any[]=[]; for(const lv of lineValues){const createdLine=await once(run,`line ${fi.factory} ${fi.floorCode} ${lv}`,()=>ensureLine(prisma,{...n,line:lv}));if(createdLine){importedLines.push(createdLine);if(safeInt(n.machineQty)&&!planned)await once(run,`machines ${createdLine.id}`,()=>setMachineCount(prisma,createdLine,n.machineQty))}} const line=importedLines[0]||null;
  if(planned){
    for(const x of n.lineParts||[]){const l=await once(run,`line ${text(x.line)}`,()=>ensureLine(prisma,{...n,floor:'',line:x.line}));if(l){Object.assign(x,{lineId:l.id,line:l.name||l.code,factoryCode:l.floor.section.factory.code,floorCode:l.floor.code});run.machines.set(l.id,Math.max(run.machines.get(l.id)||0,safeInt(x.machineQty)))}}
    n.__holidays=await once(run,'holidays',async()=>((await new PlanningController(prisma as any).capacityPolicies()) as any).holidays||[]);
  }
  let orderRecord=await prisma.order.findUnique({where:{jobNo},include:{buyer:true}});
  if(!orderRecord){
    const created=await prisma.order.create({data:{jobNo,factoryId:factory.id,buyerId:buyer.id,source:'IMPORT',totalQty:safeInt(n.orderQty),createdById:run.userId,sourceMetadata:{importCreatedByBatch:batchId}},include:{buyer:true}});
    mutation(run,'ORDER',created.id,'CREATE',{exists:false},{exists:true,jobNo:created.jobNo});
    orderRecord=created;
  } else {
    const before={exists:true,totalQty:orderRecord.totalQty,buyerId:orderRecord.buyerId,factoryId:orderRecord.factoryId,sourceMetadata:orderRecord.sourceMetadata};
    const nextQty=(sourceType==='ERP_MASTER_IMPORT'||sourceType==='TNA_PLAN_EXECUTION'||sourceType==='IE_BULLETIN')&&safeInt(n.orderQty)>0&&!(known&&orderRecord.totalQty>0)?safeInt(n.orderQty):orderRecord.totalQty;
    const buyerId=(sourceType==='SEWING_LINE_PLAN'||(sourceType==='IE_BULLETIN'&&(known||!text(n.buyer))))?orderRecord.buyerId:buyer.id;
    const updated=await prisma.order.update({where:{id:orderRecord.id},data:{buyerId,totalQty:nextQty,source:'IMPORT',sourceMetadata:json({...((orderRecord.sourceMetadata||{}) as any),lastImportBatch:batchId})},include:{buyer:true}});
    mutation(run,'ORDER',updated.id,'UPDATE',before,{exists:true,totalQty:updated.totalQty,buyerId:updated.buyerId,factoryId:updated.factoryId,sourceMetadata:updated.sourceMetadata});
    orderRecord=updated;
  }
  const order=orderRecord;
  let style=await prisma.style.findUnique({where:{orderId_styleNo:{orderId:order.id,styleNo}}});
  if(!style&&(sheet||n.planRow)){
    const own=await prisma.style.findMany({where:{orderId:order.id}}),same=own.filter(s=>[styleNo,...styleNo.split(/[\/+,]/)].some(x=>plainStyle(x)&&plainStyle(x)===plainStyle(s.styleNo)));
    style=same[0]||(own.length===1?own[0]:null);
    if(!style&&own.length&&sheet)throw new BadRequestException(`Job ${jobNo} has the styles ${own.map(s=>s.styleNo).join(', ')}, the bulletin says ${styleNo}`);
    if(style)styleNo=style.styleNo;
  }
  // The line plan sheet adds the plan to a job; quantity, buyer and ship date of a job that is already here stay as merchandising has them.
  const ownDates=style&&planned?firstCcd({purchaseOrders:await prisma.purchaseOrder.findMany({where:{styleId:style.id}})}):null;
  if(planned){n.__qty=style?.quantity||safeInt(n.orderQty);n.__ccd=ownDates?.toISOString()||n.cargoClosingDate}
  if(!style){const q=safeInt(n.orderQty,order.totalQty);const sm=mergeMetadata({},sourceType,n,line);style=await prisma.style.create({data:{orderId:order.id,styleNo,itemDescription:text(n.itemDescription||n.item)||null,quantity:q||order.totalQty||1,sourceMetadata:json(sm)}});mutation(run,'STYLE',style.id,'CREATE',{exists:false},{exists:true,styleNo,quantity:style.quantity,itemDescription:style.itemDescription,sourceMetadata:style.sourceMetadata});}
  else {const before={exists:true,itemDescription:style.itemDescription,quantity:style.quantity,sourceMetadata:style.sourceMetadata};const sm=mergeMetadata(style.sourceMetadata||{},sourceType,n,line);const q=(sourceType==='ERP_MASTER_IMPORT'||sourceType==='TNA_PLAN_EXECUTION'||sourceType==='IE_BULLETIN')&&safeInt(n.orderQty)>0&&!(known&&style.quantity>0)?safeInt(n.orderQty):style.quantity;style=await prisma.style.update({where:{id:style.id},data:{itemDescription:(known&&style.itemDescription)||text(n.itemDescription||n.item)||style.itemDescription,quantity:q,sourceMetadata:json(sm)}});mutation(run,'STYLE',style.id,'UPDATE',before,{exists:true,itemDescription:style.itemDescription,quantity:style.quantity,sourceMetadata:style.sourceMetadata});}
  if((sourceType==='ERP_MASTER_IMPORT'||sourceType==='TNA_PLAN_EXECUTION'||(sourceType==='SEWING_LINE_PLAN'&&!ownDates))&&(n.cargoClosingDate||n.exFactoryDate)){const poNumber='IMPORT-MASTER';const existing=await prisma.purchaseOrder.findUnique({where:{styleId_poNumber:{styleId:style.id,poNumber}}});if(!existing){const p=await prisma.purchaseOrder.create({data:{styleId:style.id,poNumber,referenceType:'IMPORTED_TNA',totalQty:style.quantity,ccd:n.cargoClosingDate?new Date(n.cargoClosingDate):null,shipmentDate:n.exFactoryDate?new Date(n.exFactoryDate):null,sourceMetadata:{batchId}}});mutation(run,'PURCHASE_ORDER',p.id,'CREATE',{exists:false},{exists:true,poNumber,totalQty:p.totalQty,ccd:p.ccd,shipmentDate:p.shipmentDate})}else{const before={exists:true,totalQty:existing.totalQty,ccd:existing.ccd,shipmentDate:existing.shipmentDate,sourceMetadata:existing.sourceMetadata};const p=await prisma.purchaseOrder.update({where:{id:existing.id},data:{totalQty:style.quantity,ccd:n.cargoClosingDate?new Date(n.cargoClosingDate):existing.ccd,shipmentDate:n.exFactoryDate?new Date(n.exFactoryDate):existing.shipmentDate,sourceMetadata:json({...((existing.sourceMetadata||{}) as any),batchId})}});mutation(run,'PURCHASE_ORDER',p.id,'UPDATE',before,{exists:true,totalQty:p.totalQty,ccd:p.ccd,shipmentDate:p.shipmentDate,sourceMetadata:p.sourceMetadata})}}
  return {order,style,line};
}

function aggregateNormalized(reportType:ReportType, rows:any[]){
  const nonempty=(v:any)=>v!==null&&v!==undefined&&v!=='';
  const base:any={};
  const ordered=reportType==='TNA_PLAN_EXECUTION'?[...rows].sort((a,b)=>String(a.__dataset).localeCompare(String(b.__dataset))):rows;
  for(const n of ordered) for(const [k,v] of Object.entries(n)) if(nonempty(v) && (base[k]===undefined || base[k]===null || base[k]==='')) base[k]=v;
  const sums:Record<string,string[]>={
    CUTTING_PRINT_INPUT:['orderQty','todayCutting','totalCutting','cuttingBalance','todayPrintSent','totalPrintSend','todayPrintReceived','totalPrintReceive','printBalance','readyForInput','todayInput','totalInput','inputBalance','cutBalance','printReceiveShort','inputShort'],
    FINISH_FABRIC_DYEING:['bodyRequiredKg','lRibRequiredKg','sJerseyRequiredKg','totalRequiredKg','greyBodyKg','greyLRibKg','greySJerseyKg','dyeingSendQtyKg','dyeingBodyKg','dyeingLRibKg','dyeingSJerseyKg','totalDyeingKg','aopSendQtyKg','aopReceiveQtyKg','aopBalanceKg','peachSendQtyKg','peachReceiveQtyKg','peachBalanceKg','brushSendQtyKg','brushReceiveQtyKg','brushBalanceKg','shearingSendQtyKg','shearingReceiveQtyKg','shearingBalanceKg','singeingSendQtyKg','singeingReceiveQtyKg','singeingBalanceKg','finishingSendQtyKg','finishingReceiveQtyKg','finishingBalanceKg','deliveryPendingKg','bodyDeliveredKg','lRibDeliveredKg','sJerseyDeliveredKg','totalDeliveryKg','bodyBalanceKg','lRibBalanceKg','sJerseyBalanceKg','totalBalanceKg'],
  };
  for(const k of sums[reportType]||[]){const vals=rows.map(x=>Number(x[k])).filter(Number.isFinite);if(vals.length)base[k]=vals.reduce((a,b)=>a+b,0)}
  if(reportType==='SEWING_LINE_PLAN'||rows.some(x=>x.planRow)){
    // One job on several lines: the first line of the sheet leads, all start on the earliest day.
    const seen=new Set<string>(),parts=rows.filter(x=>text(x.line)&&!seen.has(x.line)&&seen.add(x.line)),lead=parts[0]||rows[0];
    Object.assign(base,{line:lead.line||'',lineRaw:lead.lineRaw,lineAssignments:lead.line?[lead.line]:[],lineParts:parts.map(x=>({line:x.line,machineQty:x.machineQty})),machineQty:lead.machineQty??base.machineQty,smv:lead.smv??base.smv,targetPerHour:lead.targetPerHour??base.targetPerHour});
    base.sewingStartDate=rows.map(x=>x.sewingStartDate).filter(Boolean).sort()[0]||null;base.remarks=[...new Set(rows.map(x=>x.remarks).filter(Boolean))].join(' · ');
  }
  if(reportType==='TNA_PLAN_EXECUTION'){
    const central=rows.find(x=>x.__dataset==='central-report'); const line=rows.find(x=>x.__dataset==='line-execution');
    if(central)Object.assign(base,Object.fromEntries(Object.entries(central).filter(([,v])=>nonempty(v))));
    if(line){for(const k of ['line','machineQty','planQty','preProductionStatus','presentStatus'])if(nonempty(line[k]))base[k]=line[k]}
  }
  return base;
}

async function upsertColorDetails(prisma:Db,run:Run,styleId:string,rows:any[]){
  const byColor=new Map<string,number>();
  for(const n of rows){
    const color=text(n.color); if(color){const qty=safeInt(n.orderQty);byColor.set(color,(byColor.get(color)||0)+qty);continue;}
    const colors=text(n.colors).split(/\s*[,;|]\s*/).map((x:string)=>x.trim()).filter(Boolean); if(!colors.length)continue;
    const total=Math.max(1,safeInt(n.orderQty)); const base=Math.floor(total/colors.length); let remaining=total;
    colors.forEach((c:string,idx:number)=>{const qty=idx===colors.length-1?remaining:base;remaining-=qty;byColor.set(c,(byColor.get(c)||0)+qty)});
  }
  const there=byColor.size?await prisma.styleBreakdown.findMany({where:{styleId,size:'ALL'}}):[];
  for(const [color,qty] of byColor){const existing=there.find(x=>x.color===color);if(!existing){const b=await prisma.styleBreakdown.create({data:{styleId,color,size:'ALL',qty}});mutation(run,'STYLE_BREAKDOWN',b.id,'CREATE',{exists:false},{exists:true,color,size:'ALL',qty})}else if(qty&&qty!==existing.qty){const before={exists:true,qty:existing.qty};const b=await prisma.styleBreakdown.update({where:{id:existing.id},data:{qty}});mutation(run,'STYLE_BREAKDOWN',b.id,'UPDATE',before,{exists:true,qty:b.qty})}}
}

export async function commitReportBatch(prisma:Db,batchId:string,userId?:string){
  const batch=await prisma.importBatch.findUnique({where:{id:batchId},include:{rows:{where:{status:'VALID'},orderBy:{rowNumber:'asc'}}}});
  if(!batch||batch.status!=='STAGED')throw new BadRequestException('Import batch is not staged.');
  const reportType=((batch.mapping||{}) as any).reportType as ReportType|undefined; if(!reportType||reportType==='GENERIC')throw new BadRequestException('Factory report type is missing.');
  const groups=new Map<string,any[]>();
  for(const row of batch.rows){const n=(row.normalizedData||{}) as any;const key=`${text(n.jobNo)}|${text(n.styleNo)||'UNSPECIFIED'}`;if(!groups.has(key))groups.set(key,[]);groups.get(key)!.push(row)}
  const owner=userId||(await prisma.user.findFirst({where:{active:true},orderBy:{createdAt:'asc'}}))?.id;if(!owner)throw new BadRequestException('No active ERP user exists. Run the base seed first.');
  const run:Run={batchId,userId:owner,steps:[],seen:new Map(),machines:new Map()},references=new Map<string,{category:string;value:string}>();
  for(const group of groups.values()){
    const normals=group.map(r=>(r.normalizedData||{}) as any); const aggregate=aggregateNormalized(reportType,normals); aggregate.__sourceFileName=batch.sourceFileName; aggregate.__batchId=batch.id; const domain=await upsertDomain(prisma,run,reportType,aggregate);
    if(domain?.style)await upsertColorDetails(prisma,run,domain.style.id,normals);
    for(const row of group){const raw=(row.rawData||{}) as any;for(const ref of (raw.__references||[])){if(ref?.category&&ref?.value)references.set(`${ref.category}|${normalizedKey(ref.value)}`,{category:ref.category,value:ref.value})}}
  }
  // A line without a machine count gets the largest one that the sheet plans on it. A count that is already set stays.
  if(run.machines.size){const lines=await prisma.line.findMany({where:{id:{in:[...run.machines.keys()]}},include:{machinePools:{where:{active:true}}}});
    for(const l of lines){const qty=run.machines.get(l.id)!;if(!qty||l.machinePools.some(p=>p.machineCount>0))continue;if(l.machinePools[0])await prisma.machinePool.update({where:{id:l.machinePools[0].id},data:{machineCount:qty}});else await setMachineCount(prisma,l,qty)}}
  for(const ref of references.values())await ensureReference(prisma,ref.category,ref.value,batchId);
  // Written in order: taking the import back goes through them from the end.
  const now=Date.now();for(let i=0;i<run.steps.length;i+=1000)await prisma.importMutation.createMany({data:run.steps.slice(i,i+1000).map((step,n)=>({...step,createdAt:new Date(now+i+n)}))});
  await prisma.importRow.updateMany({where:{batchId,status:'VALID'},data:{status:'COMMITTED'}});
  await prisma.importBatch.update({where:{id:batchId},data:{status:'COMMITTED',committedAt:new Date()}});
  return {batchId,groups:groups.size};
}

async function rollbackMutation(tx:Prisma.TransactionClient,m:any){
  const before=(m.before||{}) as any,where={id:m.entityId},made=m.action==='CREATE',date=(v:any)=>v?new Date(v):null,meta=before.sourceMetadata?json(before.sourceMetadata):undefined;
  if(m.entityType==='STYLE_BREAKDOWN')return made?tx.styleBreakdown.deleteMany({where}):tx.styleBreakdown.updateMany({where,data:{qty:before.qty}});
  if(m.entityType==='PURCHASE_ORDER')return made?tx.purchaseOrder.deleteMany({where}):tx.purchaseOrder.updateMany({where,data:{totalQty:before.totalQty,ccd:date(before.ccd),shipmentDate:date(before.shipmentDate),sourceMetadata:meta}});
  if(m.entityType==='STYLE')return made?tx.style.deleteMany({where}):tx.style.updateMany({where,data:{itemDescription:before.itemDescription,quantity:before.quantity,sourceMetadata:meta}});
  if(m.entityType==='ORDER')return made?tx.order.deleteMany({where}):tx.order.updateMany({where,data:{totalQty:before.totalQty,buyerId:before.buyerId,factoryId:before.factoryId,sourceMetadata:meta}});
}

/** Tables that an import writes itself, or that only keep history. A row anywhere else means that somebody worked on the job. */
const OWN_TABLES=['Order','Style','PurchaseOrder','StyleBreakdown','PurchaseOrderBreakdown','ImportRow','ImportProjection','ImportMutation','AuditLog'];
/** A row that only carries the job number may be older than the import (a dyeing report, a trims list): only newer rows count there. */
async function workedOn(tx:Prisma.TransactionClient,column:string,ids:string[],since?:Date){
  const found=new Set<string>();if(!ids.length)return found;
  const tables=await tx.$queryRaw<{table_name:string}[]>`select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema,table_name) where c.table_schema=current_schema() and t.table_type='BASE TABLE' and c.column_name=${column} and (${!since} or exists(select 1 from information_schema.columns d where d.table_schema=c.table_schema and d.table_name=c.table_name and d.column_name='createdAt'))`;
  for(const {table_name} of tables){if(OWN_TABLES.includes(table_name))continue;
    const col=Prisma.raw(`"${column}"`);for(const r of await tx.$queryRaw<{id:string}[]>(Prisma.sql`select distinct ${col} as id from ${Prisma.raw(`"${table_name}"`)} where ${col} = any(${ids}) ${since?Prisma.sql`and "createdAt" > cast(${since.toISOString().slice(0,23)}::text as timestamp)`:Prisma.empty}`))found.add(r.id)}
  return found;
}

/** A bulletin that came by Excel ends the IE work of the job, the same as one released on the IE page. */
async function closeImportedBulletins(tx:Prisma.TransactionClient,batchId:string,actor:ReturnType<typeof actorOf>){
  let done=0;const ids=[...new Set((await tx.importMutation.findMany({where:{batchId,entityType:'STYLE'},select:{entityId:true}})).map(m=>m.entityId))];
  for(const s of await tx.style.findMany({where:{id:{in:ids}},select:{id:true,orderId:true,sourceMetadata:true}})){const b=(s.sourceMetadata as any)?.ieBulletin;if(b?.sourceBatchId===batchId&&Number(b.smv)>0){done++;await closeIeWork(tx,actor,s.id,s.orderId,{smv:Number(b.smv),operations:b.operations?.length||null,machines:b.machineQty,sampleCollected:!!b.sampleCollected})}}
  return done;
}

/** Puts back what the import changed. A job that was changed or worked on after the import stays as it is, so nobody's work is lost. */
export async function rollbackReportBatch(tx:Prisma.TransactionClient,batchId:string){
  const batch=await tx.importBatch.findUnique({where:{id:batchId}});if(!batch||batch.status!=='COMMITTED')throw new BadRequestException('Only a saved import can be taken back');
  const mutations=await tx.importMutation.findMany({where:{batchId},orderBy:[{createdAt:'desc'},{id:'desc'}]}),ids=(t:string,made?:boolean)=>[...new Set(mutations.filter(m=>m.entityType===t&&(!made||m.action==='CREATE')).map(m=>m.entityId))];
  const orders=await tx.order.findMany({where:{id:{in:ids('ORDER')}},select:{id:true,jobNo:true,updatedAt:true,styles:{select:{id:true,quantity:true,itemDescription:true,sourceMetadata:true,breakdowns:{select:{id:true,qty:true}},purchaseOrders:{select:{id:true,totalQty:true,ccd:true,shipmentDate:true}}}}}});
  const saved=batch.committedAt||batch.createdAt,madeOrders=new Set(ids('ORDER',true)),madeStyles=new Set(ids('STYLE',true)),made=orders.filter(o=>madeOrders.has(o.id));
  const [byOrder,byStyle,byJob]=[await workedOn(tx,'orderId',made.map(o=>o.id)),await workedOn(tx,'styleId',orders.flatMap(o=>o.styles.map(x=>x.id)).filter(id=>madeStyles.has(id))),await workedOn(tx,'jobNo',made.map(o=>o.jobNo),saved)];
  // Styles, POs and colour lines have no time of change, so they are compared with what the import wrote (newest first in the list).
  const plain=(v:any)=>JSON.stringify(v??null),changed=(x:any,madeStyle:boolean)=>{const w=mutations.find(m=>m.entityId===x.id)?.after as any;return w?Object.keys(w).some(k=>k in x&&plain(w[k])!==plain(x[k])):madeStyle};
  const kept:string[]=[],back=new Set<string>();
  // The IE step that this bulletin ended has already opened the next work of the job.
  const passedOn=new Set(batch.moduleSlug==='report:ie_bulletin'?(await tx.merchStep.findMany({where:{step:'IE',status:'DONE',doneAt:{gte:saved},styleId:{in:ids('STYLE')}},select:{styleId:true}})).map(m=>m.styleId):[]);
  for(const o of orders){
    const touched=o.updatedAt>saved||o.styles.some(x=>[x,...x.purchaseOrders,...x.breakdowns].some(y=>changed(y,y===x?madeOrders.has(o.id):madeStyles.has(x.id))));
    if(touched||byOrder.has(o.id)||byJob.has(o.jobNo)||o.styles.some(x=>byStyle.has(x.id)||passedOn.has(x.id)))kept.push(o.jobNo);
    else for(const id of [o.id,...o.styles.flatMap(x=>[x.id,...x.breakdowns.map(b=>b.id),...x.purchaseOrders.map(p=>p.id)])])back.add(id);
  }
  for(const m of mutations)if(back.has(m.entityId))await rollbackMutation(tx,m);
  await takeBackLibrary(tx,batchId);
  await tx.importProjection.updateMany({where:{batchId},data:{active:false}});await tx.importRow.updateMany({where:{batchId,status:'COMMITTED'},data:{status:'ROLLED_BACK'}});await tx.importBatch.update({where:{id:batchId},data:{status:'ROLLED_BACK',rolledBackAt:new Date()}});
  return {back:orders.length-kept.length,kept:kept.sort()};
}

const isModel=(n:any)=>typeof n.standard==='string'; // a model bulletin of the CM chart: it goes to the library and touches no job
const rowErrors=(n:any)=>!text(n.jobNo)&&!isModel(n)?['Job No is required']:text(n.problem)?[text(n.problem)]:[];
export async function stageWorkbook(prisma:Db,fileBuffer:Buffer,fileName:string,forcedReportType?:ReportType){
  const workbook=XLSX.read(fileBuffer,{type:'buffer',cellDates:true}); const extracted=extractWorkbook(workbook,forcedReportType,fileName); if(extracted.reportType==='GENERIC')throw new BadRequestException('This Excel is not one of the reports that the ERP knows');
  if(extracted.rows.length>30000)throw new BadRequestException('Maximum 30,000 detail rows per workbook.');
  const batch=await prisma.importBatch.create({data:{moduleSlug:`report:${extracted.reportType.toLowerCase()}`,sourceFileName:fileName,sourceSheet:'MULTI-SHEET AUTO',status:'STAGED',totalRows:extracted.rows.length,validRows:extracted.rows.filter(x=>!rowErrors(x.normalizedData).length).length,errorRows:extracted.rows.filter(x=>rowErrors(x.normalizedData).length).length,mapping:{reportType:extracted.reportType,autoDetected:true,label:REPORT_TYPE_LABELS[extracted.reportType]},headers:{sheets:extracted.sheets,datasets:Array.from(new Set(extracted.rows.map(x=>x.dataset))),targetModules:Array.from(new Set(extracted.rows.flatMap(x=>x.targetModules)))}}});
  const staged=extracted.rows.map(x=>({batchId:batch.id,rowNumber:x.rowNumber,rawData:json({...x.rawData,__dataset:x.dataset,__sheet:x.sheetName,__targetModules:x.targetModules,__references:x.references}),normalizedData:json({...x.normalizedData,__dataset:x.dataset,__sourceSheet:x.sheetName}),errors:rowErrors(x.normalizedData),status:rowErrors(x.normalizedData).length?'ERROR':'VALID',jobNo:text(x.normalizedData.jobNo)||null,styleNo:text(x.normalizedData.styleNo)||null,buyer:text(x.normalizedData.buyer)||null})); if(staged.length)await prisma.importRow.createMany({data:staged as any});
  const auditRows=extracted.rows.map(x=>(x.normalizedData as any).__normalization||{});let corrected=0,review=0;for(const a of auditRows)for(const v of Object.values(a) as any[]){if(v?.status==='CORRECTED'||v?.status==='PARTIAL')corrected++;if(v?.status==='REVIEW'||v?.status==='REJECTED')review++;}
  const datasetCounts=Object.fromEntries(Array.from(new Set(extracted.rows.map(x=>x.dataset))).map(dataset=>[dataset,extracted.rows.filter(x=>x.dataset===dataset).length]));
  const previewRows:any[]=[];
  for(const dataset of Object.keys(datasetCounts)){
    previewRows.push(...extracted.rows.filter(x=>x.dataset===dataset).slice(0,15));
  }
  return {batchId:batch.id,reportType:extracted.reportType,reportLabel:REPORT_TYPE_LABELS[extracted.reportType],sourceFileName:fileName,sheets:extracted.sheets,totalRows:batch.totalRows,validRows:batch.validRows,errorRows:batch.errorRows,targetModules:(batch.headers as any)?.targetModules||[],datasetCounts,normalizationSummary:{corrected,review},preview:previewRows.slice(0,40).map(x=>({rowNumber:x.rowNumber,sheetName:x.sheetName,dataset:x.dataset,normalizedData:{...x.normalizedData,__dataset:x.dataset},normalization:(x.normalizedData as any).__normalization||{},errors:rowErrors(x.normalizedData)}))};
}

/** Who may bring in which report. Everybody else only reads. */
export const IMPORT_ROLES:Record<string,string[]>={
  ERP_MASTER_IMPORT:['MERCH_HEAD','MANAGEMENT'],TNA_PLAN_EXECUTION:['PLANNING','MERCH_HEAD','MANAGEMENT'],SEWING_LINE_PLAN:['PLANNING','MANAGEMENT'],CUTTING_PRINT_INPUT:['PLANNING','MANAGEMENT','CUTTING'],IE_BULLETIN:['PLANNING','MANAGEMENT','IE'],
};
const typeOf=(b:{moduleSlug:string})=>b.moduleSlug.replace('report:','').toUpperCase();
const allowed=(roles:string[],type:string)=>canAct(roles,IMPORT_ROLES[type]||[]);
/** Columns of the check list; one row in full comes from rows/:rowId. */
const LISTED=['buyer','jobNo','styleNo','item','itemDescription','orderQty','line','merchandiser','exFactoryDate','cargoClosingDate','sewingStartDate','smv','machineQty'];
const EDITABLE=['jobNo','styleNo','buyer','orderQty','itemDescription','line'];

@Controller('imports')
@UseGuards(JwtAuthGuard)
export class ImportsController{
  constructor(private prisma:PrismaService){}
  private check(req:any,type:string){if(!allowed(actorOf(req).roles,type))throw new ForbiddenException('You may not import this report')}
  private async batch(batchId:string){const batch=await this.prisma.importBatch.findUnique({where:{id:batchId}});if(!batch)throw new NotFoundException('Import not found');return batch}
  /** One import at a time, all of it or nothing. */
  private locked<T>(work:(tx:Prisma.TransactionClient)=>Promise<T>){return this.prisma.$transaction(async tx=>{await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('excel-import'))`;return work(tx)},{maxWait:10_000,timeout:900_000})}

  @Get('batches') async batches(@Req()req:any){
    const roles=actorOf(req).roles,list=await this.prisma.importBatch.findMany({orderBy:{createdAt:'desc'},take:300});
    const log=await this.prisma.auditLog.findMany({where:{entityType:'IMPORT',entityId:{in:list.map(b=>b.id)}},orderBy:{createdAt:'asc'},select:{entityId:true,action:true,after:true,user:{select:{name:true}}}});
    return {types:Object.keys(IMPORT_ROLES).filter(t=>allowed(roles,t)).map(t=>REPORT_TYPE_LABELS[t as ReportType]),rows:list.map(b=>{const own=log.filter(l=>l.entityId===b.id),type=typeOf(b);return {id:b.id,file:b.sourceFileName,type,label:REPORT_TYPE_LABELS[type as ReportType]||type,status:b.status,total:b.totalRows,valid:b.validRows,errors:b.errorRows,createdAt:b.createdAt,savedAt:b.committedAt,backAt:b.rolledBackAt,by:own[0]?.user?.name||null,backBy:own.find(l=>l.action==='IMPORT_TAKEN_BACK')?.user?.name||null,kept:((own.find(l=>l.action==='IMPORT_TAKEN_BACK')?.after as any)?.kept||[]) as string[],mine:allowed(roles,type)}})};
  }
  @Post('preview') @UseInterceptors(FileInterceptor('file',{limits:{fileSize:40*1024*1024}})) async preview(@UploadedFile()file:any,@Body()body:any,@Req()req:any){
    if(!file?.buffer)throw new BadRequestException('Choose the Excel file');
    const fileName=text(file.originalname||'workbook.xlsx');let workbook:XLSX.WorkBook;try{workbook=XLSX.read(file.buffer,{type:'buffer',cellDates:true})}catch{throw new BadRequestException('This file cannot be read as Excel')}
    let type=detectReportType(workbook);
    // A single-style bulletin has no fixed layout: its name, or the IE page that sends it, tells what it is.
    const asked=text(body?.reportType).toUpperCase() as ReportType;
    if(type==='GENERIC')for(const t of [asked in IMPORT_ROLES?asked:null,/ie[ _-]*bulletin|operation[ _-]*bulletin|job\s*&?\s*style/i.test(fileName)?'IE_BULLETIN':null] as (ReportType|null)[])if(t&&extractWorkbook(workbook,t,fileName).rows.length){type=t;break}
    if(type==='GENERIC')throw new BadRequestException(`The ERP does not know this Excel. Sheets in it: ${workbook.SheetNames.slice(0,8).join(', ')}`);
    if(type==='FINISH_FABRIC_DYEING')throw new BadRequestException('This is the Finish Fabric report. Import it on the Dyeing page');
    this.check(req,type);const staged=await stageWorkbook(this.prisma,file.buffer,fileName,type);
    await this.prisma.$transaction(tx=>audit(tx,actorOf(req),'IMPORT_READ','IMPORT',staged.batchId,null,{file:fileName,type,rows:staged.totalRows}));
    return staged;
  }
  /** What the import will do, before it is saved. */
  @Get(':batchId/summary') async summary(@Param('batchId')batchId:string,@Req()req:any){
    const batch=await this.batch(batchId),jobs=(await this.prisma.importRow.findMany({where:{batchId,status:{not:'ERROR'},jobNo:{not:null}},distinct:['jobNo'],select:{jobNo:true}})).map(r=>r.jobNo!);
    const there=await this.prisma.order.findMany({where:{jobNo:{in:jobs}},select:{jobNo:true}});
    return {batchId,status:batch.status,file:batch.sourceFileName,valid:batch.validRows,errors:batch.errorRows,jobs:jobs.length,newJobs:batch.status==='STAGED'?jobs.length-there.length:null,changedJobs:batch.status==='STAGED'?there.length:null,there:there.map(o=>o.jobNo),mine:allowed(actorOf(req).roles,typeOf(batch)),label:REPORT_TYPE_LABELS[typeOf(batch) as ReportType]||''};
  }
  @Post(':batchId/commit') async commit(@Param('batchId')batchId:string,@Req()req:any){
    this.check(req,typeOf(await this.batch(batchId)));
    return this.locked(async tx=>{const r=await commitReportBatch(tx,batchId,actorOf(req).id);const released=await closeImportedBulletins(tx,batchId,actorOf(req)),library=await importLibrary(tx,batchId,actorOf(req));await audit(tx,actorOf(req),'IMPORT_SAVED','IMPORT',batchId,null,{jobs:r.groups});return {batchId,jobs:r.groups,released,library}});
  }
  @Post(':batchId/rollback') async rollback(@Param('batchId')batchId:string,@Body()b:{reason?:string},@Req()req:any){
    const reason=text(b?.reason).slice(0,300);if(!reason)throw new BadRequestException('Write the reason');
    this.check(req,typeOf(await this.batch(batchId)));
    return this.locked(async tx=>{const r=await rollbackReportBatch(tx,batchId);await audit(tx,actorOf(req),'IMPORT_TAKEN_BACK','IMPORT',batchId,null,{...r,reason});return {batchId,...r}});
  }
  /** Throws away a file that was only read and never saved. */
  @Post(':batchId/discard') async discard(@Param('batchId')batchId:string,@Req()req:any){
    const batch=await this.batch(batchId);this.check(req,typeOf(batch));
    return this.locked(async tx=>{const {count}=await tx.importBatch.deleteMany({where:{id:batchId,status:'STAGED'}});if(!count)throw new BadRequestException('This import is already saved');await audit(tx,actorOf(req),'IMPORT_DISCARDED','IMPORT',batchId,{file:batch.sourceFileName},null);return {ok:true}});
  }
  @Get(':batchId/rows') async reviewRows(@Param('batchId')batchId:string,@Query('q')qRaw?:string,@Query('skip')skipRaw?:string,@Query('take')takeRaw?:string,@Query('errors')errorsOnly?:string){
    const batch=await this.batch(batchId),q=text(qRaw),skip=Math.max(0,Math.floor(Number(skipRaw)||0)),take=Math.min(5000,Math.max(20,Math.floor(Number(takeRaw)||100)));
    const where:Prisma.ImportRowWhereInput={batchId,...(errorsOnly?{status:'ERROR'}:{}),...(q?{OR:[{jobNo:{contains:q,mode:'insensitive'}},{styleNo:{contains:q,mode:'insensitive'}},{buyer:{contains:q,mode:'insensitive'}}]}:{})};
    const [total,rows]=await Promise.all([this.prisma.importRow.count({where}),this.prisma.importRow.findMany({where,orderBy:[{rowNumber:'asc'},{id:'asc'}],skip,take,select:{id:true,rowNumber:true,normalizedData:true,errors:true,status:true}})]);
    return{batchId,status:batch.status,total,skip,take,rows:rows.map(({normalizedData,...r})=>({...r,...Object.fromEntries(LISTED.map(k=>[k,(normalizedData as any)?.[k]??null]))}))};
  }
  @Get(':batchId/rows/:rowId') async row(@Param('batchId')batchId:string,@Param('rowId')rowId:string){const row=await this.prisma.importRow.findFirst({where:{id:rowId,batchId},select:{id:true,rowNumber:true,normalizedData:true,errors:true,status:true}});if(!row)throw new NotFoundException('Row not found');return row}
  @Patch(':batchId/rows/:rowId') async editStagedRow(@Param('batchId')batchId:string,@Param('rowId')rowId:string,@Body()body:any,@Req()req:any){
    this.check(req,typeOf(await this.batch(batchId)));
    return this.locked(async tx=>{
      const batch=await tx.importBatch.findUnique({where:{id:batchId}});if(batch?.status!=='STAGED')throw new BadRequestException('This import is already saved');
      const row=await tx.importRow.findUnique({where:{id:rowId}});if(!row||row.batchId!==batchId)throw new NotFoundException('Row not found');
      const next:any={...((row.normalizedData||{}) as any)},patch=body?.patch||{};for(const k of EDITABLE)if(Object.prototype.hasOwnProperty.call(patch,k))next[k]=patch[k];
      if('orderQty' in patch&&!(Number.isInteger(Number(patch.orderQty))&&Number(patch.orderQty)>=0))throw new BadRequestException('Order quantity must be whole pieces');
      if('jobNo' in patch&&text(patch.jobNo))next.problem='';
      const errors=body?.skip===true?['Excluded']:rowErrors(next);
      const updated=await tx.importRow.update({where:{id:rowId},data:{normalizedData:json(next),errors:json(errors),status:errors.length?'ERROR':'VALID',jobNo:text(next.jobNo)||null,styleNo:text(next.styleNo)||null,buyer:text(next.buyer)||null},select:{id:true,rowNumber:true,normalizedData:true,errors:true,status:true}});
      const [validRows,errorRows]=await Promise.all((['VALID','ERROR'] as const).map(status=>tx.importRow.count({where:{batchId,status}})));await tx.importBatch.update({where:{id:batchId},data:{validRows,errorRows}});return updated;
    });
  }
}
