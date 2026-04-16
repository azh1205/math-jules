export type Pos = { row: number; col: number };

export type TileKind =
  | 'cross'
  | 'tDown'
  | 'tLeft'
  | 'tUp'
  | 'tRight'
  | 'cornerDL'
  | 'cornerDR'
  | 'cornerUR'
  | 'cornerUL'
  | 'straightLR'
  | 'straightUD'
  | 'grass';

export type HomeSpot = {
  pos: Pos;
  label: string;
  correct: boolean;
};

export type PetAnswer = {
  label: string;
  correct: boolean;
};

export type PetConfig = {
  pos: Pos;
  question: string;
  answers: PetAnswer[];
};

export type LevelQuestion = {
  question: string;
  map?: TileKind[][];
  start?: Pos;
  homes: HomeSpot[];
  pet?: PetConfig;
};

export type LevelConfig = {
  id: number;
  title: string;
  questions: LevelQuestion[];
  // Root level defaults - optional, bisa di-override per question
  map?: TileKind[][];
  start?: Pos;
  pet?: PetConfig;
  // Legacy properties for old format
  question?: string;
  homes?: HomeSpot[];
};

// Auto detect all level files in levels folder
declare const require: {
  context(
    path: string,
    deep?: boolean,
    filter?: RegExp
  ): {
    keys: () => string[];
    (id: string): LevelConfig;
  };
};

const levelContext = require.context('./levels', false, /\.json$/);
const RAW_LEVELS = levelContext
  .keys()
  .map((filename: string) => levelContext(filename)) as LevelConfig[];

export const LEVELS: LevelConfig[] =
  [...RAW_LEVELS]
    .sort((a, b) => a.id - b.id);
