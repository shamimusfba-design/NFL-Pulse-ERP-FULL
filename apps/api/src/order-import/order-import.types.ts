export type ImportParserFamily = 'BESTSELLER' | 'OVS' | 'UTG';

export type ImportValidationStatus = 'VALIDATED' | 'NEED_REVIEW';

export interface ImportedSizeQty {
  size: string;
  qty: number;
  ean?: string;
}

export interface ImportedColor {
  color: string;
  colorCode?: string;
  totalQty: number;
  sizes: ImportedSizeQty[];
  metadata?: Record<string, unknown>;
}

/** One line of a PO: what goes to one place in one kind of box. The colour × size is the box ratio times the boxes. */
export interface ImportedDelivery {
  lineNo: number;
  destination: string;
  qty: number;
  ccd?: string;
  cancelDate?: string;
  port?: string;
  transport?: string;
  terms?: string;
  pack?: string;
  polybag?: boolean;
  boxes?: number;
  perBox?: number;
  cells?: Array<{ color: string; size: string; qty: number }>;
}
export interface ImportedFabric { part: string; fabric?: string; composition?: string; gsm?: number; note?: string }
/** A label, tag or other trim named in the buyer's sheet. qty only where the sheet gives one. */
export interface ImportedTrim { name: string; ref?: string; supplier?: string; qty?: number; unit?: string }
/** The measurement chart of one garment of the style, in cm. */
export interface ImportedMeasures { garment: string; rows: { point: string; tol?: number; spec: Record<string, number> }[] }
/** What the buyer's sheet says about the garment. Kept as sourceMetadata.sheet of the style. */
export interface StyleSheet {
  gender?: string;
  category?: string;
  /** the sheet says that the style is a set, such as top and shorts */
  set?: true;
  hsCode?: string;
  knit?: string;
  yarnCount?: string;
  certificate?: string;
  description?: string[];
  fabrics?: ImportedFabric[];
  trims?: ImportedTrim[];
  /** fit, neck, wash, shrinkage limit: a name and a value as the buyer writes them */
  details?: { name: string; value: string }[];
  measures?: ImportedMeasures[];
  /** the pcs that the trims quantities are for */
  forQty?: number;
}
/** What the buyer's sheet says about one PO. Kept as sourceMetadata.sheet of the PO. */
export interface PoSheet {
  orderType?: string;
  issuer?: string;
  orderDate?: string;
  changedDate?: string;
  payment?: string;
  polybag?: string;
  /** how much more than the order the buyer takes */
  overShip?: string;
  warehouseDate?: string;
  inStoreDate?: string;
  transport?: string;
  port?: string;
  terms?: string;
  notes?: string;
}

export interface ImportedOrderReference {
  reference: string;
  referenceType: 'PO' | 'CUSTOMER_ORDER' | 'COLLECTION_STYLE' | 'ORDER' | 'MARKET';
  totalQty: number;
  ccd?: string;
  shipmentDate?: string;
  cancelDate?: string;
  destination?: string;
  market?: string;
  colors: ImportedColor[];
  deliveries?: ImportedDelivery[];
  metadata?: Record<string, unknown>;
}

export interface ImportedStyle {
  styleNo: string;
  styleDescription?: string;
  /** the garment, from the file: a data address */
  picture?: string;
  collection?: string;
  season?: string;
  totalQty: number;
  colors: ImportedColor[];
  orderReferences: ImportedOrderReference[];
  metadata?: Record<string, unknown>;
}

export interface ImportValidation {
  status: ImportValidationStatus;
  checks: Array<{
    code: string;
    ok: boolean;
    message: string;
  }>;
}

export interface OrderImportPreview {
  buyerCode?: string;
  parserFamily: ImportParserFamily;
  parserVersion: string;
  sourceFileName: string;
  styles: ImportedStyle[];
  warnings: string[];
  validation: ImportValidation;
  sourceMetadata?: Record<string, unknown>;
}

export interface BuyerPoParser {
  readonly family: ImportParserFamily;
  readonly version: string;
  canParse(text: string): boolean;
  parse(text: string, sourceFileName: string, buyerCode?: string): OrderImportPreview;
}
