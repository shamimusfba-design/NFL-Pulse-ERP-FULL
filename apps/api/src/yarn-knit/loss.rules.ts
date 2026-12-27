import { fabricLoss, Loss, LossSet } from '../fabric-loss';

export type LossLine = { colour: string; fabric: string; part?: string | null; composition?: string | null; countType?: string | null; finishing?: string[] | string | null; finishKg: number };
/** Process loss of every line of a job. The quantity that counts is the colour's in the whole job, body and rib together. */
export const jobLoss = (lines: LossLine[], set: LossSet = {}): Loss[] => lines.map((l) => fabricLoss({
  fabric: l.fabric, composition: l.composition, count: l.countType, part: l.part, colour: l.colour, finishing: l.finishing,
  colourKg: lines.filter((x) => x.colour.trim().toLowerCase() === l.colour.trim().toLowerCase()).reduce((a, x) => a + (Number(x.finishKg) || 0), 0),
}, set));
