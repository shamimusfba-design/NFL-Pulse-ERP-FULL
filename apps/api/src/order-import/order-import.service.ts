import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { BestsellerParser } from './bestseller.parser';
import { OvsParser } from './ovs.parser';
import { UtgParser } from './utg.parser';
import { ExcelCsvParser } from './excel-csv.parser';
import { BuyerPoParser, OrderImportPreview } from './order-import.types';
import { stylePictures } from './pdf-pictures';
import { PdfTextService } from './pdf-text.service';

@Injectable()
export class OrderImportService {
  private readonly parsers: BuyerPoParser[] = [new BestsellerParser(), new OvsParser(), new UtgParser()];
  private readonly excelCsvParser = new ExcelCsvParser();
  constructor(private readonly pdfText: PdfTextService) {}

  async preview(file: { buffer: Buffer; originalname: string }, buyerCode?: string): Promise<OrderImportPreview> {
    if (!file?.buffer?.length) throw new BadRequestException('Order file (PDF, Excel, or CSV) is required');

    const fileName = file.originalname || 'order_file';
    if (/\.(xlsx|xls|csv)$/i.test(fileName)) {
      const preview = this.excelCsvParser.parse(file.buffer, fileName, buyerCode);
      return this.withSourceFingerprint(preview, file.buffer);
    }

    const text = await this.pdfText.extractLayout(file.buffer), parser = this.selectParser(text, buyerCode);
    const preview = parser.parse(text, fileName, buyerCode), pictures = await stylePictures(file.buffer, preview.styles.map((s) => s.styleNo));
    return this.withSourceFingerprint({ ...preview, styles: preview.styles.map((s) => ({ ...s, ...(pictures.has(s.styleNo) ? { picture: pictures.get(s.styleNo) } : {}) })) }, file.buffer);
  }

  private withSourceFingerprint(preview: OrderImportPreview, buffer: Buffer): OrderImportPreview {
    const fileSha256 = createHash('sha256').update(buffer).digest('hex');
    return { ...preview, sourceMetadata: { ...(preview.sourceMetadata || {}), fileSha256 } };
  }

  /** The sheet itself says whose it is; the buyer chosen on the form only helps when it does not. */
  private selectParser(text: string, buyerCode?: string): BuyerPoParser {
    const found = this.parsers.find((p) => p.canParse(text)); if (found) return found;
    const buyer = (buyerCode || '').trim().toUpperCase(), family = /^(ONLY|NAME ?IT)/.test(buyer) ? 'BESTSELLER' : /^OVS/.test(buyer) ? 'OVS' : /^UTG/.test(buyer) ? 'UTG' : '';
    const chosen = this.parsers.find((p) => p.family === family); if (chosen) return chosen;
    throw new BadRequestException('The ERP does not know this PO sheet yet. Read an Excel file, or enter the order by hand.');
  }
}
