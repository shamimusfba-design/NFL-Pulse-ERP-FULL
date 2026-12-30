import { BadRequestException, Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth';
import { lastOf } from './last-of';
import { PrismaService } from './prisma.service';

type CompanyFormType = 'SMS_SAMPLE_ORDER' | 'TNA_PLAN' | 'BULK_FABRIC_ORDER';

function ymd(v: any) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}
function text(v: any) { return v === null || v === undefined ? '' : String(v); }
function num(v: any) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
/** Days of every activity, and the days until the next one starts. */
export function withDays(given: { activity: string; start: string; end: string }[]) {
  // Their paper has the line "Slack Time" after the fabric: the free days between the last fabric step and cutting.
  const at = given.findIndex((r) => r.activity.startsWith('Trims')), rows = at < 0 || given.some((r) => r.activity === 'Slack Time') ? given : [...given.slice(0, at), { activity: 'Slack Time', start: '', end: '' }, ...given.slice(at)], fabric = given.slice(0, Math.max(0, at)).filter((r) => r.end).pop()?.end, cut = given.find((r) => r.activity === 'Cutting')?.start;
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);
  return rows.map((r, i) => { const next = rows.slice(i + 1).find((x) => x.start); return { ...r, processingDays: r.start && r.end && r.start !== r.end ? days(r.start, r.end) + 1 : '', slackDays: r.activity === 'Slack Time' ? (fabric && cut ? Math.max(0, days(fabric, cut) - 1) : '') : r.end && next ? Math.max(0, days(r.end, next.start) - 1) : '' }; });
}

@Controller('documents')
@UseGuards(JwtAuthGuard)
export class DocumentsController {
  constructor(private prisma: PrismaService) {}

  /** Every job and sample order with the papers that can be printed now. */
  @Get()
  async list() {
    const [styles, sheets, users, orders] = await Promise.all([
      this.prisma.style.findMany({ select: { id: true, orderId: true, styleNo: true, quantity: true, sourceMetadata: true, merchSteps: { where: { step: { in: ['CAD', 'FABRIC_SHEET', 'TNA', 'SIZE_SET', 'PP_MEETING'] } }, select: { step: true, status: true } }, productionLots: { where: { status: { not: 'CANCELLED' } }, select: { id: true, code: true, totalQty: true }, orderBy: { code: 'asc' } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } }, order: { select: { jobNo: true, merchandiserId: true, sourceMetadata: true, buyer: { select: { name: true } } } } }, orderBy: { order: { createdAt: 'desc' } } }),
      this.prisma.sampleOrderSheet.findMany({ include: { colors: true }, orderBy: { createdAt: 'desc' }, take: 2000 }),
      this.prisma.user.findMany({ select: { id: true, name: true } }),
      this.prisma.workOrderSheet.findMany({ where: { status: { not: 'CANCELLED' } }, select: { id: true, no: true, kind: true, supplier: true, status: true, styleIds: true }, orderBy: { no: 'asc' } }),
    ]);
    const ordersOf = new Map<string, { id: string; no: string; kind: string; supplier: string; status: string }[]>(); for (const { styleIds, ...o } of orders) for (const id of styleIds) ordersOf.set(id, [...(ordersOf.get(id) || []), o]);
    const name = new Map(users.map((u) => [u.id, u.name]));
    return {
      jobs: styles.map((s) => {
        const step = Object.fromEntries(s.merchSteps.map((x) => [x.step, x.status])), p = (s.sourceMetadata as any)?.planning || {}, cad = ((s.order.sourceMetadata as any)?.cadConsumption?.rows || []).some((x: any) => x.styleId === s.id);
        return {
          styleId: s.id, orderId: s.orderId, jobNo: s.order.jobNo, buyer: s.order.buyer.name, styleNo: s.styleNo, qty: s.quantity, merchandiser: name.get(s.order.merchandiserId || '') || null, ccd: s.purchaseOrders.map((x) => ymd(x.ccd || x.shipmentDate)).filter(Boolean).sort()[0] || null,
          cad: cad ? 'READY' : 'NONE', fabric: !cad ? 'NONE' : step.FABRIC_SHEET === 'DONE' ? 'APPROVED' : step.FABRIC_SHEET === 'SENT' ? 'SENT' : 'DRAFT', tna: p.taStatus === 'APPROVED' ? 'APPROVED' : p.sewingStartDate || p.cuttingStart ? 'DRAFT' : 'NONE', meeting: step.PP_MEETING === 'DONE' ? 'APPROVED' : step.SIZE_SET === 'DONE' ? 'DRAFT' : 'NONE',
          lots: s.productionLots, workOrders: ordersOf.get(s.id) || [],
        };
      }),
      samples: sheets.map((x) => ({ id: x.id, sheetNo: x.sheetNo, buyer: x.buyerName, styleNo: x.styleNo, sampleType: x.sampleType, qty: x.colors.reduce((a, c) => a + c.qty, 0), merchandiser: name.get(x.merchandiserId || '') || null, requiredOn: ymd(x.requiredDate) || null, tna: x.status === 'APPROVED' ? 'APPROVED' : 'DRAFT' })),
    };
  }

  /** The company form filled from what the departments saved, for the whole style or one production lot. */
  @Get('styles/:styleId/live/:type')
  async live(@Param('styleId') styleId: string, @Param('type') type: string, @Query('lot') lotId?: string) {
    if (type !== 'TNA_PLAN' && type !== 'BULK_FABRIC_ORDER') throw new BadRequestException('Unknown document');
    const style = await this.loadStyle(styleId), lot = lotId ? style.productionLots.find((x) => x.id === lotId) : undefined; if (lotId && !lot) throw new BadRequestException('Production lot not found');
    const user = style.order.merchandiserId ? await this.prisma.user.findUnique({ where: { id: style.order.merchandiserId }, select: { name: true } }) : null, step = (k: string) => style.merchSteps.find((x) => x.step === k);
    const updatedAt = lastOf(style.order.updatedAt, step('CAD')?.updatedAt, step(type === 'TNA_PLAN' ? 'TNA' : 'FABRIC_SHEET')?.updatedAt, lot?.updatedAt);
    const data: Record<string, any> = this.defaultData(style, type, lot), sheet = step('FABRIC_SHEET'), saved = (sheet?.data || {}) as any, planning = ((style.sourceMetadata || {}) as any).planning || {};
    if (user) data.merchandiser = data.preparedBy = data.merchandiserSign = user.name;
    if (type === 'TNA_PLAN') return { form: { type, updatedAt, status: planning.taStatus === 'APPROVED' ? 'APPROVED' : 'DRAFT', data: { ...data, planRows: withDays(data.planRows), planningDepartment: planning.taApprovedByName || '' } } };
    const codes = (saved.colorCodes || {}) as Record<string, string>, code = (c: string) => codes[c] || c;
    return { form: { type, updatedAt, status: sheet?.status === 'DONE' ? 'APPROVED' : 'DRAFT', data: { ...data, orderBasis: '', specificInstructions: saved.instructions || '', finishing: saved.finishing || [], greyKg: saved.greyKg || '', lossPct: saved.lossPct ?? '', fabricRows: data.fabricRows.map((x: any) => ({ ...x, colorCode: code(x.colorCode) })), sizeBreakdown: data.sizeBreakdown.map((x: any) => ({ ...x, colorCode: codes[x.color] || x.colorCode })) } } };
  }

  /** The sample order sheet that the merchandiser gave, with the dates of the sample room. */
  @Get('samples/:id')
  async sample(@Param('id') id: string) {
    const s = await this.prisma.sampleOrderSheet.findUnique({ where: { id }, include: { colors: true } }); if (!s) throw new BadRequestException('Sample order not found');
    const user = s.merchandiserId ? await this.prisma.user.findUnique({ where: { id: s.merchandiserId }, select: { name: true } }) : null, tna = (s.tna || {}) as Record<string, { s: string; e: string }>;
    const fabric = (Array.isArray(s.fabric) ? s.fabric : []) as string[][], qty = s.colors.reduce((a, c) => a + c.qty, 0), n = Math.max(fabric.length, s.colors.length, 1);
    const fabricRows = Array.from({ length: n }, (_, i) => ({ styleRef: s.styleNo, styleName: s.styleName || '', part: fabric[i]?.[0] || '', gsmFabricDescription: fabric[i]?.[1] || '', composition: '', bodyFabricQty: fabric[i]?.[2] || '', totalKgs: fabric[i]?.[3] || '', colorCode: s.colors[i]?.color || '', sampleQty: s.colors[i]?.qty ?? '', garmentDescription: s.styleName || '', size: '', exFactoryDate: i ? '' : ymd(s.plannedDelivery || s.requiredDate), remarks: '' }));
    return { form: { type: 'SMS_SAMPLE_ORDER', updatedAt: s.updatedAt, status: s.status === 'APPROVED' ? 'APPROVED' : 'DRAFT', data: { dateOfIssue: ymd(s.createdAt), buyer: s.buyerName, jobNo: s.sheetNo, styleNo: s.styleNo, styleName: s.styleName || '', sampleType: s.sampleType, collection: s.coll || '', buyerSampleOrders: [{ receivedDate: ymd(s.createdAt), orderNo: s.sheetNo, qty }], fabricRows, sampleTa: Object.entries(tna).map(([activity, d]) => ({ activity, start: d?.s || '', end: d?.e || '' })), specificInstructions: s.instructions || '', preparedBy: user?.name || '' } } };
  }

  /** A form that was filled by hand before the papers came from the saved work. */
  @Get('styles/:styleId/forms/:formId')
  async getForm(@Param('styleId') styleId: string, @Param('formId') id: string) {
    const style = await this.loadStyle(styleId);
    const sm = (style.sourceMetadata || {}) as Record<string, any>;
    const form = (Array.isArray(sm.companyForms) ? sm.companyForms : []).find((x: any) => x.id === id);
    if (!form) throw new BadRequestException('Company form not found');
    return { style: this.context(style), form };
  }

  private async loadStyle(styleId: string) {
    const style = await this.prisma.style.findUnique({
      where: { id: styleId },
      include: {
        order: { include: { buyer: true, factory: true } },
        purchaseOrders: { include: { breakdowns: true } },
        productionLots: { include: { allocations: true }, orderBy: { createdAt: 'asc' } },
        breakdowns: true,
        merchSteps: true,
      },
    });
    if (!style) throw new BadRequestException('Style not found');
    return style;
  }

  private context(style: any) {
    return {
      id: style.id, styleNo: style.styleNo, itemDescription: style.itemDescription, quantity: style.quantity,
      collection: style.collection, season: style.season, sourceMetadata: style.sourceMetadata,
      breakdowns: style.breakdowns, purchaseOrders: style.purchaseOrders, productionLots: style.productionLots,
      order: { id: style.order.id, jobNo: style.order.jobNo, totalQty: style.order.totalQty, sourceMetadata: style.order.sourceMetadata, buyer: style.order.buyer, factory: style.order.factory },
    };
  }

  private defaultData(style: any, type: CompanyFormType, productionLot?: any) {
    const order = style.order;
    const sm = (style.sourceMetadata || {}) as Record<string, any>;
    const osm = (order.sourceMetadata || {}) as Record<string, any>;
    const production = sm.production || {};
    const planning = sm.planning || {};
    const fabricProfile = sm.fabricProfile || {};
    const followUp = sm.merchandisingFollowUp || {};
    const merchandiser = followUp.merchandiser || fabricProfile.merchandiser || sm.ieBulletin?.merchandiser || '';
    const lotAllocations = Array.isArray(productionLot?.allocations) ? productionLot.allocations : [];
    const lotRefQty = new Map<string, number>();
    for (const a of lotAllocations) lotRefQty.set(a.purchaseOrderId, (lotRefQty.get(a.purchaseOrderId) || 0) + num(a.qty));
    const poSource = productionLot ? (style.purchaseOrders || []).filter((po: any) => lotRefQty.has(po.id)) : (style.purchaseOrders || []);
    const poRows = poSource.map((po: any) => ({
      poNumber: po.referenceType === 'MARKET' ? '' : po.poNumber,
      reference: po.poNumber,
      referenceType: po.referenceType || 'PO',
      market: po.market || '',
      qty: productionLot ? (lotRefQty.get(po.id) || 0) : po.totalQty,
      shipDate: ymd(productionLot?.shipmentDate || po.shipmentDate || po.ccd),
    }));
    const styleBreakdowns = Array.isArray(style.breakdowns) ? style.breakdowns : [];
    const referenceBreakdowns = (style.purchaseOrders || []).flatMap((po: any) => Array.isArray(po.breakdowns) ? po.breakdowns : []);
    const breakdownSource = productionLot ? lotAllocations : (styleBreakdowns.length ? styleBreakdowns : referenceBreakdowns);
    const sizeNames = Array.from(new Set(breakdownSource.map((x: any) => text(x.size)).filter(Boolean)));
    const sizeBreakdownMap = new Map<string, any>();
    for (const b of breakdownSource) {
      const key = `${text(b.color)}|||${text(b.colorCode)}`;
      if (!sizeBreakdownMap.has(key)) sizeBreakdownMap.set(key, { colorCode: [text(b.colorCode), text(b.color)].filter(Boolean).join(' '), buyerColorCode: text(b.colorCode), color: text(b.color), sizes: {}, total: 0, packingAssort: 'Solid' });
      const row = sizeBreakdownMap.get(key)!;
      row.sizes[text(b.size)] = (row.sizes[text(b.size)] || 0) + num(b.qty);
      row.total += num(b.qty);
    }
    const sizeBreakdown = Array.from(sizeBreakdownMap.values());
    const cadRows = Array.isArray(osm.cadConsumption?.rows) ? osm.cadConsumption.rows.filter((r: any) => r.styleId === style.id) : [];
    const common = {
      dateOfIssue: ymd(new Date()),
      buyer: order.buyer?.name || '',
      buyerCode: order.buyer?.code || '',
      jobNo: order.jobNo,
      styleNo: style.styleNo,
      styleName: style.itemDescription || '',
      garmentDescription: style.itemDescription || '',
      collection: style.collection || '',
      season: style.season || '',
      merchandiser,
      totalOrderQty: productionLot?.totalQty || style.quantity,
      productionLotId: productionLot?.id || '',
      productionLotCode: productionLot?.code || '',
      productionLotName: productionLot?.name || '',
      totalFabricQtyKg: Math.round(cadRows.reduce((a: number, x: any) => a + num(x.requiredKg), 0)) || num(production.fabricRequired),
      fabricDescription: fabricProfile.fabricDescription || '',
      gsm: fabricProfile.gsm || '',
      widthDia: fabricProfile.widthDia || '',
      poRows,
      sizeColumns: sizeNames.length ? sizeNames : ['Size'],
      sizeBreakdown: sizeBreakdown.length ? sizeBreakdown : [{ colorCode: '', buyerColorCode: '', color: '', sizes: { Size: '' }, total: '', packingAssort: '' }],
      specificInstructions: 'Fabric Quality should be as per buyer quality requirement.',
      remarks: '',
    };

    if (type === 'SMS_SAMPLE_ORDER') {
      const sampleRows = cadRows.length ? cadRows.map((r: any) => ({
        styleRef: style.styleNo,
        styleName: style.itemDescription || '',
        part: r.fabricType || 'Body',
        gsmFabricDescription: [r.gsm, r.fabricDescription].filter(Boolean).join(' '),
        composition: '',
        colorCode: r.color || '',
        garmentDescription: style.itemDescription || '',
        bodyFabricQty: '',
        totalKgs: r.requiredKg || '',
        size: '',
        sampleQty: '',
        exFactoryDate: '',
        remarks: '',
      })) : [{ styleRef: style.styleNo, styleName: style.itemDescription || '', part: 'Body + Sleeve', gsmFabricDescription: fabricProfile.fabricDescription || '', composition: '', colorCode: fabricProfile.color || '', garmentDescription: style.itemDescription || '', bodyFabricQty: '', totalKgs: '', size: '', sampleQty: '', exFactoryDate: '', remarks: '' }];
      return {
        ...common,
        sampleType: 'SMS',
        buyerSampleOrders: poRows.length ? poRows.map((p: any) => ({ receivedDate: common.dateOfIssue, orderNo: p.reference || p.poNumber, qty: p.qty })) : [{ receivedDate: '', orderNo: '', qty: '' }],
        receivedBy: '',
        fabricRows: sampleRows,
        sampleTa: ['Knitting','Dyeing','AOP','Cutting','Print','Sewing'].map(activity => ({ activity, start: '', end: '' })),
        preparedBy: merchandiser,
        checkedBy: '',
        authorisedBy: '',
      };
    }

    if (type === 'TNA_PLAN') {
      const planRows = [
        ['Yarn Dyeing (Y/D)','yarnDyeingStart','yarnDyeingEnd'],
        ['Knitting','knittingStart','knittingEnd'],
        ['Dyeing – Finishing','dyeingFinishingStart','dyeingFinishingEnd'],
        ['All Over Print (AOP)','aopStart','aopEnd'],
        ['Trims & Accessories','trimsInhouseDate','trimsInhouseDate'],
        ['Production & Other File Handover','fileHandoverDate','fileHandoverDate'],
        ['PP Meeting','ppMeetingDate','ppMeetingDate'],
        ['Cutting','cuttingStart','cuttingEnd'],
        ['Printing','printingStart','printingEnd'],
        ['Stone Attach','stoneStart','stoneEnd'],
        ['Embroidery/ Sequence','embroideryStart','embroideryEnd'],
        ['Sewing,Ironing, Folding, Packing & Finishing','sewingStartDate','finishingEnd'],
        ['Garment Washing / Dyeing','garmentWashStart','garmentWashEnd'],
        ['Cartoning','cartoningStart','cartoningEnd'],
        ['Pre-final Inspection','preFinalInspection','preFinalInspection'],
        ['Final Inspection','finalInspection','finalInspection'],
        ['Ex-Factory Date','exFactoryDate','exFactoryDate'],
      ].map(([activity,s,e]) => ({ activity, start: ymd(planning[s]), end: ymd(planning[e]), processingDays: '', slackDays: '' }));
      return {
        ...common,
        orderBasis: 'FINISHED_GOODS',
        poReceivedDate: '',
        collNo: style.collection || '',
        printEmb: sm.printEmbDescription || '',
        planRows,
        planningDepartment: '',
        merchandiserSign: merchandiser,
      };
    }

    const widthColMap = new Map<string, any>();
    const widthMeta = (rawWidth:any, fabricType:any) => {
      const width = text(rawWidth).trim(); const rib = /rib/i.test(text(fabricType)); const requirement = rib ? 'Rib Req. (Kgs)' : 'Body Fabric Req. (Kgs)';
      const numeric = Number(width.replace(/[^0-9.]/g,'')); const cm = Number.isFinite(numeric) && numeric>0 ? `${(numeric*2.54).toFixed(2)} cm` : '';
      const key = `${width||'UNSPECIFIED'}|${requirement}`; if(!widthColMap.has(key)) widthColMap.set(key,{key:`W${widthColMap.size+1}`,width,cm,requirement}); return widthColMap.get(key);
    };
    if(cadRows.length) for(const r of cadRows) widthMeta(r.dia, r.fabricType);
    else widthMeta(fabricProfile.widthDia || '', /rib/i.test(text(fabricProfile.fabricDescription))?'Rib':'Body');
    const fabricWidthColumns = Array.from(widthColMap.values());
    const fabricRows = cadRows.length ? cadRows.map((r: any) => { const col=widthMeta(r.dia,r.fabricType); return {
      part: r.fabricType || '', gsmFabricDescription: [r.gsm, r.fabricDescription].filter(Boolean).join(' '), composition: '', colorCode: r.color || '', widthQty: { [col.key]: num(r.requiredKg) || '' }, totalKg: num(r.requiredKg) || ''
    }}) : [{ part: 'Body', gsmFabricDescription: [fabricProfile.gsm, fabricProfile.fabricDescription].filter(Boolean).join(' '), composition: '', colorCode: fabricProfile.color || '', widthQty: { [fabricWidthColumns[0]?.key || 'W1']: '' }, totalKg: num(production.fabricRequired) || '' }];
    // Kg per dozen of a part over the whole order, whatever unit the row was typed in; the colours are not added up.
    const cons = (part: RegExp) => { const kg = cadRows.filter((r: any) => part.test(text(r.fabricType))).reduce((s: number, r: any) => s + num(r.requiredKg), 0); return style.quantity > 0 ? Math.round((kg * 12000) / style.quantity) / 1000 : 0; };
    const allBodyCons = cons(/body/i), neckTapeCons = cons(/neck|tape/i);
    return {
      ...common,
      orderBasis: 'STOCK_FABRIC',
      toDepartment: 'Knitting & Dyeing',
      deliveryClosingDate: ymd(poRows.map((p: any) => p.shipDate).filter(Boolean).sort()[0]),
      poReceivedDate: '',
      collNo: style.collection || '',
      fabricWidthColumns,
      fabricRows,
      consumption: { allBody: allBodyCons || '', neckTape: neckTapeCons || '', neckBinding: '', avgConsumption: allBodyCons || '' },
      preparedBy: merchandiser,
      checkedBy: '',
      authorisedBy: '',
    };
  }
}
