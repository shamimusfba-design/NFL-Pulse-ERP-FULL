import { BadRequestException, Injectable } from '@nestjs/common';
import { layoutText } from './pdf-layout';

@Injectable()
export class PdfTextService {
  async extract(buffer: Buffer): Promise<string> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const pdfParse = require('pdf-parse') as (data: Buffer, options?: Record<string, unknown>) => Promise<{ text: string }>;
      const result = await pdfParse(buffer);
      if (!result.text?.trim()) throw new Error('No embedded text found');
      return result.text;
    } catch (error: any) {
      throw new BadRequestException(`PDF text could not be extracted. Scanned/image-only PDFs will require OCR fallback. ${error?.message || ''}`.trim());
    }
  }

  /** The text as it stands on the paper, see layoutText. */
  async extractLayout(buffer: Buffer): Promise<string> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const pdfParse = require('pdf-parse') as (data: Buffer, options?: Record<string, unknown>) => Promise<{ text: string }>;
      const pagerender = async (pageData: any) => {
        const content = await pageData.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false });
        return layoutText(content?.items || []);
      };
      const result = await pdfParse(buffer, { pagerender });
      if (!result.text?.trim()) throw new Error('No embedded text found');
      return result.text;
    } catch (error: any) {
      // Layout extraction is an enhancement, not a reason to make a readable PDF fail.
      return this.extract(buffer);
    }
  }
}
