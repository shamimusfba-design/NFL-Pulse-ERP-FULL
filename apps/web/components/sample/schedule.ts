export const CATEGORY: Record<string, string> = { SMS: 'SMS', PP: 'PP', OTHERS: 'Others' };
export const STAGES = ['Pattern due', 'Fabric due', 'Trims due', 'Fabric ok', 'Need cut', 'Print / Emb due', 'Print / Emb out', 'Ready for sewing', 'Sewing running', 'Sewing ok', 'Comments due', 'Approved', 'Revised', 'In stock', 'Cancelled'];
export const SAMPLE_TYPES: Record<string, string[]> = { SMS: ['SMS'], PP: ['PP', 'Size set'], OTHERS: ['Development', 'Proto', 'Fit', 'Offer', 'Photo', 'APP', 'Size set'] };

export * from '../../../api/src/samples/schedule.sheet';
