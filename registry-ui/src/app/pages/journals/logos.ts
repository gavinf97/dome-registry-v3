export interface JournalLogo {
  src: string;
  width: number;
  height: number;
}

/** Logos by journal id, each a mark of its journal. A journal without one gets the book icon. */
const LOGOS: Record<string, JournalLogo> = {
  '101596872': { src: 'assets/logos/journals/gigascience.svg', width: 188, height: 60 },
  '101775049': { src: 'assets/logos/journals/gigabyte.png', width: 200, height: 30 },
};

export const journalLogo = (id: string): JournalLogo | undefined => LOGOS[id];
