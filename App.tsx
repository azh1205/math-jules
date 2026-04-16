import { StatusBar } from 'expo-status-bar';
import { PressStart2P_400Regular, useFonts } from '@expo-google-fonts/press-start-2p';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
let ExpoAudio: any = null;
if (Platform.OS !== 'web') {
  try {
    ExpoAudio = require('expo-av').Audio;
  } catch (e) {
    // ignore expo-av tidak tersedia di platform ini
  }
}
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, PanResponder, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LEVELS, type HomeSpot, type LevelConfig, type PetConfig, type Pos, type TileKind } from './levelMap';

type Direction = 'up' | 'down' | 'left' | 'right';
type AtlasCoord = { row: number; col: number };
type Language = 'en' | 'id';

type Screen = 'start' | 'settings' | 'levels' | 'sublevels' | 'game';

type TranslationDictionary = {
  start: {
    title: string;
    hint: string;
    start: string;
    settings: string;
  };
  settings: {
    title: string;
    language: string;
    english: string;
    indonesian: string;
    back: string;
  };
  levels: {
    title: string;
    lockedSuffix: string;
    comingSoon: string;
    back: string;
  };
  game: {
    levelButton: string;
    win: string;
    wrong: string;
    continue: string;
    retry: string;
    chooseLevel: string;
  };
};

type PetChallengePrompt = {
  question: string;
  options: string[];
  correctIndex: number;
};

type CatState = 'none' | 'waiting' | 'challenge' | 'following' | 'failed';

type ScheduledCatMove = {
  direction: Direction;
  runAt: number;
};

const TILE_SIZE = 58;
const PLAYER_FRAMES = 2;
const CAT_FRAMES = 2;
const CAT_SCALE = 0.7;
const CAT_SIZE = TILE_SIZE * CAT_SCALE;
const CAT_OFFSET_X = (TILE_SIZE - CAT_SIZE) / 2;
const CAT_OFFSET_Y = TILE_SIZE - CAT_SIZE;
const MOVE_TILE_STEP = 0.25;
const STEP_MS = 120;
const CAT_FOLLOW_DELAY_MS = 1000;
const SWIPE_MIN_DISTANCE = 20;
const JOYSTICK_SIZE = 132;
const JOYSTICK_KNOB_SIZE = 56;
const JOYSTICK_MAX_OFFSET = (JOYSTICK_SIZE - JOYSTICK_KNOB_SIZE) / 2;
const JOYSTICK_DEADZONE = 14;
const GRID_EPSILON = 0.0001;
const PLAYER_FOOT_OFFSET_Y = -16;
const WALK_PHASES_PER_STEP = 2;
const PIXEL_FONT = 'PressStart2P_400Regular';
const QUESTION_BUBBLE_ESTIMATED_HEIGHT = 32;
const QUESTION_BUBBLE_SAFE_MARGIN = 8;
const QUESTION_BUBBLE_BELOW_OFFSET_Y = 2;
const QUESTION_BUBBLE_HIDE_FROM_LEVEL = 11;
const QUESTION_BUBBLE_MAX_DISTANCE_FROM_START = 1;
const HOME_BUBBLE_ESTIMATED_HEIGHT = 20;
const HOME_BUBBLE_SAFE_MARGIN = 6;
const HOME_BUBBLE_BELOW_OFFSET_Y = 2;
const FIRST_LEVEL_ID = LEVELS[0]?.id ?? 1;
const LAST_LEVEL_ID = LEVELS[LEVELS.length - 1]?.id ?? FIRST_LEVEL_ID;
const STORAGE_KEY_MAX_UNLOCKED_LEVEL = 'math-adv:max-unlocked-level-id';
const STORAGE_KEY_LANGUAGE = 'math-adv:language';
const STORAGE_KEY_LEVEL_PROGRESS = 'math-adv:level-progress';
const HOME_COLORS: Record<string, string> = {
  '0': '#ff5e5e', // Red
  '1': '#5eff5e', // Green
  '2': '#5e5eff', // Blue
  '3': '#ffff5e', // Yellow
  '4': '#ff5eff', // Magenta
  '5': '#5effff', // Cyan
  '6': '#ff8c00', // DarkOrange
  '7': '#8a2be2', // BlueViolet
  '8': '#ffd700', // Gold
  '9': '#00ced1', // DarkCyan
};

const TRANSLATIONS: Record<Language, TranslationDictionary> = {
  en: require('./locales/en.json') as TranslationDictionary,
  id: require('./locales/id.json') as TranslationDictionary,
};

function isLanguage(value: string): value is Language {
  return value === 'en' || value === 'id';
}

function formatTemplate(template: string, replacements: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => replacements[key] ?? '');
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isGridAligned(value: number): boolean {
  return Math.abs(value - Math.round(value)) < GRID_EPSILON;
}

const OPPOSITE: Record<Direction, Direction> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

const DELTA: Record<Direction, { row: number; col: number }> = {
  up: { row: -1, col: 0 },
  down: { row: 1, col: 0 },
  left: { row: 0, col: -1 },
  right: { row: 0, col: 1 },
};

const DIR_TO_CONN: Record<Direction, string> = {
  up: 'U',
  down: 'D',
  left: 'L',
  right: 'R',
};

const PLAYER_SPRITES: Record<Direction, number> = {
  up: require('./sprites/man-top.png'),
  down: require('./sprites/man-bottom.png'),
  left: require('./sprites/man-left.png'),
  right: require('./sprites/man-right.png'),
};

const CAT_SPRITES: Record<Direction, number> = {
  up: require('./sprites/cat-back.png'),
  down: require('./sprites/cat-front.png'),
  left: require('./sprites/cat-left.png'),
  right: require('./sprites/cat-right.png'),
};

const TILE_ATLAS: Record<TileKind, AtlasCoord> = {
  cross: { row: 0, col: 0 },
  tDown: { row: 0, col: 1 },
  tLeft: { row: 0, col: 2 },
  tUp: { row: 1, col: 0 },
  tRight: { row: 1, col: 1 },
  cornerDL: { row: 1, col: 2 },
  cornerDR: { row: 2, col: 0 },
  cornerUR: { row: 2, col: 1 },
  cornerUL: { row: 2, col: 2 },
  straightLR: { row: 3, col: 0 },
  straightUD: { row: 3, col: 1 },
  grass: { row: 3, col: 2 },
};

const TILE_CONNECTIONS: Record<TileKind, string> = {
  cross: 'UDLR',
  tDown: 'DLR',
  tLeft: 'UDR',
  tUp: 'ULR',
  tRight: 'UDL',
  cornerDL: 'DL',
  cornerDR: 'DR',
  cornerUR: 'UR',
  cornerUL: 'UL',
  straightLR: 'LR',
  straightUD: 'UD',
  grass: '',
};

function isSameTile(a: Pos, b: Pos): boolean {
  return Math.round(a.row) === Math.round(b.row) && Math.round(a.col) === Math.round(b.col);
}

function getFacingTowardTarget(from: Pos, target: Pos): Direction | null {
  const rowDiff = target.row - from.row;
  const colDiff = target.col - from.col;
  const absRow = Math.abs(rowDiff);
  const absCol = Math.abs(colDiff);

  if (absRow < GRID_EPSILON && absCol < GRID_EPSILON) {
    return null;
  }

  if (absCol >= absRow) {
    return colDiff >= 0 ? 'right' : 'left';
  }

  return rowDiff >= 0 ? 'down' : 'up';
}

function canMoveOnMapGrid(map: TileKind[][], from: Pos, direction: Direction): boolean {
  const rowCount = map.length;
  const colCount = map[0]?.length ?? 0;
  const next: Pos = {
    row: from.row + DELTA[direction].row,
    col: from.col + DELTA[direction].col,
  };

  if (
    from.row < 0 ||
    from.row >= rowCount ||
    from.col < 0 ||
    from.col >= colCount ||
    next.row < 0 ||
    next.row >= rowCount ||
    next.col < 0 ||
    next.col >= colCount
  ) {
    return false;
  }

  const currentConn = TILE_CONNECTIONS[map[from.row][from.col]];
  if (!currentConn.includes(DIR_TO_CONN[direction])) {
    return false;
  }

  const nextConn = TILE_CONNECTIONS[map[next.row][next.col]];
  return nextConn.includes(DIR_TO_CONN[OPPOSITE[direction]]);
}

function MapTile({ kind }: { kind: TileKind }) {
  const atlas = TILE_ATLAS[kind];

  return (
    <View style={styles.tileBox}>
      <Image
        source={require('./sprites/street3x4.png')}
        style={{
          width: TILE_SIZE * 3,
          height: TILE_SIZE * 4,
          transform: [
            { translateX: -atlas.col * TILE_SIZE },
            { translateY: -atlas.row * TILE_SIZE },
          ],
        }}
        resizeMode="stretch"
      />
    </View>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    PressStart2P_400Regular,
  });
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const [screen, setScreen] = useState<Screen>('start');
  const [currentLevel, setCurrentLevel] = useState<LevelConfig>(LEVELS[0]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [selectedLevelForSublevel, setSelectedLevelForSublevel] = useState<LevelConfig | null>(null);

  // Paling sederhana, tidak ada error
  const currentQuestion = currentLevel.questions[currentQuestionIndex];

  const activeMap = (currentQuestion.map ?? currentLevel.map) ?? [];
  const activeStart = (currentQuestion.start ?? currentLevel.start) ?? { row: 0, col: 0 };
  const [activeHomes, setActiveHomes] = useState<HomeSpot[]>(currentQuestion.homes);
  const [weatherEvent, setWeatherEvent] = useState(false);
  const weatherCooldownRef = useRef(false);

  useEffect(() => {
    setActiveHomes(currentQuestion.homes);
    setWeatherEvent(false);
    weatherCooldownRef.current = false;
  }, [currentQuestion]);
  const activePet = currentQuestion.pet ?? currentLevel.pet;
  const activeQuestion = currentQuestion.question;

  const [playerPos, setPlayerPos] = useState<Pos>(activeStart || { row: 2, col: 2 });

  // Update player posisi ketika ganti soal atau ganti level
  useEffect(() => {
    setPlayerPos(activeStart);
    animPos.setValue({ x: activeStart.col * TILE_SIZE, y: activeStart.row * TILE_SIZE });
  }, [activeStart.col, activeStart.row]);
  const [facing, setFacing] = useState<Direction>('down');
  const [frame, setFrame] = useState(0);
  const [isMoving, setIsMoving] = useState(false);
  const [result, setResult] = useState<'none' | 'win' | 'wrong'>('none');
  const [maxUnlockedLevelId, setMaxUnlockedLevelId] = useState(FIRST_LEVEL_ID);
  const [levelProgress, setLevelProgress] = useState<Record<number, number>>({});
  const [isProgressHydrated, setIsProgressHydrated] = useState(false);
  const [language, setLanguage] = useState<Language>('en');
  const [isLanguageHydrated, setIsLanguageHydrated] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [joystickOffset, setJoystickOffset] = useState({ x: 0, y: 0 });
  const [catPos, setCatPos] = useState<Pos | null>(null);
  const [catState, setCatState] = useState<CatState>('none');
  const [catFacing, setCatFacing] = useState<Direction>('left');
  const [catFrame, setCatFrame] = useState(0);
  const [catChallenge, setCatChallenge] = useState<PetChallengePrompt | null>(null);
  const text = TRANSLATIONS[language];
  const isCatChallengeOpen = catState === 'challenge' && catChallenge !== null;
  const showNextLevelComingSoon = maxUnlockedLevelId >= LAST_LEVEL_ID;
  const nextLevelComingSoonLabel = formatTemplate(text.levels.comingSoon, {
    level: String(LAST_LEVEL_ID + 1),
  });

  const SFX_CLICK = require('./sfx/click.mp3');
  const SFX_CONTINUE = require('./sfx/click.mp3');
  const SFX_CORRECT = require('./sfx/correct2.mp3');
  const SFX_WRONG = require('./sfx/wrong.mp3');
  const webAudioElementCacheRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const webAudioBufferCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const webAudioLoadingRef = useRef<Set<string>>(new Set());
  const webAudioContextRef = useRef<AudioContext | null>(null);
  const webAudioGainRef = useRef<GainNode | null>(null);
  const BASE_SFX_VOLUME = 0.4;

  const resolveWebAudioUrl = (soundFile: any): string | null => {
    if (soundFile === SFX_CLICK) return String(SFX_CLICK);
    if (soundFile === SFX_CONTINUE) return String(SFX_CONTINUE);
    if (soundFile === SFX_CORRECT) return String(SFX_CORRECT);
    if (soundFile === SFX_WRONG) return String(SFX_WRONG);
    return null;
  };

  const getSoundVolume = (soundFile: any): number => {
    void soundFile;
    return BASE_SFX_VOLUME;
  };

  const isIOSWeb = (): boolean => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined') {
      return false;
    }
    const userAgent = navigator.userAgent || '';
    const isIOSDevice = /iPad|iPhone|iPod/.test(userAgent);
    const isIPadOSDesktopMode =
      navigator.platform === 'MacIntel' && (navigator as any).maxTouchPoints > 1;
    return isIOSDevice || isIPadOSDesktopMode;
  };

  const getOrCreateWebAudioElement = (audioUrl: string): HTMLAudioElement | null => {
    const WebAudioCtor = globalThis.Audio;
    if (!WebAudioCtor) {
      return null;
    }

    let audio = webAudioElementCacheRef.current.get(audioUrl);
    if (!audio) {
      audio = new WebAudioCtor(audioUrl);
      audio.preload = 'auto';
      audio.volume = BASE_SFX_VOLUME;
      audio.setAttribute('playsinline', 'true');
      webAudioElementCacheRef.current.set(audioUrl, audio);
    }
    return audio;
  };

  const playViaHtmlAudioElement = (audioUrl: string, volume: number) => {
    const audio = getOrCreateWebAudioElement(audioUrl);
    if (!audio) {
      return;
    }
    audio.currentTime = 0;
    audio.volume = volume;
    audio.play().catch(() => { });
  };

  const ensureWebAudioContext = (): AudioContext | null => {
    if (Platform.OS !== 'web') {
      return null;
    }

    if (webAudioContextRef.current) {
      return webAudioContextRef.current;
    }

    const AudioContextCtor =
      (globalThis as any).AudioContext || (globalThis as any).webkitAudioContext;
    if (!AudioContextCtor) {
      return null;
    }

    const ctx = new AudioContextCtor() as AudioContext;
    const gain = ctx.createGain();
    gain.gain.value = 1;
    gain.connect(ctx.destination);

    webAudioContextRef.current = ctx;
    webAudioGainRef.current = gain;
    return ctx;
  };

  const warmupWebAudioBuffer = async (audioUrl: string) => {
    if (Platform.OS !== 'web') {
      return;
    }

    if (webAudioBufferCacheRef.current.has(audioUrl) || webAudioLoadingRef.current.has(audioUrl)) {
      return;
    }

    const ctx = ensureWebAudioContext();
    if (!ctx) {
      return;
    }

    webAudioLoadingRef.current.add(audioUrl);
    try {
      const response = await fetch(audioUrl);
      const data = await response.arrayBuffer();
      const decodedBuffer = await ctx.decodeAudioData(data.slice(0));
      webAudioBufferCacheRef.current.set(audioUrl, decodedBuffer);
    } catch (e) {
      // ignore
    } finally {
      webAudioLoadingRef.current.delete(audioUrl);
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }

    const WebAudioCtor = globalThis.Audio;
    if (!WebAudioCtor) {
      return;
    }

    const webAudioUrls = [
      String(SFX_CLICK),
      String(SFX_CONTINUE),
      String(SFX_CORRECT),
      String(SFX_WRONG),
    ];

    const cache = webAudioElementCacheRef.current;
    for (const url of webAudioUrls) {
      if (cache.has(url)) {
        continue;
      }
      const audio = getOrCreateWebAudioElement(url);
      if (audio) {
        audio.load();
      }
      void warmupWebAudioBuffer(url);
    }

    return () => {
      cache.forEach((audio) => {
        audio.pause();
        audio.src = '';
      });
      cache.clear();
      webAudioBufferCacheRef.current.clear();
      webAudioLoadingRef.current.clear();
      if (webAudioContextRef.current && webAudioContextRef.current.state !== 'closed') {
        void webAudioContextRef.current.close();
      }
      webAudioContextRef.current = null;
      webAudioGainRef.current = null;
    };
  }, []);

  const playSound = async (soundFile: any) => {
    if (Platform.OS === 'web') {
      try {
        const audioUrl = resolveWebAudioUrl(soundFile);
        if (!audioUrl) {
          return;
        }
        const soundVolume = getSoundVolume(soundFile);

        if (isIOSWeb()) {
          playViaHtmlAudioElement(audioUrl, soundVolume);
          return;
        }

        const ctx = ensureWebAudioContext();
        if (ctx) {
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => { });
          }

          const decodedBuffer = webAudioBufferCacheRef.current.get(audioUrl);
          if (ctx.state === 'running' && decodedBuffer && webAudioGainRef.current) {
            const source = ctx.createBufferSource();
            const perSoundGain = ctx.createGain();
            source.buffer = decodedBuffer;
            perSoundGain.gain.value = soundVolume;
            source.connect(perSoundGain);
            perSoundGain.connect(webAudioGainRef.current);
            source.start(0);
            return;
          }

          void warmupWebAudioBuffer(audioUrl);
        }

        playViaHtmlAudioElement(audioUrl, soundVolume);
      } catch (e) {
        // ignore
      }
      return;
    }

    // Native platform pakai expo-av
    if (!ExpoAudio) {
      return;
    }

    try {
      const { sound } = await ExpoAudio.Sound.createAsync(soundFile);
      await sound.setVolumeAsync(getSoundVolume(soundFile));
      await sound.playAsync();
      setTimeout(() => sound.unloadAsync(), 1000);
    } catch (e) {
      // ignore
    }
  };

  const walkRafRef = useRef<number | null>(null);
  const moveStartMsRef = useRef(0);
  const lastFrameRef = useRef(0);
  const lastMoveDirectionRef = useRef<Direction | null>(null);
  const catWalkRafRef = useRef<number | null>(null);
  const catMoveStartMsRef = useRef(0);
  const catLastFrameRef = useRef(0);
  const catIsMovingRef = useRef(false);
  const catMoveQueueRef = useRef<ScheduledCatMove[]>([]);
  const catFollowTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const catPosRef = useRef<Pos | null>(null);
  const useNativeDriver = Platform.OS !== 'web';
  const shouldSnapCameraToPixel = Platform.OS === 'web';

  const animPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const catAnimPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const cameraPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const [cameraRenderPos, setCameraRenderPos] = useState({ x: 0, y: 0 });

  // Inisialisasi posisi default setelah komponen mount
  useEffect(() => {
    if (LEVELS[0] && LEVELS[0].start) {
      animPos.setValue({
        x: LEVELS[0].start.col * TILE_SIZE,
        y: LEVELS[0].start.row * TILE_SIZE
      })
    }
  }, [])

  const mapRows = activeMap.length;
  const mapCols = activeMap[0]?.length ?? 0;

  const mapSize = useMemo(
    () => ({ width: mapCols * TILE_SIZE, height: mapRows * TILE_SIZE }),
    [mapCols, mapRows, currentQuestionIndex]
  );

  const viewportWidth = useMemo(
    () => Math.min(mapSize.width, Math.max(260, windowWidth - 20)),
    [mapSize.width, windowWidth]
  );

  const viewportHeight = useMemo(() => {
    const preferred = Math.max(220, Math.min(windowHeight * 0.52, 460));
    return Math.min(mapSize.height, preferred);
  }, [mapSize.height, windowHeight]);

  const currentCamera = useMemo(
    () =>
      getCameraForPixel(
        playerPos.col * TILE_SIZE,
        playerPos.row * TILE_SIZE,
        mapSize.width,
        mapSize.height
      ),
    [playerPos.col, playerPos.row, mapSize.width, mapSize.height, viewportWidth, viewportHeight, currentQuestionIndex]
  );

  const showQuestionBubbleBelow = useMemo(() => {
    if (screen !== 'game') {
      return false;
    }

    const playerScreenTop = playerPos.row * TILE_SIZE + PLAYER_FOOT_OFFSET_Y + currentCamera.y;
    const minBubbleSpaceAbove = QUESTION_BUBBLE_ESTIMATED_HEIGHT + QUESTION_BUBBLE_SAFE_MARGIN;

    return playerScreenTop <= minBubbleSpaceAbove;
  }, [
    screen,
    playerPos.col,
    playerPos.row,
    currentCamera.y,
  ]);

  const showPlayerQuestionBubble = useMemo(() => {
    if (currentLevel.id < QUESTION_BUBBLE_HIDE_FROM_LEVEL) {
      return true;
    }

    const distanceFromStart =
      Math.abs(playerPos.row - activeStart.row) +
      Math.abs(playerPos.col - activeStart.col);

    return distanceFromStart <= QUESTION_BUBBLE_MAX_DISTANCE_FROM_START;
  }, [currentLevel.id, activeStart.col, activeStart.row, playerPos.col, playerPos.row]);

  const clearCatFollowTimeout = useCallback(() => {
    if (catFollowTimeoutRef.current !== null) {
      clearTimeout(catFollowTimeoutRef.current);
      catFollowTimeoutRef.current = null;
    }
  }, []);

  const resetCatMotion = useCallback(() => {
    clearCatFollowTimeout();
    if (catWalkRafRef.current !== null) {
      cancelAnimationFrame(catWalkRafRef.current);
      catWalkRafRef.current = null;
    }
    catIsMovingRef.current = false;
    catMoveQueueRef.current = [];
    catLastFrameRef.current = 0;
    setCatFrame(0);
  }, [clearCatFollowTimeout]);

  const createPetChallengePrompt = useCallback((pet: PetConfig): PetChallengePrompt | null => {
    if (!pet.question || pet.answers.length < 2) {
      return null;
    }

    const options = pet.answers.map((answer) => answer.label);
    const correctIndex = pet.answers.findIndex((answer) => answer.correct);
    if (correctIndex < 0) {
      return null;
    }

    return {
      question: pet.question,
      options,
      correctIndex,
    };
  }, []);

  const initializeCatForQuestion = useCallback(
    (map: TileKind[][], pet: PetConfig | null | undefined) => {
      resetCatMotion();

      if (!pet) {
        setCatPos(null);
        setCatState('none');
        setCatChallenge(null);
        return;
      }

      const rowCount = map.length;
      const colCount = map[0]?.length ?? 0;
      const hasValidPosition =
        pet.pos.row >= 0 &&
        pet.pos.row < rowCount &&
        pet.pos.col >= 0 &&
        pet.pos.col < colCount;

      if (!hasValidPosition) {
        setCatPos(null);
        setCatState('none');
        setCatChallenge(null);
        return;
      }

      setCatPos(pet.pos);
      catPosRef.current = pet.pos;
      catAnimPos.setValue({
        x: pet.pos.col * TILE_SIZE,
        y: pet.pos.row * TILE_SIZE,
      });
      setCatFacing('left');
      setCatState('waiting');
      setCatChallenge(null);
    },
    [catAnimPos, resetCatMotion]
  );

  useEffect(() => {
    catPosRef.current = catPos;
    if (catPos && !catIsMovingRef.current) {
      catAnimPos.setValue({
        x: catPos.col * TILE_SIZE,
        y: catPos.row * TILE_SIZE,
      });
    }
  }, [catAnimPos, catPos]);

  useEffect(() => {
    if (!catPos || catState === 'none') {
      return;
    }

    if (catState === 'following') {
      if (catFacing !== facing) {
        setCatFacing(facing);
      }
      return;
    }

    if (catIsMovingRef.current) {
      return;
    }

    const facingTowardPlayer = getFacingTowardTarget(catPos, playerPos);
    if (!facingTowardPlayer) {
      return;
    }

    if (catFacing !== facingTowardPlayer) {
      setCatFacing(facingTowardPlayer);
    }
  }, [catFacing, catPos, catState, facing, playerPos.col, playerPos.row]);

  useEffect(() => {
    initializeCatForQuestion(activeMap, activePet);
  }, [
    activeMap,
    activePet,
    initializeCatForQuestion,
  ]);

  const moveCatStep = useCallback((direction: Direction, onComplete?: () => void) => {
    if (catIsMovingRef.current || !catPosRef.current) {
      onComplete?.();
      return;
    }

    const currentCatPos = catPosRef.current;
    const nextPos: Pos = {
      row: currentCatPos.row + DELTA[direction].row * MOVE_TILE_STEP,
      col: currentCatPos.col + DELTA[direction].col * MOVE_TILE_STEP,
    };

    catIsMovingRef.current = true;
    setCatFacing(direction);
    catMoveStartMsRef.current = Date.now();
    catLastFrameRef.current = 0;

    if (catWalkRafRef.current !== null) {
      cancelAnimationFrame(catWalkRafRef.current);
    }

    const animateCatFrame = () => {
      const elapsed = Date.now() - catMoveStartMsRef.current;
      const progress = Math.min(elapsed / STEP_MS, 1);
      const nextFrame = Math.floor(progress * WALK_PHASES_PER_STEP) % CAT_FRAMES;

      if (nextFrame !== catLastFrameRef.current) {
        catLastFrameRef.current = nextFrame;
        setCatFrame(nextFrame);
      }

      if (progress < 1) {
        catWalkRafRef.current = requestAnimationFrame(animateCatFrame);
      }
    };

    catWalkRafRef.current = requestAnimationFrame(animateCatFrame);

    Animated.timing(catAnimPos, {
      toValue: { x: nextPos.col * TILE_SIZE, y: nextPos.row * TILE_SIZE },
      duration: STEP_MS,
      easing: Easing.linear,
      useNativeDriver,
    }).start(() => {
      if (catWalkRafRef.current !== null) {
        cancelAnimationFrame(catWalkRafRef.current);
        catWalkRafRef.current = null;
      }

      catPosRef.current = nextPos;
      setCatPos(nextPos);
      setCatFrame(0);
      catLastFrameRef.current = 0;
      catIsMovingRef.current = false;

      // Trigger callback immediately to allow zero-gap transitions
      onComplete?.();
    });
  }, [catAnimPos, useNativeDriver]);

  const scheduleNextCatFollowStep = useCallback(() => {
    clearCatFollowTimeout();

    if (screen !== 'game' || catState !== 'following' || result !== 'none' || isCatChallengeOpen) {
      return;
    }

    if (catIsMovingRef.current) {
      // Logic event-driven akan meng-handle callback selesai animasi, 
      // polling ini hanya safety jika ada state yang macet.
      catFollowTimeoutRef.current = setTimeout(() => {
        scheduleNextCatFollowStep();
      }, STEP_MS * 2);
      return;
    }

    // Sisakan 1 langkah supaya jarak kucing selalu 1 tile dari player.
    if (catMoveQueueRef.current.length <= 1) {
      return;
    }

    const nextMove = catMoveQueueRef.current[0];
    if (!nextMove) {
      return;
    }

    const waitMs = Math.max(0, nextMove.runAt - Date.now());
    if (waitMs > 0) {
      catFollowTimeoutRef.current = setTimeout(() => {
        scheduleNextCatFollowStep();
      }, waitMs);
      return;
    }

    // Eksekusi move
    const dueMove = catMoveQueueRef.current.shift();
    if (dueMove) {
      moveCatStep(dueMove.direction, () => {
        // Segera cek move berikutnya setelah step selesai (Zero Gap)
        scheduleNextCatFollowStep();
      });
    }
  }, [catState, clearCatFollowTimeout, isCatChallengeOpen, moveCatStep, result, screen]);

  useEffect(() => {
    scheduleNextCatFollowStep();
    return () => {
      clearCatFollowTimeout();
    };
  }, [clearCatFollowTimeout, scheduleNextCatFollowStep]);

  const answerCatChallenge = (selectedIndex: number) => {
    if (!catChallenge) {
      return;
    }

    if (selectedIndex === catChallenge.correctIndex) {
      // Saat baru mulai follow, posisikan 1 tile di belakang arah terakhir player.
      if (catPosRef.current && lastMoveDirectionRef.current) {
        const lastDirection = lastMoveDirectionRef.current;
        const behindPos: Pos = {
          row: catPosRef.current.row - DELTA[lastDirection].row,
          col: catPosRef.current.col - DELTA[lastDirection].col,
        };
        const isInsideMap =
          behindPos.row >= 0 &&
          behindPos.row < mapRows &&
          behindPos.col >= 0 &&
          behindPos.col < mapCols;

        if (isInsideMap && canMoveOnMapGrid(activeMap, behindPos, lastDirection)) {
          catPosRef.current = behindPos;
          setCatPos(behindPos);
          catAnimPos.setValue({
            x: behindPos.col * TILE_SIZE,
            y: behindPos.row * TILE_SIZE,
          });
        }
      }

      setCatState('following');
      playSound(SFX_CORRECT);
    } else {
      setCatState('failed');
      playSound(SFX_WRONG);
    }
    setCatChallenge(null);
  };

  useEffect(() => {
    let isMounted = true;

    const loadProgress = async () => {
      try {
        const savedLevel = await AsyncStorage.getItem(STORAGE_KEY_MAX_UNLOCKED_LEVEL);
        const savedLevelProgress = await AsyncStorage.getItem(STORAGE_KEY_LEVEL_PROGRESS);

        if (savedLevel) {
          const parsedLevel = Number.parseInt(savedLevel, 10);
          if (!Number.isNaN(parsedLevel) && isMounted) {
            setMaxUnlockedLevelId(clamp(parsedLevel, FIRST_LEVEL_ID, LAST_LEVEL_ID));
          }
        }

        if (savedLevelProgress) {
          try {
            const parsedProgress = JSON.parse(savedLevelProgress) as Record<number, number>;
            if (isMounted) {
              setLevelProgress(parsedProgress);
            }
          } catch {
            // ignore parse error
          }
        }

      } catch (error) {
        console.warn('Failed to load level progress:', error);
      } finally {
        if (isMounted) {
          setIsProgressHydrated(true);
        }
      }
    };

    void loadProgress();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isProgressHydrated) {
      return;
    }

    AsyncStorage.setItem(STORAGE_KEY_MAX_UNLOCKED_LEVEL, String(maxUnlockedLevelId)).catch((error) => {
      console.warn('Failed to save level progress:', error);
    });

    AsyncStorage.setItem(STORAGE_KEY_LEVEL_PROGRESS, JSON.stringify(levelProgress)).catch((error) => {
      console.warn('Failed to save level part progress:', error);
    });
  }, [isProgressHydrated, maxUnlockedLevelId, levelProgress]);

  useEffect(() => {
    let isMounted = true;

    const loadLanguage = async () => {
      try {
        const savedLanguage = await AsyncStorage.getItem(STORAGE_KEY_LANGUAGE);
        if (!savedLanguage || !isLanguage(savedLanguage)) {
          return;
        }

        if (isMounted) {
          setLanguage(savedLanguage);
        }
      } catch (error) {
        console.warn('Failed to load language preference:', error);
      } finally {
        if (isMounted) {
          setIsLanguageHydrated(true);
        }
      }
    };

    void loadLanguage();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isLanguageHydrated) {
      return;
    }

    AsyncStorage.setItem(STORAGE_KEY_LANGUAGE, language).catch((error) => {
      console.warn('Failed to save language preference:', error);
    });
  }, [isLanguageHydrated, language]);

  function getCameraForPixel(x: number, y: number, mapWidth: number, mapHeight: number) {
    const targetX = viewportWidth / 2 - (x + TILE_SIZE / 2);
    const targetY = viewportHeight / 2 - (y + TILE_SIZE / 2);
    const minX = Math.min(0, viewportWidth - mapWidth);
    const minY = Math.min(0, viewportHeight - mapHeight);

    return {
      x: clamp(targetX, minX, 0),
      y: clamp(targetY, minY, 0),
    };
  }

  useEffect(() => {
    if (!shouldSnapCameraToPixel) {
      return;
    }

    const updateRoundedCamera = ({ x, y }: { x: number; y: number }) => {
      const roundedX = Math.round(x);
      const roundedY = Math.round(y);

      setCameraRenderPos((prev) => {
        if (prev.x === roundedX && prev.y === roundedY) {
          return prev;
        }
        return { x: roundedX, y: roundedY };
      });
    };

    updateRoundedCamera((cameraPos as any).__getValue());
    const listenerId = cameraPos.addListener(updateRoundedCamera);

    return () => {
      cameraPos.removeListener(listenerId);
    };
  }, [cameraPos, shouldSnapCameraToPixel]);

  useEffect(() => {
    return () => {
      if (walkRafRef.current !== null) {
        cancelAnimationFrame(walkRafRef.current);
      }
      if (catWalkRafRef.current !== null) {
        cancelAnimationFrame(catWalkRafRef.current);
      }
      clearCatFollowTimeout();
    };
  }, [clearCatFollowTimeout]);

  useEffect(() => {
    if (screen !== 'game') {
      return;
    }

    const nextCamera = getCameraForPixel(
      playerPos.col * TILE_SIZE,
      playerPos.row * TILE_SIZE,
      mapSize.width,
      mapSize.height
    );
    cameraPos.setValue(nextCamera);
  }, [screen, playerPos.col, playerPos.row, viewportWidth, viewportHeight, mapSize.width, mapSize.height]);

  const isInside = (pos: Pos): boolean => {
    return pos.row >= 0 && pos.row < mapRows && pos.col >= 0 && pos.col < mapCols;
  };

  const tileKindAt = (pos: Pos): TileKind => {
    return activeMap[pos.row][pos.col];
  };

  const homeAt = (pos: Pos): HomeSpot | undefined => {
    return activeHomes.find((home) => home.pos.row === pos.row && home.pos.col === pos.col);
  };

  const canMove = (from: Pos, direction: Direction): boolean => {
    const wantsHorizontalMove = direction === 'left' || direction === 'right';
    if (wantsHorizontalMove && !isGridAligned(from.row)) {
      return false;
    }

    const wantsVerticalMove = direction === 'up' || direction === 'down';
    if (wantsVerticalMove && !isGridAligned(from.col)) {
      return false;
    }

    const currentTilePos: Pos =
      direction === 'up'
        ? { row: Math.ceil(from.row - GRID_EPSILON), col: Math.round(from.col) }
        : direction === 'down'
          ? { row: Math.floor(from.row + GRID_EPSILON), col: Math.round(from.col) }
          : direction === 'left'
            ? { row: Math.round(from.row), col: Math.ceil(from.col - GRID_EPSILON) }
            : { row: Math.round(from.row), col: Math.floor(from.col + GRID_EPSILON) };

    if (!isInside(currentTilePos)) {
      return false;
    }

    const currentTile = tileKindAt(currentTilePos);
    const currentConn = TILE_CONNECTIONS[currentTile];
    const needCurrent = DIR_TO_CONN[direction];

    if (!currentConn.includes(needCurrent)) {
      return false;
    }

    const nextTilePos: Pos = {
      row: currentTilePos.row + DELTA[direction].row,
      col: currentTilePos.col + DELTA[direction].col,
    };

    if (!isInside(nextTilePos)) {
      return false;
    }

    const nextTile = tileKindAt(nextTilePos);
    const nextConn = TILE_CONNECTIONS[nextTile];
    const needNext = DIR_TO_CONN[OPPOSITE[direction]];

    return nextConn.includes(needNext);
  };

  const setJoystickOffsetFromRaw = useCallback((rawX: number, rawY: number) => {
    const distance = Math.hypot(rawX, rawY);
    if (distance > JOYSTICK_MAX_OFFSET && distance > 0) {
      const ratio = JOYSTICK_MAX_OFFSET / distance;
      rawX *= ratio;
      rawY *= ratio;
    }
    setJoystickOffset({ x: rawX, y: rawY });
  }, []);

  const resetJoystick = useCallback(() => {
    setJoystickOffset({ x: 0, y: 0 });
  }, []);

  const getJoystickDirection = useCallback((offsetX: number, offsetY: number): Direction | null => {
    const absX = Math.abs(offsetX);
    const absY = Math.abs(offsetY);

    if (Math.max(absX, absY) < JOYSTICK_DEADZONE) {
      return null;
    }

    if (absX > absY) {
      return offsetX > 0 ? 'right' : 'left';
    }

    return offsetY > 0 ? 'down' : 'up';
  }, []);

  const joystickResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const rawX = evt.nativeEvent.locationX - JOYSTICK_SIZE / 2;
          const rawY = evt.nativeEvent.locationY - JOYSTICK_SIZE / 2;
          setJoystickOffsetFromRaw(rawX, rawY);
        },
        onPanResponderMove: (evt) => {
          const rawX = evt.nativeEvent.locationX - JOYSTICK_SIZE / 2;
          const rawY = evt.nativeEvent.locationY - JOYSTICK_SIZE / 2;
          setJoystickOffsetFromRaw(rawX, rawY);
        },
        onPanResponderRelease: resetJoystick,
        onPanResponderTerminate: resetJoystick,
      }),
    [resetJoystick, setJoystickOffsetFromRaw]
  );

  const openSublevels = (level: LevelConfig) => {
    if (level.id > maxUnlockedLevelId) {
      return;
    }
    setSelectedLevelForSublevel(level);
    setScreen('sublevels');
  };

  const startLevelAtQuestion = (level: LevelConfig, questionIndex: number) => {
    const question = level.questions[questionIndex];
    const startPos = (question.start ?? level.start) ?? { row: 0, col: 0 };
    const startMap = (question.map ?? level.map) ?? [];

    const mapWidth = (startMap[0]?.length ?? 0) * TILE_SIZE;
    const mapHeight = startMap.length * TILE_SIZE;
    const startX = startPos.col * TILE_SIZE;
    const startY = startPos.row * TILE_SIZE;
    const startCamera = getCameraForPixel(startX, startY, mapWidth, mapHeight);

    setCurrentLevel(level);
    setCurrentQuestionIndex(questionIndex);
    setScreen('game');
    setResult('none');
    setFacing('down');
    setFrame(0);
    setIsMoving(false);
    setPlayerPos(startPos);
    animPos.setValue({ x: startX, y: startY });
    cameraPos.setValue(startCamera);
    initializeCatForQuestion(startMap, question.pet ?? level.pet);
  };

  const startLevel = (level: LevelConfig) => {
    startLevelAtQuestion(level, 0);
  };

  const goLevelSelect = () => {
    setScreen('levels');
    setResult('none');
    setIsMoving(false);
  };

  const retryCurrentQuestion = () => {
    // Hanya reset soal yang sekarang, tidak pindah ke awal level
    const currentQuestion = currentLevel.questions[currentQuestionIndex];

    const newStart = (currentQuestion.start ?? currentLevel.start) ?? { row: 0, col: 0 };
    const newMap = (currentQuestion.map ?? currentLevel.map) ?? [];

    const mapWidth = (newMap[0]?.length ?? 0) * TILE_SIZE;
    const mapHeight = newMap.length * TILE_SIZE;
    const startX = newStart.col * TILE_SIZE;
    const startY = newStart.row * TILE_SIZE;
    const startCamera = getCameraForPixel(startX, startY, mapWidth, mapHeight);

    setResult('none');
    setFacing('down');
    setFrame(0);
    setIsMoving(false);
    setPlayerPos(newStart);
    animPos.setValue({ x: startX, y: startY });
    cameraPos.setValue(startCamera);
    initializeCatForQuestion(newMap, currentQuestion.pet ?? currentLevel.pet);
  };

  const goNextLevel = () => {
    // Check jika masih ada soal selanjutnya di level yang sama
    if (currentQuestionIndex < currentLevel.questions.length - 1) {
      // Next question di level yang sama
      const nextIndex = currentQuestionIndex + 1;
      const nextQuestion = currentLevel.questions[nextIndex];

      const newStart = (nextQuestion.start ?? currentLevel.start) ?? { row: 0, col: 0 };
      const newMap = (nextQuestion.map ?? currentLevel.map) ?? [];

      const mapWidth = (newMap[0]?.length ?? 0) * TILE_SIZE;
      const mapHeight = newMap.length * TILE_SIZE;
      const startX = newStart.col * TILE_SIZE;
      const startY = newStart.row * TILE_SIZE;
      const startCamera = getCameraForPixel(startX, startY, mapWidth, mapHeight);

      setCurrentQuestionIndex(nextIndex);
      setResult('none');
      setFacing('down');
      setFrame(0);
      setIsMoving(false);
      setPlayerPos(newStart);
      animPos.setValue({ x: startX, y: startY });
      cameraPos.setValue(startCamera);
      initializeCatForQuestion(newMap, nextQuestion.pet ?? currentLevel.pet);

      return;
    }

    // Semua soal sudah selesai, lanjut ke level berikutnya
    const next = LEVELS.find((lvl) => lvl.id === currentLevel.id + 1);
    if (next) {
      startLevel(next);
      return;
    }

    goLevelSelect();
  };

  const step = (direction: Direction, onComplete?: () => void) => {
    if (screen !== 'game' || isMoving || result !== 'none' || isCatChallengeOpen) {
      onComplete?.();
      return;
    }

    setFacing(direction);

    if (!canMove(playerPos, direction)) {
      setFrame(0);
      onComplete?.();
      return;
    }

    lastMoveDirectionRef.current = direction;

    if (catState === 'following') {
      catMoveQueueRef.current.push({
        direction,
        runAt: Date.now() + CAT_FOLLOW_DELAY_MS,
      });
      scheduleNextCatFollowStep();
    }

    const nextPos: Pos = {
      row: playerPos.row + DELTA[direction].row * MOVE_TILE_STEP,
      col: playerPos.col + DELTA[direction].col * MOVE_TILE_STEP,
    };
    const nextCamera = getCameraForPixel(
      nextPos.col * TILE_SIZE,
      nextPos.row * TILE_SIZE,
      mapSize.width,
      mapSize.height
    );

    setIsMoving(true);
    moveStartMsRef.current = Date.now();
    lastFrameRef.current = 0;

    if (walkRafRef.current !== null) {
      cancelAnimationFrame(walkRafRef.current);
    }

    const animateWalkFrame = () => {
      const elapsed = Date.now() - moveStartMsRef.current;
      const progress = Math.min(elapsed / STEP_MS, 1);
      const nextFrame = Math.floor(progress * WALK_PHASES_PER_STEP) % PLAYER_FRAMES;

      if (nextFrame !== lastFrameRef.current) {
        lastFrameRef.current = nextFrame;
        setFrame(nextFrame);
      }

      if (progress < 1) {
        walkRafRef.current = requestAnimationFrame(animateWalkFrame);
      }
    };

    walkRafRef.current = requestAnimationFrame(animateWalkFrame);

    Animated.parallel([
      Animated.timing(animPos, {
        toValue: { x: nextPos.col * TILE_SIZE, y: nextPos.row * TILE_SIZE },
        duration: STEP_MS,
        easing: Easing.linear,
        useNativeDriver,
      }),
      Animated.timing(cameraPos, {
        toValue: nextCamera,
        duration: STEP_MS,
        easing: Easing.linear,
        useNativeDriver,
      }),
    ]).start(() => {
      if (walkRafRef.current !== null) {
        cancelAnimationFrame(walkRafRef.current);
        walkRafRef.current = null;
      }

      setPlayerPos(nextPos);
      setFrame(0);
      setIsMoving(false);
      lastFrameRef.current = 0;

      // Weather swap logic
      const subId = currentQuestionIndex + 1;
      if (currentLevel.id === 1 && subId >= 61 && !weatherCooldownRef.current) {
        const nearHome = activeHomes.some(h => {
          const dist = Math.abs(h.pos.row - nextPos.row) + Math.abs(h.pos.col - nextPos.col);
          return dist <= 2;
        });

        if (nearHome && Math.random() < 0.3) {
          weatherCooldownRef.current = true;
          setWeatherEvent(true);
          setTimeout(() => setWeatherEvent(false), 2000);

          setActiveHomes(prev => {
            const labels = prev.map(h => h.label).sort(() => Math.random() - 0.5);
            return prev.map((h, i) => ({ ...h, label: labels[i] }));
          });
        }
      }

      // Segera panggil onComplete jika ada, supaya gerakan smooth (Zero Gap)
      onComplete?.();

      if (!isGridAligned(nextPos.row) || !isGridAligned(nextPos.col)) {
        return;
      }

      const alignedPos: Pos = {
        row: Math.round(nextPos.row),
        col: Math.round(nextPos.col),
      };

      if (catState === 'waiting' && catPosRef.current && isSameTile(catPosRef.current, alignedPos)) {
        const petChallenge = activePet ? createPetChallengePrompt(activePet) : null;
        if (!petChallenge) {
          setCatState('failed');
          playSound(SFX_WRONG);
          return;
        }

        setCatState('challenge');
        setCatChallenge(petChallenge);
        return;
      }

      const home = homeAt(alignedPos);
      if (home) {
        if (home.correct) {
          setResult('win');
          playSound(SFX_CORRECT);

          // Update progress part di level ini
          setLevelProgress((prev) => {
            const newProgress = {
              ...prev,
              [currentLevel.id]: Math.max(prev[currentLevel.id] ?? 0, currentQuestionIndex + 1)
            };

            // Baru buka level berikutnya JIKA SEMUA part di level ini sudah selesai
            const totalPartsThisLevel = currentLevel.questions.length;
            const completedParts = newProgress[currentLevel.id] ?? 0;

            if (completedParts >= totalPartsThisLevel) {
              setMaxUnlockedLevelId((prevMax) => Math.max(prevMax, Math.min(LAST_LEVEL_ID, currentLevel.id + 1)));
            }

            return newProgress;
          });
        } else {
          setResult('wrong');
          playSound(SFX_WRONG);
        }
      }
    });
  };

  useEffect(() => {
    if (screen !== 'game' || isMoving || result !== 'none' || isCatChallengeOpen) {
      return;
    }

    const direction = getJoystickDirection(joystickOffset.x, joystickOffset.y);
    if (!direction) {
      return;
    }

    const performStep = (dir: Direction) => {
      step(dir, () => {
        // Cek input lagi setelah step selesai untuk continuous movement
        // Kita tidak panggil performStep langsung di sini supaya tidak infinite loop jika macet,
        // tapi isMoving akan berubah menjadi false yang memicu useEffect ini kembali.
      });
    };

    if (canMove(playerPos, direction)) {
      performStep(direction);
      return;
    }

    const fallbackDirection = lastMoveDirectionRef.current;
    if (fallbackDirection && canMove(playerPos, fallbackDirection)) {
      performStep(fallbackDirection);
    }
  }, [canMove, getJoystickDirection, isCatChallengeOpen, isMoving, joystickOffset.x, joystickOffset.y, playerPos, result, screen, step]);

  useEffect(() => {
    if (screen === 'game' && result === 'none' && !isCatChallengeOpen) {
      return;
    }

    lastMoveDirectionRef.current = null;
    resetJoystick();
  }, [isCatChallengeOpen, resetJoystick, result, screen]);

  const handleSwipe = useCallback(
    (dx: number, dy: number) => {
      if (screen !== 'game' || isMoving || result !== 'none' || isCatChallengeOpen) {
        return;
      }

      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (Math.max(absX, absY) < SWIPE_MIN_DISTANCE) {
        return;
      }

      if (absX > absY) {
        step(dx > 0 ? 'right' : 'left');
        return;
      }

      step(dy > 0 ? 'down' : 'up');
    },
    [isCatChallengeOpen, isMoving, result, screen, step]
  );

  const swipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gestureState) => {
          return Math.abs(gestureState.dx) > 6 || Math.abs(gestureState.dy) > 6;
        },
        onPanResponderRelease: (_evt, gestureState) => {
          handleSwipe(gestureState.dx, gestureState.dy);
        },
      }),
    [handleSwipe]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || screen !== 'game') {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (isMoving || result !== 'none' || isCatChallengeOpen) return;

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        step('up');
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        step('down');
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        step('left');
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        step('right');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, isMoving, playerPos, result]);

  if (!fontsLoaded) {
    return <SafeAreaView style={styles.safeArea} />;
  }

  if (screen === 'start') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="light" />
        <View style={styles.menuWrap}>
          <Text style={styles.bigTitle}>{text.start.title}</Text>
          <Text style={styles.menuHint}>{text.start.hint}</Text>
          <Pressable style={styles.menuBtn} onPress={() => { playSound(SFX_CLICK); setScreen('levels'); }}>
            <Text style={styles.menuBtnText}>{text.start.start}</Text>
          </Pressable>
          <Pressable style={styles.menuBtnAlt} onPress={() => { playSound(SFX_CLICK); setScreen('settings'); }}>
            <Text style={styles.menuBtnAltText}>{text.start.settings}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const resetAllData = () => {
    setMaxUnlockedLevelId(FIRST_LEVEL_ID);
    setLevelProgress({});
    setShowResetConfirm(false);
    setScreen('start');
  };

  if (screen === 'settings') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="light" />
        <View style={styles.menuWrap}>
          <Text style={styles.bigTitle}>{text.settings.title}</Text>
          <Text style={styles.menuHint}>{text.settings.language}</Text>
          <View style={styles.languageRow}>
            <Pressable
              style={[styles.langBtn, language === 'en' && styles.langBtnActive]}
              onPress={() => {
                playSound(SFX_CLICK);
                setLanguage('en');
              }}
            >
              <Text style={[styles.langBtnText, language === 'en' && styles.langBtnTextActive]}>
                {text.settings.english}
              </Text>
            </Pressable>
            <Pressable
              style={[styles.langBtn, language === 'id' && styles.langBtnActive]}
              onPress={() => {
                playSound(SFX_CLICK);
                setLanguage('id');
              }}
            >
              <Text style={[styles.langBtnText, language === 'id' && styles.langBtnTextActive]}>
                {text.settings.indonesian}
              </Text>
            </Pressable>
          </View>

          <View style={{ height: 24 }} />

          <Pressable style={styles.menuBtnDanger} onPress={() => { playSound(SFX_CLICK); setShowResetConfirm(true); }}>
            <Text style={styles.menuBtnDangerText}>Reset Data Game</Text>
          </Pressable>

          <Pressable style={styles.menuBtnAlt} onPress={() => { playSound(SFX_CLICK); setScreen('start'); }}>
            <Text style={styles.menuBtnAltText}>{text.settings.back}</Text>
          </Pressable>
        </View>

        {showResetConfirm && (
          <View style={styles.confirmOverlay}>
            <View style={styles.confirmBox}>
              <Text style={styles.confirmTitle}>Reset Semua Data?</Text>
              <Text style={styles.confirmText}>Semua progress game akan terhapus permanen dan tidak bisa dikembalikan.</Text>
              <View style={styles.confirmButtons}>
                <Pressable style={styles.menuBtnDanger} onPress={() => { playSound(SFX_CLICK); resetAllData(); }}>
                  <Text style={styles.menuBtnDangerText}>Ya, Hapus</Text>
                </Pressable>
                <Pressable style={styles.menuBtnAlt} onPress={() => { playSound(SFX_CLICK); setShowResetConfirm(false); }}>
                  <Text style={styles.menuBtnAltText}>Batal</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </SafeAreaView>
    );
  }

  if (screen === 'levels') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="light" />
        <View style={styles.levelsWrap}>
          <Text style={styles.bigTitle}>{text.levels.title}</Text>
          <ScrollView style={styles.levelsScroll} contentContainerStyle={styles.levelsScrollContent}>
            {LEVELS.map((level) => {
              const isUnlocked = level.id <= maxUnlockedLevelId;

              return (
                <Pressable
                  key={level.id}
                  style={[styles.menuBtn, !isUnlocked && styles.menuBtnLocked]}
                  onPress={() => {
                    playSound(SFX_CLICK);
                    openSublevels(level);
                  }}
                  disabled={!isUnlocked}
                >
                  <Text style={[styles.menuBtnText, !isUnlocked && styles.menuBtnTextLocked]}>
                    {level.title}
                    {!isUnlocked ? text.levels.lockedSuffix : ''}
                  </Text>
                </Pressable>
              );
            })}
            {showNextLevelComingSoon && (
              <View style={[styles.menuBtn, styles.menuBtnLocked]} pointerEvents="none">
                <Text style={[styles.menuBtnText, styles.menuBtnTextLocked]}>{nextLevelComingSoonLabel}</Text>
              </View>
            )}
          </ScrollView>
          <Pressable style={styles.menuBtnAlt} onPress={() => { playSound(SFX_CLICK); setScreen('start'); }}>
            <Text style={styles.menuBtnAltText}>{text.levels.back}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (screen === 'sublevels' && selectedLevelForSublevel) {
    const totalParts = selectedLevelForSublevel.questions.length;
    const unlockedPartIndex = levelProgress[selectedLevelForSublevel.id] ?? 0;

    // Buat chunk menjadi 4 kolom per baris
    const rows: number[][] = [];
    for (let i = 0; i < totalParts; i += 4) {
      rows.push(Array.from({ length: Math.min(4, totalParts - i) }, (_, j) => i + j));
    }

    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="light" />
        <View style={styles.levelsWrap}>
          <Text style={styles.bigTitle}>{selectedLevelForSublevel.title}</Text>
          <View style={styles.sublevelGrid}>
            {rows.map((row, rowIndex) => (
              <View key={rowIndex} style={styles.sublevelRow}>
                {row.map((questionIndex) => (
                  <Pressable
                    key={questionIndex}
                    style={[
                      styles.sublevelBtn,
                      questionIndex > unlockedPartIndex && styles.sublevelBtnLocked
                    ]}
                    onPress={() => {
                      playSound(SFX_CLICK);
                      startLevelAtQuestion(selectedLevelForSublevel, questionIndex);
                    }}
                    disabled={questionIndex > unlockedPartIndex}
                  >
                    <Text style={[
                      styles.sublevelBtnText,
                      questionIndex > unlockedPartIndex && styles.sublevelBtnTextLocked
                    ]}>{questionIndex + 1}</Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
          <Pressable style={styles.menuBtnAlt} onPress={() => { playSound(SFX_CLICK); setScreen('levels'); }}>
            <Text style={styles.menuBtnAltText}>Kembali</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View style={styles.root}>
        <View style={styles.topBar}>
          <Text selectable={false} style={styles.title}>
            {currentLevel.title}
            {' • '}
            {currentQuestionIndex + 1} / {currentLevel.questions.length}
          </Text>
          <Pressable style={styles.smallBtn} onPress={() => { playSound(SFX_CLICK); goLevelSelect(); }}>
            <Text selectable={false} style={styles.smallBtnText}>{text.game.levelButton}</Text>
          </Pressable>
        </View>

        <View
          style={[styles.gameViewport, { width: viewportWidth, height: viewportHeight }]}
          {...swipeResponder.panHandlers}
        >
          <Animated.View
            style={[
              styles.world,
              {
                width: mapSize.width,
                height: mapSize.height,
                transform: shouldSnapCameraToPixel
                  ? [{ translateX: cameraRenderPos.x }, { translateY: cameraRenderPos.y }]
                  : [{ translateX: cameraPos.x }, { translateY: cameraPos.y }],
              },
            ]}
          >
            {activeMap.map((row, rowIndex) => (
              <View key={`row-${rowIndex}`} style={styles.row}>
                {row.map((kind, colIndex) => (
                  <MapTile key={`${rowIndex}-${colIndex}`} kind={kind} />
                ))}
              </View>
            ))}

            {activeHomes.map((home) => (
              (() => {
                const homeScreenTop = home.pos.row * TILE_SIZE + PLAYER_FOOT_OFFSET_Y + currentCamera.y;
                const showHomeBubbleBelow = homeScreenTop <= HOME_BUBBLE_ESTIMATED_HEIGHT + HOME_BUBBLE_SAFE_MARGIN;

                return (
                  <View
                    key={`${home.pos.row}-${home.pos.col}`}
                    pointerEvents="none"
                    style={[
                      styles.homeMarker,
                      {
                        width: TILE_SIZE,
                        height: TILE_SIZE,
                        left: home.pos.col * TILE_SIZE,
                        top: home.pos.row * TILE_SIZE + PLAYER_FOOT_OFFSET_Y,
                      },
                    ]}
                  >
                    <Image
                      source={require('./sprites/home.png')}
                      style={[
                        styles.homeSprite,
                        { tintColor: HOME_COLORS[home.label[home.label.length - 1]] || '#ffffff' }
                      ]}
                      resizeMode="contain"
                    />
                    <View
                      style={[
                        styles.homeBubble,
                        showHomeBubbleBelow ? styles.homeBubbleBelow : styles.homeBubbleAbove,
                      ]}
                    >
                      <Text selectable={false} style={styles.homeBubbleText}>{home.label}</Text>
                    </View>
                  </View>
                );
              })()
            ))}

            {catPos && catState !== 'none' && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.cat,
                  {
                    width: CAT_SIZE,
                    height: CAT_SIZE,
                    transform: [
                      { translateX: catAnimPos.x },
                      { translateY: catAnimPos.y },
                      { translateX: CAT_OFFSET_X },
                      { translateY: PLAYER_FOOT_OFFSET_Y + CAT_OFFSET_Y },
                    ],
                  },
                ]}
              >
                <Animated.View
                  style={{
                    width: CAT_SIZE * CAT_FRAMES,
                    height: CAT_SIZE,
                    transform: [{ translateX: -catFrame * CAT_SIZE }],
                  }}
                >
                  <Image
                    source={CAT_SPRITES[catFacing]}
                    style={{ width: CAT_SIZE * CAT_FRAMES, height: CAT_SIZE }}
                    resizeMode="stretch"
                  />
                </Animated.View>
              </Animated.View>
            )}

            {showPlayerQuestionBubble && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.questionFollower,
                  {
                    left: animPos.x,
                    top: animPos.y,
                    transform: [{ translateY: PLAYER_FOOT_OFFSET_Y }],
                  },
                ]}
              >
                <View
                  style={[
                    styles.playerBubble,
                    showQuestionBubbleBelow ? styles.playerBubbleBelow : styles.playerBubbleAbove,
                  ]}
                >
                  <Text selectable={false} numberOfLines={1} style={styles.playerBubbleText}>
                    {activeQuestion}
                  </Text>
                </View>
              </Animated.View>
            )}

            <Animated.View
              style={[
                styles.player,
                {
                  width: TILE_SIZE,
                  height: TILE_SIZE,
                  transform: [
                    { translateX: animPos.x },
                    { translateY: animPos.y },
                    { translateY: PLAYER_FOOT_OFFSET_Y },
                  ],
                },
              ]}
            >
              <Animated.View
                style={{
                  width: TILE_SIZE * PLAYER_FRAMES,
                  height: TILE_SIZE,
                  transform: [{ translateX: -frame * TILE_SIZE }],
                }}
              >
                <Image
                  source={PLAYER_SPRITES[facing]}
                  style={{ width: TILE_SIZE * PLAYER_FRAMES, height: TILE_SIZE }}
                  resizeMode="stretch"
                />
              </Animated.View>
            </Animated.View>
          </Animated.View>

          {isCatChallengeOpen && catChallenge && (
            <View style={styles.catChallengeOverlay}>
              <Text selectable={false} style={styles.catChallengeTitle}>
                {language === 'id' ? 'Tebak-tebakan Kucing' : 'Cat Riddle'}
              </Text>
              <Text selectable={false} style={styles.catChallengeQuestion}>{catChallenge.question}</Text>
              <View style={styles.catChallengeOptions}>
                {catChallenge.options.map((option, optionIndex) => (
                  <Pressable
                    key={`${option}-${optionIndex}`}
                    style={styles.catChallengeBtn}
                    onPress={() => {
                      answerCatChallenge(optionIndex);
                    }}
                  >
                    <Text selectable={false} style={styles.catChallengeBtnText}>{option}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          {result !== 'none' && (
            <View style={[
              styles.resultOverlay,
              result === 'wrong' && styles.resultOverlayWrong
            ]}>
              <Text selectable={false} style={styles.resultTitle}>{result === 'win' ? text.game.win : text.game.wrong}</Text>
              <View style={styles.resultRow}>
                {result === 'win' ? (
                  <Pressable style={styles.menuBtn} onPress={() => { playSound(SFX_CONTINUE); goNextLevel(); }}>
                    <Text selectable={false} style={styles.menuBtnText}>{text.game.continue}</Text>
                  </Pressable>
                ) : (
                  <Pressable style={styles.menuBtnWrong} onPress={() => { playSound(SFX_CONTINUE); retryCurrentQuestion(); }}>
                    <Text selectable={false} style={styles.menuBtnText}>{text.game.retry}</Text>
                  </Pressable>
                )}
                <Pressable style={styles.menuBtnAlt} onPress={() => { playSound(SFX_CLICK); goLevelSelect(); }}>
                  <Text selectable={false} style={styles.menuBtnAltText}>{text.game.chooseLevel}</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>

        <View style={styles.controller}>
          {weatherEvent && (
            <View style={styles.weatherAlert}>
              <Text style={styles.weatherAlertText}>🌪️ WEATHER SWAP! 🌪️</Text>
            </View>
          )}
          <View style={styles.joystickWrap}>
            <View style={styles.joystickBase} {...joystickResponder.panHandlers}>
              <View pointerEvents="none" style={styles.joystickRing} />
              <View
                pointerEvents="none"
                style={[
                  styles.joystickKnob,
                  {
                    transform: [
                      { translateX: joystickOffset.x },
                      { translateY: joystickOffset.y },
                    ],
                  },
                ]}
              />
            </View>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#10181a',
  },
  menuWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 16,
  },
  levelsWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  levelsScroll: {
    width: '100%',
    maxWidth: 340,
    flexGrow: 0,
    maxHeight: '70%',
  },
  levelsScrollContent: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  bigTitle: {
    color: '#f9f0d9',
    fontFamily: PIXEL_FONT,
    fontSize: 20,
    textAlign: 'center',
    lineHeight: 28,
  },
  menuHint: {
    color: '#c8efe6',
    fontFamily: PIXEL_FONT,
    fontSize: 10,
    textAlign: 'center',
    lineHeight: 16,
  },
  menuBtn: {
    backgroundColor: '#3a9e7d',
    borderWidth: 2,
    borderColor: '#dcfff4',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    minWidth: 160,
    alignItems: 'center',
  },
  menuBtnLocked: {
    backgroundColor: '#2e3133',
    borderColor: '#6e7478',
  },
  menuBtnSelected: {
    backgroundColor: '#4bb78f',
    borderColor: '#f0fff9',
  },
  menuBtnText: {
    color: '#f4fff8',
    fontFamily: PIXEL_FONT,
    fontSize: 10,
  },
  menuBtnTextSelected: {
    color: '#ffffff',
  },
  menuBtnTextLocked: {
    color: '#b8c2c6',
  },
  menuBtnAlt: {
    backgroundColor: '#2e454a',
    borderWidth: 2,
    borderColor: '#8ec9d4',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    minWidth: 160,
    alignItems: 'center',
  },
  menuBtnAltText: {
    color: '#dbf7ff',
    fontFamily: PIXEL_FONT,
    fontSize: 10,
  },
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 10,
  },
  topBar: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  title: {
    color: '#f7eed6',
    fontSize: 13,
    fontFamily: PIXEL_FONT,
  },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#9de7d6',
    backgroundColor: '#244148',
  },
  smallBtnText: {
    color: '#e6fff8',
    fontFamily: PIXEL_FONT,
    fontSize: 9,
  },
  gameFrame: {
    borderRadius: 0,
    overflow: 'hidden',
    borderWidth: 0,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
    position: 'relative',
  },
  gameViewport: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  world: {
    position: 'absolute',
    left: 0,
    top: 0,
    backfaceVisibility: 'hidden',
  },
  row: {
    flexDirection: 'row',
  },
  tileBox: {
    width: TILE_SIZE,
    height: TILE_SIZE,
    overflow: 'hidden',
  },
  homeMarker: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  homeSprite: {
    width: TILE_SIZE * 0.8,
    height: TILE_SIZE * 0.8,
  },
  homeBubble: {
    position: 'absolute',
    minWidth: 28,
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#1f2c2f',
    backgroundColor: '#f8fff6',
    alignItems: 'center',
  },
  homeBubbleAbove: {
    top: -12,
  },
  homeBubbleBelow: {
    top: TILE_SIZE + HOME_BUBBLE_BELOW_OFFSET_Y,
  },
  homeBubbleText: {
    color: '#102124',
    fontFamily: PIXEL_FONT,
    fontSize: 10,
  },
  cat: {
    position: 'absolute',
    left: 0,
    top: 0,
    overflow: 'hidden',
    zIndex: 5,
  },
  questionFollower: {
    position: 'absolute',
    zIndex: 4,
  },
  playerBubble: {
    position: 'absolute',
    minWidth: 64,
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#1f2c2f',
    backgroundColor: '#fffdf5',
    alignItems: 'center',
  },
  playerBubbleAbove: {
    bottom: 0,
    left: -2,
  },
  playerBubbleBelow: {
    top: TILE_SIZE + QUESTION_BUBBLE_BELOW_OFFSET_Y,
    left: -2,
  },
  playerBubbleText: {
    color: '#1a2f33',
    fontFamily: PIXEL_FONT,
    fontSize: 9,
  },
  player: {
    position: 'absolute',
    left: 0,
    top: 0,
    overflow: 'hidden',
    zIndex: 3,
  },
  resultOverlay: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: 14,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#b5fff1',
    backgroundColor: 'rgba(11, 39, 42, 0.96)',
    padding: 12,
    zIndex: 10,
    alignItems: 'center',
  },
  resultOverlayWrong: {
    borderColor: '#ff8e8e',
    backgroundColor: 'rgba(58, 14, 14, 0.96)',
  },
  catChallengeOverlay: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: 14,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#ffe2a5',
    backgroundColor: 'rgba(53, 38, 14, 0.96)',
    padding: 12,
    zIndex: 11,
    alignItems: 'center',
  },
  catChallengeTitle: {
    color: '#fff6de',
    fontFamily: PIXEL_FONT,
    fontSize: 10,
    textAlign: 'center',
    lineHeight: 16,
  },
  catChallengeQuestion: {
    marginTop: 8,
    color: '#fff6de',
    fontFamily: PIXEL_FONT,
    fontSize: 9,
    textAlign: 'center',
    lineHeight: 14,
  },
  catChallengeOptions: {
    marginTop: 10,
    width: '100%',
    gap: 8,
    alignItems: 'center',
  },
  catChallengeBtn: {
    backgroundColor: '#957239',
    borderWidth: 2,
    borderColor: '#fff0c4',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minWidth: 170,
    alignItems: 'center',
  },
  catChallengeBtnText: {
    color: '#fffdf8',
    fontFamily: PIXEL_FONT,
    fontSize: 9,
    textAlign: 'center',
  },
  menuBtnWrong: {
    backgroundColor: '#b13a3a',
    borderWidth: 2,
    borderColor: '#ffdcdc',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    minWidth: 160,
    alignItems: 'center',
  },
  resultTitle: {
    color: '#eafff8',
    fontFamily: PIXEL_FONT,
    fontSize: 10,
    textAlign: 'center',
    lineHeight: 16,
  },
  resultRow: {
    marginTop: 10,
    width: '100%',
    gap: 8,
    alignItems: 'center',
  },
  controller: {
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 6,
  },
  joystickWrap: {
    width: JOYSTICK_SIZE + 16,
    height: JOYSTICK_SIZE + 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joystickBase: {
    width: JOYSTICK_SIZE,
    height: JOYSTICK_SIZE,
    borderRadius: JOYSTICK_SIZE / 2,
    backgroundColor: '#284349',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#6ed7cf',
  },
  joystickRing: {
    position: 'absolute',
    width: JOYSTICK_SIZE * 0.6,
    height: JOYSTICK_SIZE * 0.6,
    borderRadius: (JOYSTICK_SIZE * 0.6) / 2,
    borderWidth: 1,
    borderColor: 'rgba(206, 244, 238, 0.55)',
  },
  joystickKnob: {
    width: JOYSTICK_KNOB_SIZE,
    height: JOYSTICK_KNOB_SIZE,
    borderRadius: JOYSTICK_KNOB_SIZE / 2,
    backgroundColor: '#95f5e8',
    borderWidth: 2,
    borderColor: '#dbfffa',
  },
  sublevelGrid: {
    gap: 10,
    marginTop: 16,
  },
  sublevelRow: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'center',
  },
  sublevelBtn: {
    backgroundColor: '#3a9e7d',
    borderWidth: 2,
    borderColor: '#dcfff4',
    borderRadius: 10,
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sublevelBtnText: {
    color: '#f4fff8',
    fontFamily: PIXEL_FONT,
    fontSize: 12,
  },
  sublevelBtnLocked: {
    backgroundColor: '#2e3133',
    borderColor: '#6e7478',
  },
  sublevelBtnTextLocked: {
    color: '#b8c2c6',
  },
  menuBtnDanger: {
    backgroundColor: '#a82b2b',
    borderWidth: 2,
    borderColor: '#ffc2c2',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    minWidth: 160,
    alignItems: 'center',
  },
  menuBtnDangerText: {
    color: '#ffeeee',
    fontFamily: PIXEL_FONT,
    fontSize: 10,
  },
  confirmOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
    padding: 16,
  },
  confirmBox: {
    backgroundColor: '#17272b',
    borderWidth: 2,
    borderColor: '#8ec9d4',
    borderRadius: 14,
    padding: 20,
    width: '100%',
    maxWidth: 340,
    gap: 16,
  },
  confirmTitle: {
    color: '#f9f0d9',
    fontFamily: PIXEL_FONT,
    fontSize: 13,
    textAlign: 'center',
  },
  confirmText: {
    color: '#c8efe6',
    fontFamily: PIXEL_FONT,
    fontSize: 10,
    textAlign: 'center',
    lineHeight: 16,
  },
  confirmButtons: {
    gap: 10,
    marginTop: 8,
  },
  languageRow: {
    flexDirection: 'row',
    gap: 12,
  },
  weatherAlert: {
    position: 'absolute',
    top: -40,
    backgroundColor: '#ffaa00',
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#fff',
    zIndex: 100,
  },
  weatherAlertText: {
    color: '#000',
    fontFamily: PIXEL_FONT,
    fontSize: 8,
  },
  langBtn: {
    backgroundColor: '#295247',
    borderWidth: 2,
    borderColor: '#6fa796',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    width: 140,
    alignItems: 'center',
  },
  langBtnActive: {
    backgroundColor: '#4bb78f',
    borderColor: '#f0fff9',
  },
  langBtnText: {
    color: '#c6ddd5',
    fontFamily: PIXEL_FONT,
    fontSize: 10,
  },
  langBtnTextActive: {
    color: '#ffffff',
  },
});
