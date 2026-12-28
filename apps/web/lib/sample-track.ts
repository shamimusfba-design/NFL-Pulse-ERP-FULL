/** The days of a sample's steps in the sample room. */
export const TRACK_DATES = ['knit', 'dye', 'pattern', 'fabric', 'trims', 'cut', 'printOut', 'printIn', 'embOut', 'embIn', 'sewStart', 'finish', 'handover'] as const;
export type TrackDate = (typeof TRACK_DATES)[number];
export type Track = Partial<Record<TrackDate | 'printTo' | 'embTo' | 'dhl', string>>;
