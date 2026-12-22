import { Router, type Request } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { readAnalytics } from "../lib/admin-analytics";
import { collectEvent, receiveAnalyticsBatch } from "../lib/analytics-queue";
import { getReminderAdminSummary } from "./event-reminders";
import { HUMAN_TRAFFIC_SQL, isAnalyticsOrigin, isAutomationUserAgent } from "../lib/human-traffic";
import { and, eq, gt, gte, isNull, like, sql } from "drizzle-orm";
import { STATIC_SOURCES, getCachedContent, ensureGuideDocCached } from "../lib/google-cache";
import { getJazaGuide } from "../lib/jaza-guide-cache";
import { renderJobPreview, renderJobPreviewByName } from "../lib/character-preview";
import multer from "multer";
// Multer setup for image uploads
const PUBLIC_IMAGES_DIR = path.resolve(process.cwd(), "artifacts/kingdom-adventures/public/guides/images");
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    fs.mkdirSync(PUBLIC_IMAGES_DIR, { recursive: true });
    cb(null, PUBLIC_IMAGES_DIR);
  },
  filename: (req, file, cb) => {
    // Use a unique filename
    const ext = path.extname(file.originalname);
    const base = path.basename(file.originalname, ext);
    const unique = `${base}-${Date.now()}${ext}`;
    cb(null, unique);
  },
});
const upload = multer({ storage });

type UploadedImageRequest = Request & { file?: { filename: string } };


const DATA_DIR = path.resolve(process.cwd(), "data");
const STATE_FILE = path.join(DATA_DIR, "ka_shared.json");
const DB_STATE_KEY = "ka_shared_state_v1";
const ACCOUNT_ROSTER_PREFIX = "ka_account_roster_v1:";
const ACCOUNT_ROSTER_LIMIT = 20;
const ACCOUNT_ROSTER_MAX_BYTES = 32 * 1024;
const ACCOUNT_PLAYER_PROFILE_PREFIX = "ka_account_player_profile_v1:";
const ACCOUNT_PLAYER_PROFILE_MAX_BYTES = 256 * 1024;

type AccountPlayerProfile = {
  version: 1;
  equipment: Record<string, number>;
  characters: Array<{ id: string; jobName: string; rank: string; gender?: 0 | 1; statLevels: Record<string, number> }>;
  valuables: Record<string, number>;
};

type AccountPlayerProfileEnvelope = { revision: string; profile: AccountPlayerProfile };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isAccountPlayerProfile(value: unknown): value is AccountPlayerProfile {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.equipment) || !isRecord(value.valuables) || !Array.isArray(value.characters)) return false;
  if (Object.values(value.equipment).some((level) => typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > 99)) return false;
  if (Object.values(value.valuables).some((count) => typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)) return false;
  if (value.characters.length > 1000) return false;
  const seenIds = new Set<string>();
  return value.characters.every((rawCharacter) => {
    if (!isRecord(rawCharacter) || typeof rawCharacter.id !== "string" || rawCharacter.id.length < 1 || rawCharacter.id.length > 128 || seenIds.has(rawCharacter.id) ||
        typeof rawCharacter.jobName !== "string" || !rawCharacter.jobName.trim() || rawCharacter.jobName.length > 128 ||
        typeof rawCharacter.rank !== "string" || !["S", "A", "B", "C", "D", "E", "F"].includes(rawCharacter.rank) ||
        !isRecord(rawCharacter.statLevels) ||
        (rawCharacter.gender !== undefined && rawCharacter.gender !== 0 && rawCharacter.gender !== 1)) return false;
    seenIds.add(rawCharacter.id);
    return Object.values(rawCharacter.statLevels).every((level) => typeof level === "number" && Number.isInteger(level) && level >= 1 && level <= 999);
  });
}

function readAccountPlayerProfileEnvelope(value: unknown): AccountPlayerProfileEnvelope | null {
  if (!isRecord(value) || typeof value.revision !== "string" || !value.revision || !isAccountPlayerProfile(value.profile)) return null;
  return { revision: value.revision, profile: value.profile };
}

function accountRequestFromWebsite(req: Request): boolean {
  const site = req.get("sec-fetch-site");
  return !site || site === "same-origin";
}

export interface HistoryEntry {
  id: string;
  timestamp: number;
  userName: string;
  changeType: "stat" | "slot" | "equip-icon" | "stat-icon" | "weapon-type" | "weapon-category" | "monster" | "weekly-conquest" | "job" | "loadout";
  itemName: string;
  description: string;
}

export type MonsterSpawn = { area: string; level: number };
export type Monster = { icon?: string; spawns: MonsterSpawn[] };
export type CommunitySighting = { area: string; level: number };

export type WeeklyConquest = {
  monsters: string[];
  reward: { jobName: string; jobRank: string; diamonds: number; equipment: string };
  updatedBy: string;
  updatedAt: number;
};

export type JobStatEntry = { base: number; inc: number; levels?: Record<string, number> };
export type JobRank = { stats: Record<string, JobStatEntry> };
export type SharedPair = { id: string; jobA: string; jobB: string; children: string[]; affinity?: string };
export type MarriageMatcherRank = "S" | "A" | "B" | "C" | "D";
export type MarriageMatcherState = {
  rankSlots: Array<{
    id: string;
    rank: MarriageMatcherRank;
    jobName: string;
    males: number;
    females: number;
    unassigned: number;
  }>;
  lockedPairs: Array<{
    id: string;
    maleJob: string;
    femaleJob: string;
    rank: MarriageMatcherRank;
  }>;
  desiredChildren: string[];
  targetChildTypeFilter: "all" | "combat" | "non-combat";
  targetExclusiveFilter: "all" | "exclude-exclusive" | "only-exclusive";
  targetIncludeJobs: string[];
  targetExcludeJobs: string[];
  updatedAt: number;
};
export type Skill = {
  name: string;
  studioLevel?: number;
  craftingIntelligence?: number;
  buyPrice?: number;
  sellPrice?: number;
  description?: string;
  flags?: number;
};

const LEGACY_SKILL_TEXT_PATH = path.resolve(
  process.cwd(),
  "KA-Legacy-Archive",
  "kingdom-adventures-tmp",
  "KA_assets",
  "xls",
  "English.lproj",
  "Skill.txt",
);
let cachedLegacySkillFlags: Record<string, number> | null = null;

function loadLegacySkillFlags() {
  if (cachedLegacySkillFlags) return cachedLegacySkillFlags;
  cachedLegacySkillFlags = {};
  if (!fs.existsSync(LEGACY_SKILL_TEXT_PATH)) return cachedLegacySkillFlags;

  const text = fs.readFileSync(LEGACY_SKILL_TEXT_PATH, "latin1");
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = line.split("\t");
    if (cols.length < 34) continue;

    const baseName = cols[29].trim();
    const argName = cols[30].trim();
    const resolvedName = baseName.replace("<0>", argName).trim();
    if (!resolvedName) continue;

    const lowerName = resolvedName.toLowerCase();
    if (lowerName === "skill" || lowerName === "not used" || lowerName === "unused") continue;

    const rawFlags = cols[33].trim();
    const flag = Number(rawFlags);
    if (!Number.isFinite(flag)) continue;

    cachedLegacySkillFlags[resolvedName] = flag;
  }

  return cachedLegacySkillFlags;
}

function withLegacySkillFlags(skills: Record<string, Skill>): Record<string, Skill> {
  const legacyFlags = loadLegacySkillFlags();
  return Object.fromEntries(
    Object.entries(skills).map(([key, skill]) => {
      const enriched: Skill = {
        ...skill,
        flags: skill.flags ?? legacyFlags[skill.name],
      };
      return [key, enriched];
    }),
  );
}

export type Job = {
  generation: 1 | 2;
  type?: "combat" | "non-combat";
  category?: string;
  icon?: string;
  ranks: Record<string, JobRank>;
  shield?: "can" | "cannot";
  weaponEquip?: Partial<Record<string, "can" | "cannot" | "weak">>;
  skillAccess?: { attack?: "can" | "cannot"; casting?: "can" | "cannot" };
  skills: string[];
  shops?: string[];
  notes?: string;
};

type Loadout = {
  id: string;
  name: string;
  jobName: string;
  rank: string;
  level?: number;
  statLevels?: Record<string, number>;
  equipment: Array<{ name: string; level: number }>;
  skills: string[];
};

type GuideCustomLink = {
  id: string;
  phrase: string;
  href: string;
  target?: GuideLinkTarget;
  occurrenceKey?: string;
};

type GuideCustomIcon = {
  id: string;
  phrase: string;
  iconSrc: string;
  occurrenceKey?: string;
};

type GuideLinkOverrides = {
  disabledAutoLinks: string[];
  disabledOccurrences?: string[];
  disabledAutoIcons?: string[];
  disabledIconOccurrences?: string[];
  customLinks: GuideCustomLink[];
  customIcons?: GuideCustomIcon[];
};

type GuideLinkTarget =
  | { type: "equipment"; equipmentName: string }
  | { type: "job"; jobName: string }
  | { type: "equipment-set"; equipment: Array<{ name: string; level: number }> }
  | { type: "marriage-sim"; parentA?: string; parentB?: string; child?: string }
  | { type: "custom"; href: string };

type CommunityGuide = {
  id: string;
  slug: string;
  title: string;
  author: string;
  docUrl: string;
  docId: string;
  ownerToken: string;
  ownerUserId?: string;
  createdAt: number;
  updatedAt: number;
  linkOverrides?: GuideLinkOverrides;
};

type FriendPoolEntry = {
  id: string;
  userId: string;
  displayName: string;
  gameId: string;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
};

type SharedState = {
  overrides: Record<string, Record<string, { base?: number; inc?: number }>>;
  slotAssignments: Record<string, string>;
  equipIcons: Record<string, string>;
  statIcons: Record<string, string>;
  weaponTypes: Record<string, string>;
  weaponCategories: string[];
  history: HistoryEntry[];
  monsters: Record<string, Monster>;
  weeklyConquest: WeeklyConquest | null;
  jobs: Record<string, Job>;
  pairs: SharedPair[];
  marriageMatcher: MarriageMatcherState | null;
  skills: Record<string, Skill>;
  loadouts: Loadout[];
  loadoutsUpdatedAt: number | null;
  loadoutBoxSetups: unknown[];
  loadoutBoxSetupsUpdatedAt: number | null;
  loadoutBoxSetupShares: Record<string, { id: string; setup: unknown; createdAt: number; updatedAt: number }>;
  syncedDevices: Array<{ id: string; name: string; createdAt: number; syncGroupId?: string }>;
  communitySightings: Record<string, CommunitySighting[]>;
  communityGuides: CommunityGuide[];
  friendPool: FriendPoolEntry[];
};

const DEFAULT_STATE: SharedState = {
  overrides: {},
  slotAssignments: {},
  equipIcons: {},
  statIcons: {},
  weaponTypes: {},
  weaponCategories: [],
  history: [],
  monsters: {},
  weeklyConquest: null,
  jobs: {},
  pairs: [],
  marriageMatcher: null,
  skills: {},
  loadouts: [],
  loadoutsUpdatedAt: null,
  loadoutBoxSetups: [],
  loadoutBoxSetupsUpdatedAt: null,
  loadoutBoxSetupShares: {},
  syncedDevices: [],
  communitySightings: {},
  communityGuides: [],
  friendPool: [],
};

const FRIEND_ENTRY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FRIEND_POOL_ENTRIES = 500;
const GAME_ID_DIGITS_PATTERN = /^\d{9}$/;

function pruneDeprecatedGuides(state: SharedState): boolean {
  // Disabled: title/slug-based pruning can delete user content unexpectedly.
  // Use explicit admin deletion instead of implicit runtime filtering.
  void state;
  return false;
}

function normalizeProfileDisplayName(value: string | null | undefined) {
  const trimmed = String(value || "").trim();
  return trimmed ? trimmed.slice(0, 64) : "";
}

function normalizeProfileGameId(value: string | null | undefined) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";

  const digits = trimmed.replace(/\D/g, "");
  if (!GAME_ID_DIGITS_PATTERN.test(digits)) return "";

  return `${digits.slice(0, 3)},${digits.slice(3, 6)},${digits.slice(6, 9)}`;
}

function sanitizeFriendPoolEntries(value: unknown, now = Date.now()): FriendPoolEntry[] {
  if (!Array.isArray(value)) return [];

  const normalized = value
    .map((entry) => {
      const item = entry && typeof entry === "object" ? entry as Partial<FriendPoolEntry> : null;
      if (!item) return null;

      const userId = String(item.userId || "").trim();
      const displayName = normalizeProfileDisplayName(item.displayName);
      const gameId = normalizeProfileGameId(item.gameId);
      const createdAt = Number(item.createdAt);
      const updatedAt = Number(item.updatedAt);
      const storedExpiresAt = Number(item.expiresAt);
      // Existing entries get the same 30-day window from their last reset.
      const expiresAt = Math.max(storedExpiresAt, updatedAt + FRIEND_ENTRY_TTL_MS);
      const id = String(item.id || "").trim() || crypto.randomUUID();
      if (!userId || !displayName || !gameId) return null;
      if (!Number.isFinite(createdAt) || !Number.isFinite(updatedAt) || !Number.isFinite(storedExpiresAt) || !Number.isFinite(expiresAt)) return null;
      if (expiresAt <= now) return null;

      return {
        id,
        userId,
        displayName,
        gameId,
        createdAt,
        updatedAt,
        expiresAt,
      } satisfies FriendPoolEntry;
    })
    .filter((entry): entry is FriendPoolEntry => Boolean(entry))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const dedupedUserIds = new Set<string>();
  const dedupedGameIds = new Set<string>();
  const deduped: FriendPoolEntry[] = [];
  for (const entry of normalized) {
    if (dedupedUserIds.has(entry.userId)) continue;
    if (dedupedGameIds.has(entry.gameId)) continue;
    deduped.push(entry);
    dedupedUserIds.add(entry.userId);
    dedupedGameIds.add(entry.gameId);
    if (deduped.length >= MAX_FRIEND_POOL_ENTRIES) break;
  }
  return deduped;
}

function pruneExpiredFriendPoolEntries(state: SharedState, now = Date.now()): boolean {
  const previous = Array.isArray(state.friendPool) ? state.friendPool : [];
  const next = sanitizeFriendPoolEntries(previous, now);
  const changed = previous.length !== next.length
    || previous.some((entry, index) => {
      const normalized = next[index];
      if (!normalized) return true;
      return entry.id !== normalized.id
        || entry.userId !== normalized.userId
        || entry.displayName !== normalized.displayName
        || entry.gameId !== normalized.gameId
        || entry.createdAt !== normalized.createdAt
        || entry.updatedAt !== normalized.updatedAt
        || entry.expiresAt !== normalized.expiresAt;
    });

  if (changed) {
    state.friendPool = next;
  }
  return changed;
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readStateFromFile(): SharedState {
  try {
    ensureDir();
    if (!fs.existsSync(STATE_FILE)) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return {
      ...DEFAULT_STATE,
      history: [],
      weaponCategories: [],
      monsters: {},
      weeklyConquest: null,
      jobs: {},
      pairs: [],
      marriageMatcher: null,
      skills: {},
      loadouts: [],
      loadoutsUpdatedAt: null,
      loadoutBoxSetups: [],
      loadoutBoxSetupsUpdatedAt: null,
      loadoutBoxSetupShares: {},
      syncedDevices: [],
      communitySightings: {},
      communityGuides: [],
      friendPool: [],
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

const fileStateBaseline = readStateFromFile();
const baselineEquipIcons = { ...(fileStateBaseline.equipIcons ?? {}) };
const baselineStatIcons = { ...(fileStateBaseline.statIcons ?? {}) };

function mergeIconMap(
  baseline: Record<string, string>,
  overrides: Record<string, string> | undefined,
): Record<string, string> {
  const next: Record<string, string> = { ...baseline };
  for (const [rawKey, rawValue] of Object.entries(overrides ?? {})) {
    const key = String(rawKey || "").trim();
    const value = String(rawValue || "").trim();
    if (!key || !value) continue;
    next[key] = value;
  }
  return next;
}

function compactIconOverridesForDatabase(
  iconMap: Record<string, string> | undefined,
  baseline: Record<string, string>,
): Record<string, string> {
  const compact: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(iconMap ?? {})) {
    const key = String(rawKey || "").trim();
    const value = String(rawValue || "").trim();
    if (!key || !value) continue;
    if ((baseline[key] ?? "") === value) continue;
    compact[key] = value;
  }
  return compact;
}

function expandStateWithBaselineIcons(state: SharedState): SharedState {
  return {
    ...state,
    equipIcons: mergeIconMap(baselineEquipIcons, state.equipIcons),
    statIcons: mergeIconMap(baselineStatIcons, state.statIcons),
  };
}

function compactStateForDatabase(state: SharedState): SharedState {
  return {
    ...state,
    equipIcons: compactIconOverridesForDatabase(state.equipIcons, baselineEquipIcons),
    statIcons: compactIconOverridesForDatabase(state.statIcons, baselineStatIcons),
  };
}

function writeStateFile(state: SharedState) {
  ensureDir();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
}

function serializeSharedState(state: SharedState): string | null {
  try {
    return JSON.stringify(state);
  } catch {
    return null;
  }
}

type DbModule = typeof import("@workspace/db");
let dbModule: DbModule | null = null;
let persistenceMode: "database" | "file" = "file";
const SESSION_COOKIE_NAME = "ka_session";

async function initDbModule() {
  if (!process.env.DATABASE_URL) {
    console.info("shared-state: persistence mode=file (DATABASE_URL missing)");
    return;
  }
  try {
    dbModule = await import("@workspace/db");
  } catch (error) {
    console.warn("shared-state: database module unavailable, falling back to file storage", error);
    console.info("shared-state: persistence mode=file (db module unavailable)");
  }
}

function sanitizeStateCandidate(value: unknown): SharedState | null {
  if (!value || typeof value !== "object") return null;
  const parsed = value as Partial<SharedState>;
  return {
    ...DEFAULT_STATE,
    history: [],
    weaponCategories: [],
    monsters: {},
    weeklyConquest: null,
    jobs: {},
    pairs: [],
    marriageMatcher: null,
    skills: {},
    loadouts: [],
    loadoutsUpdatedAt: null,
    loadoutBoxSetups: [],
    loadoutBoxSetupsUpdatedAt: null,
    loadoutBoxSetupShares: {},
    syncedDevices: [],
    communitySightings: {},
    communityGuides: [],
    friendPool: [],
    ...parsed,
  };
}

async function readStateFromDb(): Promise<SharedState | null> {
  if (!dbModule) return null;
  const rows = await dbModule.db
    .select({ value: dbModule.appStateTable.value })
    .from(dbModule.appStateTable)
    .where(eq(dbModule.appStateTable.key, DB_STATE_KEY))
    .limit(1);
  if (!rows.length) return null;
  const parsed = sanitizeStateCandidate(rows[0].value);
  if (!parsed || Array.isArray(rows[0].value)) throw new Error("Cannot read the saved shared state");
  return parsed;
}

async function writeStateToDb(state: SharedState): Promise<boolean> {
  if (!dbModule) return false;
  const persistedState = compactStateForDatabase(state);
  try {
    await dbModule.db
      .insert(dbModule.appStateTable)
      .values({
        key: DB_STATE_KEY,
        value: persistedState as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: dbModule.appStateTable.key,
        set: {
          value: persistedState as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        },
      });
    return true;
  } catch (error) {
    console.warn("shared-state: failed writing to database", error);
    return false;
  }
}

let stateCache: SharedState = expandStateWithBaselineIcons(readStateFromFile());
void pruneDeprecatedGuides(stateCache);
let lastSharedStateSnapshot = serializeSharedState(stateCache);

async function bootstrapSharedStatePersistence() {
  try {
    console.info("shared-state: starting background persistence initialization");
    await initDbModule();
    if (dbModule) {
      const persisted = await readStateFromDb();
      if (persisted) {
        const persistedSnapshot = serializeSharedState(persisted);
        stateCache = expandStateWithBaselineIcons(persisted);
        const compactedSnapshot = serializeSharedState(compactStateForDatabase(stateCache));
        const needsDbCompaction =
          persistedSnapshot !== null
          && compactedSnapshot !== null
          && compactedSnapshot !== persistedSnapshot;
        const cleaned = pruneDeprecatedGuides(stateCache);
        if (cleaned || needsDbCompaction) {
          const persistedToDb = await writeStateToDb(stateCache);
          if (!persistedToDb) throw new Error("shared-state: failed to persist loaded state");
        }
        writeStateFile(stateCache);
        lastSharedStateSnapshot = serializeSharedState(stateCache);
        persistenceMode = "database";
        console.info("shared-state: persistence mode=database (loaded existing state)");
      } else {
        const cleaned = pruneDeprecatedGuides(stateCache);
        const initialized = await writeStateToDb(stateCache);
        if (!initialized) throw new Error("shared-state: failed to initialize database state from file snapshot");
        if (cleaned) {
          console.info("shared-state: migrated deprecated guide cleanup to database");
        }
        lastSharedStateSnapshot = serializeSharedState(stateCache);
        persistenceMode = "database";
        console.info("shared-state: persistence mode=database (initialized from file snapshot)");
      }
    } else {
      persistenceMode = "file";
      console.info("shared-state: persistence mode=file (using local file state)");
    }
  } catch (error) {
    persistenceMode = "file";
    console.warn("shared-state: initialization failed, using file fallback", error);
  }
}

let retrySharedAfter = 0;
async function loadSharedState() {
  await bootstrapSharedStatePersistence();
  const ready = persistenceMode === "database" || !process.env.DATABASE_URL?.trim();
  retrySharedAfter = ready ? 0 : Date.now() + 60_000;
  return ready;
}
let sharedStateReady = loadSharedState();

function readState(): SharedState {
  return stateCache;
}

// Preserve request order even when a player resets an icon during an upload.
// Callers that acknowledge durable edits can wait for this specific write.
let pendingWrite = Promise.resolve(true);
function writeState(state: SharedState) {
  void pruneDeprecatedGuides(state);

  const nextSnapshot = serializeSharedState(state);
  if (nextSnapshot !== null && lastSharedStateSnapshot !== null && nextSnapshot === lastSharedStateSnapshot) {
    return pendingWrite;
  }

  stateCache = state;
  lastSharedStateSnapshot = nextSnapshot;
  writeStateFile(state);
  if (persistenceMode !== "database") {
    console.warn("shared-state: writing with file fallback; set DATABASE_URL to enable durable DB persistence");
  }
  pendingWrite = pendingWrite.then(() => writeStateToDb(state)).then((persisted) => {
    if (persisted) {
      if (persistenceMode !== "database") {
        persistenceMode = "database";
        console.info("shared-state: persistence mode=database (recovered via write-state)");
      }
      return true;
    }

    if (persistenceMode !== "file") {
      persistenceMode = "file";
      console.info("shared-state: persistence mode=file fallback");
    }
    return !process.env.DATABASE_URL?.trim();
  });
  return pendingWrite;
}

function appendHistory(state: SharedState, entry: Omit<HistoryEntry, "id" | "timestamp">) {
  const full: HistoryEntry = { id: crypto.randomUUID(), timestamp: Date.now(), ...entry };
  state.history = [full, ...state.history].slice(0, 200);
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "guide";
}

function extractGoogleDocId(url: string) {
  return url.match(/\/document\/d\/([a-zA-Z0-9_-]+)/)?.[1] ?? "";
}

function sanitizeGuideLinkOverrides(overrides: unknown): GuideLinkOverrides {
  const input = (overrides && typeof overrides === "object" ? overrides : {}) as Partial<GuideLinkOverrides>;
  return {
    disabledAutoLinks: Array.from(
      new Set(
        (Array.isArray(input.disabledAutoLinks) ? input.disabledAutoLinks : [])
          .map((label) => String(label ?? "").trim().toLowerCase())
          .filter(Boolean),
      ),
    ).slice(0, 300),
    disabledOccurrences: Array.from(
      new Set(
        (Array.isArray(input.disabledOccurrences) ? input.disabledOccurrences : [])
          .map((key) => String(key ?? "").trim())
          .filter(Boolean),
      ),
    ).slice(0, 500),
    disabledAutoIcons: Array.from(
      new Set(
        (Array.isArray(input.disabledAutoIcons) ? input.disabledAutoIcons : [])
          .map((label) => String(label ?? "").trim().toLowerCase())
          .filter(Boolean),
      ),
    ).slice(0, 300),
    disabledIconOccurrences: Array.from(
      new Set(
        (Array.isArray(input.disabledIconOccurrences) ? input.disabledIconOccurrences : [])
          .map((key) => String(key ?? "").trim())
          .filter(Boolean),
      ),
    ).slice(0, 500),
    customLinks: (Array.isArray(input.customLinks) ? input.customLinks : [])
      .map((link) => ({
        id: String(link?.id || crypto.randomUUID()),
        phrase: String(link?.phrase ?? "").trim(),
        href: String(link?.href ?? "").trim(),
        target: sanitizeGuideLinkTarget(link?.target),
        occurrenceKey: String(link?.occurrenceKey ?? "").trim() || undefined,
      }))
      .filter((link) => link.phrase && link.href)
      .slice(0, 300),
    customIcons: (Array.isArray(input.customIcons) ? input.customIcons : [])
      .map((icon) => ({
        id: String(icon?.id || crypto.randomUUID()),
        phrase: String(icon?.phrase ?? "").trim(),
        iconSrc: String(icon?.iconSrc ?? "").trim(),
        occurrenceKey: String(icon?.occurrenceKey ?? "").trim() || undefined,
      }))
      .filter((icon) => icon.phrase && icon.iconSrc)
      .slice(0, 300),
  };
}

function sanitizeGuideLinkTarget(target: unknown): GuideLinkTarget | undefined {
  const input = (target && typeof target === "object" ? target : {}) as Partial<GuideLinkTarget>;
  if (input.type === "equipment") {
    const equipmentName = String(input.equipmentName ?? "").trim();
    return equipmentName ? { type: "equipment", equipmentName } : undefined;
  }
  if (input.type === "job") {
    const jobName = String(input.jobName ?? "").trim();
    return jobName ? { type: "job", jobName } : undefined;
  }
  if (input.type === "equipment-set") {
    const equipment = (Array.isArray(input.equipment) ? input.equipment : [])
      .map((item) => ({
        name: String(item?.name ?? "").trim(),
        level: Math.min(99, Math.max(1, Math.round(Number(item?.level) || 99))),
      }))
      .filter((item) => item.name)
      .slice(0, 12);
    return equipment.length ? { type: "equipment-set", equipment } : undefined;
  }
  if (input.type === "marriage-sim") {
    return {
      type: "marriage-sim",
      parentA: String(input.parentA ?? "").trim(),
      parentB: String(input.parentB ?? "").trim(),
      child: String(input.child ?? "").trim(),
    };
  }
  if (input.type === "custom") {
    const href = String(input.href ?? "").trim();
    return href ? { type: "custom", href } : undefined;
  }
  return undefined;
}

function publicGuide(guide: CommunityGuide) {
  const { ownerToken: _ownerToken, ownerUserId: _ownerUserId, ...rest } = guide;
  return {
    ...rest,
    linkOverrides: sanitizeGuideLinkOverrides(guide.linkOverrides),
  };
}

type AuthenticatedSession = {
  userId: string;
  telegramUserId: string;
  isAdmin: boolean;
  displayName: string;
  gameId: string;
};

type AnalyticsEventRequest = {
  eventId?: string;
  eventType?: string;
  route?: string;
  toolSlug?: string;
  anonId?: string;
  sessionId?: string;
  referrer?: string;
  country?: string;
};

async function resolveAuthenticatedSession(req: Request): Promise<AuthenticatedSession | undefined> {
  const rawSessionToken = String((req as Request & { cookies?: Record<string, string> }).cookies?.[SESSION_COOKIE_NAME] || "").trim();
  if (!rawSessionToken || !process.env.DATABASE_URL) return undefined;

  if (!dbModule) {
    await initDbModule();
  }
  if (!dbModule) return undefined;

  const tokenHash = crypto.createHash("sha256").update(rawSessionToken).digest("hex");
  const rows = await dbModule.db
    .select({
      userId: dbModule.userSessionsTable.userId,
      isAdmin: dbModule.usersTable.isAdmin,
      telegramUserId: dbModule.usersTable.telegramUserId,
      telegramUsername: dbModule.usersTable.telegramUsername,
      firstName: dbModule.usersTable.firstName,
      lastName: dbModule.usersTable.lastName,
      displayName: dbModule.usersTable.displayName,
      gameId: dbModule.usersTable.gameId,
    })
    .from(dbModule.userSessionsTable)
    .innerJoin(dbModule.usersTable, eq(dbModule.usersTable.id, dbModule.userSessionsTable.userId))
    .where(and(
      eq(dbModule.userSessionsTable.sessionTokenHash, tokenHash),
      isNull(dbModule.userSessionsTable.revokedAt),
      gt(dbModule.userSessionsTable.expiresAt, new Date()),
    ))
    .limit(1);

  const row = rows[0];
  if (!row) return undefined;
  const fallbackName = [row.firstName, row.lastName]
    .map((name) => String(name || "").trim())
    .filter(Boolean)
    .join(" ");
  const displayName = normalizeProfileDisplayName(
    String(row.displayName || "").trim()
      || fallbackName
      || String(row.telegramUsername || "").trim(),
  );

  return {
    userId: row.userId,
    telegramUserId: row.telegramUserId || "",
    isAdmin: row.isAdmin === true,
    displayName,
    gameId: String(row.gameId || "").trim(),
  };
}

function canManageGuide(session: AuthenticatedSession | undefined, guide: CommunityGuide) {
  if (!session) return false;
  return session.isAdmin || Boolean(guide.ownerUserId && guide.ownerUserId === session.userId);
}

function summarizeToolSlug(route: string) {
  const normalized = route.startsWith("/") ? route : `/${route}`;
  const segment = normalized.split("/").filter(Boolean)[0];
  if (!segment) return "home";
  return segment;
}

function requireAdmin(session: AuthenticatedSession | undefined, res: Parameters<typeof router.get>[1] extends never ? never : any) {
  if (session?.isAdmin) return true;
  res.status(403).json({ error: "Admin access required." });
  return false;
}

function uniqueGuideSlug(state: SharedState, base: string, existingId?: string) {
  let slug = base;
  let suffix = 2;
  while (state.communityGuides.some((guide) => guide.slug === slug && guide.id !== existingId)) {
    slug = `${base}-${suffix}`;
    suffix += 1;
  }
  return slug;
}

const router = Router();

// Pre-warm guide doc cache for all guides already in the state file.
{
  const state = readState();
  for (const guide of state.communityGuides) {
    ensureGuideDocCached(guide.docId);
  }
}

// GET /ka/google/sheet/:key – serve cached Google Sheet data by whitelisted key
router.get("/ka/google/sheet/:key", (req, res) => {
  const { key } = req.params;
  if (!Object.prototype.hasOwnProperty.call(STATIC_SOURCES, key)) {
    res.status(404).json({ error: "Unknown sheet key" });
    return;
  }
  const data = getCachedContent(key);
  if (!data) {
    res.status(503).json({ error: "Published reference snapshot is unavailable" });
    return;
  }
  res.set("Content-Type", "text/plain; charset=utf-8");
  res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=3600");
  res.send(data);
});

router.get("/ka/guides/jaza-gitbook", (_req, res) => {
  const markdown = getJazaGuide();
  if (!markdown) {
    res.set("Cache-Control", "no-store");
    res.status(503).json({ error: "Guide cache is warming up" });
    return;
  }
  res.type("text/plain");
  res.set("Cache-Control", "public, max-age=300");
  res.send(markdown);
});

// GET /ka/google/doc/:docId – serve cached Google Doc markdown by docId
router.get("/ka/google/doc/:docId", (req, res) => {
  const { docId } = req.params;
  if (!/^[a-zA-Z0-9_-]+$/.test(docId)) {
    res.status(400).json({ error: "Invalid docId" });
    return;
  }
  ensureGuideDocCached(docId);
  const data = getCachedContent(`guide:${docId}`);
  if (!data) {
    res.status(503).json({ error: "Cache is warming up, try again shortly" });
    return;
  }
  res.set("Content-Type", "text/plain; charset=utf-8");
  res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=3600");
  res.send(data);
});

// POST /ka/upload-image: Accepts multipart/form-data, saves image, returns URL
router.post("/ka/upload-image", upload.single("image"), (req: UploadedImageRequest, res) => {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }
  // Return the public URL for the uploaded image
  const url = `/guides/images/${req.file.filename}`;
  res.json({ url });
});

const syncCodes = new Map<string, { expiresAt: number; sourceDeviceId: string }>();

type SyncedDevice = SharedState["syncedDevices"][number];

function generateSyncCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function normalizeSyncedDevices(devices: SharedState["syncedDevices"]): SyncedDevice[] {
  return devices.map((device) => ({
    id: device.id,
    name: device.name,
    createdAt: device.createdAt,
    syncGroupId: device.syncGroupId || device.id,
  }));
}

function findDeviceById(devices: SyncedDevice[], id?: string | null): SyncedDevice | undefined {
  if (!id) return undefined;
  return devices.find((device) => device.id === id);
}

function getGroupDevices(devices: SyncedDevice[], groupId: string): SyncedDevice[] {
  return devices
    .filter((device) => device.syncGroupId === groupId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

// ─── Equipment shared state ────────────────────────────────────────────────────

// Wait for the authoritative copy before accepting edits. A read failure
// during Render startup must not let a stale bundled file overwrite the DB.
router.use([
  "/ka/shared", "/ka/friends", "/ka/guides", "/ka/monsters", "/ka/weekly-conquest",
  "/ka/community-sightings", "/ka/jobs", "/ka/skills", "/ka/pairs", "/ka/marriage-matcher",
  "/ka/loadouts", "/ka/loadout-box-setups", "/ka/sync",
], async (_req, res, next) => {
  if (retrySharedAfter && Date.now() >= retrySharedAfter) {
    retrySharedAfter = 0;
    sharedStateReady = loadSharedState();
  }
  if (!await sharedStateReady) {
    res.status(503).json({ error: "Shared data is unavailable. Try again later." });
    return;
  }
  next();
});

router.get("/ka/shared", async (req, res) => {
  const state = readState();
  if (req.query.scope === "workspace") {
    res.json({
      loadouts: state.loadouts,
      loadoutsUpdatedAt: state.loadoutsUpdatedAt,
      loadoutBoxSetups: state.loadoutBoxSetups,
      loadoutBoxSetupsUpdatedAt: state.loadoutBoxSetupsUpdatedAt,
    });
    return;
  }
  const currentSession = await resolveAuthenticatedSession(req);
  // The bundled frontend already owns the baseline catalog/icon data. Return
  // only icon overrides here so every poll does not transfer the ~10 MB
  // expanded baseline back through Render.
  const responseState = compactStateForDatabase(state);
  res.json({
    ...responseState,
    communityGuides: state.communityGuides.map((guide) => ({
      ...publicGuide(guide),
      editable: canManageGuide(currentSession, guide),
    })),
    skills: withLegacySkillFlags(state.skills),
  });
});

router.post("/ka/analytics/batch", receiveAnalyticsBatch);

router.post("/ka/analytics/events", async (req, res) => {
  const timestamp = new Date();
  const payload = req.body as { automation?: unknown } | undefined;
  if (payload?.automation === true || isAutomationUserAgent(req.get("user-agent") || "") || !isAnalyticsOrigin(req.get("origin") || req.get("referer") || "")) {
    res.json({ ok: true, skipped: true }); return;
  }
  if (!dbModule) {
    await initDbModule();
  }
  if (!dbModule) {
    res.json({ ok: true, skipped: true });
    return;
  }

  const body = (req.body ?? {}) as AnalyticsEventRequest;
  const route = String(body.route ?? "").trim();
  const eventType = String(body.eventType ?? "").trim().toLowerCase();
  const anonId = String(body.anonId ?? "").trim();
  const sessionId = String(body.sessionId ?? "").trim();
  if (!route || !eventType || !anonId || !sessionId) {
    res.status(400).json({ error: "Missing required analytics event fields." });
    return;
  }

  const currentSession = await resolveAuthenticatedSession(req);
  const eventId = String(body.eventId ?? "").trim() || crypto.randomUUID();
  const toolSlug = String(body.toolSlug ?? summarizeToolSlug(route)).trim();
  const referrer = String(body.referrer ?? "").trim() || undefined;
  const country = String(body.country ?? "").trim() || undefined;
  const userAgent = req.get("user-agent") || undefined;

  const event = {
    timestamp, eventId, eventType, route, toolSlug, userId: currentSession?.userId,
    anonId, sessionId, referrer, userAgent, country,
  };
  // Reject invalid text and oversized index entries before they can block
  // every other record in a queue window. Bound UTF-8 bytes, not JS characters.
  if (Object.values(event).some(value => typeof value === "string" && value.includes("\0")) ||
      [eventId, eventType, route, toolSlug, anonId, sessionId].some(value => Buffer.byteLength(value) > 2048)) {
    res.status(400).json({ error: "Invalid analytics event." });
    return;
  }
  await collectEvent(event);

  res.json({ ok: true });
});

router.use("/ka/admin", (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  res.set("Vercel-CDN-Cache-Control", "no-store");
  res.vary("Cookie");
  next();
});

router.get("/ka/admin/analytics", async (req, res) => {
  const session = await resolveAuthenticatedSession(req);
  if (!requireAdmin(session, res)) return;
  try { res.json(await readAnalytics(req.query)); }
  catch (error) {
    if (error instanceof Error && /^(Choose valid dates|Stored history begins)/.test(error.message)) {
      res.status(400).json({ error: error.message }); return;
    }
    console.error("admin analytics failed", error);
    res.status(503).json({ error: "Analytics could not be loaded. Please try again." });
  }
});

router.get("/ka/admin/overview", async (req, res) => {
  const currentSession = await resolveAuthenticatedSession(req);
  if (!requireAdmin(currentSession, res)) return;
  if (!dbModule) {
    await initDbModule();
  }
  if (!dbModule) {
    res.status(503).json({ error: "Database is not configured." });
    return;
  }

  const usersCountResult = await dbModule.db
    .select({ count: sql<number>`count(*)::int` })
    .from(dbModule.usersTable);

  const activeSessionsResult = await dbModule.db
    .select({ count: sql<number>`count(*)::int` })
    .from(dbModule.userSessionsTable)
    .where(and(
      isNull(dbModule.userSessionsTable.revokedAt),
      gt(dbModule.userSessionsTable.expiresAt, new Date()),
    ));

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const uniqueVisitors30dResult = await dbModule.analyticsDb
    .select({ count: sql<number>`count(distinct ${dbModule.analyticsEventsTable.anonId})::int` })
    .from(dbModule.analyticsEventsTable)
    .where(and(gte(dbModule.analyticsEventsTable.timestamp, since), eq(dbModule.analyticsEventsTable.eventType, "page_view"), sql.raw(HUMAN_TRAFFIC_SQL)));

  const state = readState();
  res.json({
    users: usersCountResult[0]?.count ?? 0,
    activeSessions: activeSessionsResult[0]?.count ?? 0,
    reminderSubscriptions: (await getReminderAdminSummary()).subscriptions,
    reminderAudience: await getReminderAdminSummary(),
    guides: state.communityGuides.length,
    uniqueVisitors30d: uniqueVisitors30dResult[0]?.count ?? 0,
  });
});

router.get("/ka/admin/top-pages", async (req, res) => {
  const currentSession = await resolveAuthenticatedSession(req);
  if (!requireAdmin(currentSession, res)) return;
  if (!dbModule) {
    await initDbModule();
  }
  if (!dbModule) {
    res.status(503).json({ error: "Database is not configured." });
    return;
  }

  const days = Math.max(1, Math.min(365, Math.round(Number(req.query.days) || 30)));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await dbModule.analyticsDb
    .select({
      route: dbModule.analyticsEventsTable.route,
      views: sql<number>`count(*)::int`,
    })
    .from(dbModule.analyticsEventsTable)
    .where(and(
      eq(dbModule.analyticsEventsTable.eventType, "page_view"),
      sql.raw(HUMAN_TRAFFIC_SQL),
      gte(dbModule.analyticsEventsTable.timestamp, since),
    ))
    .groupBy(dbModule.analyticsEventsTable.route)
    .orderBy(sql`count(*) desc`)
    .limit(20);

  res.json({ days, rows });
});

router.get("/ka/admin/top-tools", async (req, res) => {
  const currentSession = await resolveAuthenticatedSession(req);
  if (!requireAdmin(currentSession, res)) return;
  if (!dbModule) {
    await initDbModule();
  }
  if (!dbModule) {
    res.status(503).json({ error: "Database is not configured." });
    return;
  }

  const days = Math.max(1, Math.min(365, Math.round(Number(req.query.days) || 30)));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await dbModule.analyticsDb
    .select({
      toolSlug: dbModule.analyticsEventsTable.toolSlug,
      views: sql<number>`count(*)::int`,
    })
    .from(dbModule.analyticsEventsTable)
    .where(and(
      eq(dbModule.analyticsEventsTable.eventType, "page_view"),
      sql.raw(HUMAN_TRAFFIC_SQL),
      gte(dbModule.analyticsEventsTable.timestamp, since),
    ))
    .groupBy(dbModule.analyticsEventsTable.toolSlug)
    .orderBy(sql`count(*) desc`)
    .limit(20);

  res.json({
    days,
    rows: rows.filter((row) => String(row.toolSlug ?? "").trim().length > 0),
  });
});

router.get("/ka/guides", async (req, res) => {
  const state = readState();
  const currentSession = await resolveAuthenticatedSession(req);
  res.json({
    guides: state.communityGuides.map((guide) => ({
      ...publicGuide(guide),
      editable: canManageGuide(currentSession, guide),
    })),
  });
});

router.get("/ka/friends", async (req, res) => {
  const currentSession = await resolveAuthenticatedSession(req);

  const state = readState();
  const now = Date.now();
  const cleaned = pruneExpiredFriendPoolEntries(state, now);
  if (cleaned) {
    writeState(state);
  }

  const entries = (state.friendPool ?? [])
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((entry) => ({
      id: entry.id,
      userId: entry.userId,
      displayName: entry.displayName,
      gameId: entry.gameId,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      expiresAt: entry.expiresAt,
      remainingMs: Math.max(0, entry.expiresAt - now),
    }));

  res.json({
    now,
    ttlMs: FRIEND_ENTRY_TTL_MS,
    authenticated: Boolean(currentSession),
    me: currentSession ? entries.find((entry) => entry.userId === currentSession.userId) ?? null : null,
    entries,
  });
});

router.post("/ka/friends/join", async (req, res) => {
  const currentSession = await resolveAuthenticatedSession(req);
  if (!currentSession) {
    res.status(401).json({ error: "Log in required." });
    return;
  }

  const displayName = normalizeProfileDisplayName(currentSession.displayName);
  const gameId = normalizeProfileGameId(currentSession.gameId);
  if (!displayName || !gameId) {
    res.status(400).json({ error: "Set profile display name and game ID first." });
    return;
  }

  const state = readState();
  const now = Date.now();
  pruneExpiredFriendPoolEntries(state, now);
  const pool = sanitizeFriendPoolEntries(state.friendPool, now).filter((entry) => entry.userId !== currentSession.userId);
  const duplicateGameIdOwner = pool.find((entry) => entry.gameId === gameId);
  if (duplicateGameIdOwner) {
    res.status(409).json({ error: "This game ID is already in the list." });
    return;
  }

  const previous = (state.friendPool ?? []).find((entry) => entry.userId === currentSession.userId);
  const nextEntry: FriendPoolEntry = {
    id: previous?.id || crypto.randomUUID(),
    userId: currentSession.userId,
    displayName,
    gameId,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    expiresAt: now + FRIEND_ENTRY_TTL_MS,
  };

  state.friendPool = [nextEntry, ...pool]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_FRIEND_POOL_ENTRIES);
  writeState(state);

  res.json({
    ok: true,
    entry: {
      ...nextEntry,
      remainingMs: Math.max(0, nextEntry.expiresAt - now),
    },
  });
});

router.post("/ka/friends/leave", async (req, res) => {
  const currentSession = await resolveAuthenticatedSession(req);
  if (!currentSession) {
    res.status(401).json({ error: "Log in required." });
    return;
  }

  const state = readState();
  const now = Date.now();
  pruneExpiredFriendPoolEntries(state, now);
  const pool = sanitizeFriendPoolEntries(state.friendPool, now);
  const nextPool = pool.filter((entry) => entry.userId !== currentSession.userId);
  const removed = nextPool.length !== pool.length;

  state.friendPool = nextPool;
  writeState(state);

  res.json({ ok: true, removed });
});

router.get("/ka/job-preview", (req, res) => {
  try {
    const png = renderJobPreview(req.query as Record<string, string | string[] | undefined>);
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    res.send(png);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(404).json({ error: message });
  }
});

router.get("/ka/job-preview-by-name", (req, res) => {
  try {
    const png = renderJobPreviewByName(req.query as Record<string, string | string[] | undefined>);
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    res.send(png);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(404).json({ error: message });
  }
});

router.post("/ka/guides", async (req, res) => {
  const { title, author, docUrl, ownerToken } = req.body as {
    title?: string;
    author?: string;
    docUrl?: string;
    ownerToken?: string;
  };
  const cleanTitle = String(title ?? "").trim();
  const cleanDocUrl = String(docUrl ?? "").trim();
  const docId = extractGoogleDocId(cleanDocUrl);
  if (!cleanTitle || !docId) {
    res.status(400).json({ error: "A title and public Google Doc link are required." });
    return;
  }

  const state = readState();
  const currentSession = await resolveAuthenticatedSession(req);
  const now = Date.now();
  const guide: CommunityGuide = {
    id: crypto.randomUUID(),
    slug: uniqueGuideSlug(state, slugify(cleanTitle)),
    title: cleanTitle,
    author: String(author ?? "").trim(),
    docUrl: cleanDocUrl,
    docId,
    ownerToken: String(ownerToken ?? crypto.randomUUID()),
    ownerUserId: currentSession?.userId,
    createdAt: now,
    updatedAt: now,
    linkOverrides: sanitizeGuideLinkOverrides(undefined),
  };
  state.communityGuides = [guide, ...(state.communityGuides ?? [])];
  writeState(state);
  ensureGuideDocCached(docId);
  res.json({
    guide: {
      ...publicGuide(guide),
      editable: canManageGuide(currentSession, guide),
    },
  });
});

router.patch("/ka/guides/:id", async (req, res) => {
  const { ownerToken, title, linkOverrides } = req.body as {
    ownerToken?: string;
    title?: string;
    linkOverrides?: GuideLinkOverrides;
  };
  const state = readState();
  const currentSession = await resolveAuthenticatedSession(req);
  const guide = state.communityGuides.find((item) => item.id === req.params.id);
  if (!guide) {
    res.status(404).json({ error: "Guide not found." });
    return;
  }
  const canEditByToken = Boolean(ownerToken && ownerToken === guide.ownerToken);
  const canEditByAccount = canManageGuide(currentSession, guide);
  if (!canEditByToken && !canEditByAccount) {
    res.status(403).json({ error: "Only the submitter can edit this guide." });
    return;
  }
  if (!guide.ownerUserId && canEditByToken && currentSession?.userId) {
    guide.ownerUserId = currentSession.userId;
  }
  const hasTitle = Object.prototype.hasOwnProperty.call(req.body ?? {}, "title");
  const hasLinkOverrides = Object.prototype.hasOwnProperty.call(req.body ?? {}, "linkOverrides");
  if (!hasTitle && !hasLinkOverrides) {
    res.status(400).json({ error: "Nothing to update." });
    return;
  }
  if (hasTitle) {
    const cleanTitle = String(title ?? "").trim();
    if (!cleanTitle) {
      res.status(400).json({ error: "Title is required." });
      return;
    }
    guide.title = cleanTitle;
    guide.slug = uniqueGuideSlug(state, slugify(cleanTitle), guide.id);
  }
  if (hasLinkOverrides) {
    guide.linkOverrides = sanitizeGuideLinkOverrides(linkOverrides);
  }
  guide.updatedAt = Date.now();
  writeState(state);
  res.json({
    guide: {
      ...publicGuide(guide),
      editable: canManageGuide(currentSession, guide),
    },
  });
});

router.delete("/ka/guides/:id", async (req, res) => {
  const { ownerToken } = req.body as { ownerToken?: string };
  const state = readState();
  const currentSession = await resolveAuthenticatedSession(req);
  const guide = state.communityGuides.find((item) => item.id === req.params.id);
  if (!guide) {
    res.status(404).json({ error: "Guide not found." });
    return;
  }
  const canDeleteByToken = Boolean(ownerToken && ownerToken === guide.ownerToken);
  const canDeleteByAccount = canManageGuide(currentSession, guide);
  if (!canDeleteByToken && !canDeleteByAccount) {
    res.status(403).json({ error: "Only the submitter can remove this guide." });
    return;
  }
  state.communityGuides = state.communityGuides.filter((item) => item.id !== guide.id);
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/shared/overrides", (req, res) => {
  const { data, history } = req.body as { data: SharedState["overrides"]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.overrides = data ?? {};
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/shared/slots", (req, res) => {
  const { data, history } = req.body as { data: SharedState["slotAssignments"]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.slotAssignments = data ?? {};
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

// Serialize the entire read/edit/rollback operation. If two edits fail while
// the DB is offline, neither may inherit the previous uncommitted snapshot.
let pendingIconEdit = Promise.resolve();
async function persistEquipmentIcon(itemName: string, value: string | null, userName: string) {
  const previous = readState();
  const state = { ...previous, equipIcons: { ...previous.equipIcons } };
  const key = "equip:" + itemName;
  if (value !== null) state.equipIcons[key] = value;
  else if (baselineEquipIcons[key]) state.equipIcons[key] = baselineEquipIcons[key];
  else delete state.equipIcons[key];
  appendHistory(state, {
    userName, changeType: "equip-icon", itemName,
    description: (value === null ? "Reset icon for " : "Updated icon for ") + itemName,
  });
  const saved = writeState(state);
  if (await saved) return true;
  if (pendingWrite === saved && stateCache === state) {
    stateCache = previous;
    lastSharedStateSnapshot = serializeSharedState(previous);
    writeStateFile(previous);
  }
  return false;
}

// A single edit must not replace the other icons with a stale client snapshot.
// The original bulk PUT below remains available to existing clients.
router.patch("/ka/shared/icons/equip", async (req, res) => {
  if (!accountRequestFromWebsite(req)) { res.status(403).json({ error: "Edit icons on the website." }); return; }
  const { itemName, userName, value } = req.body ?? {};
  if (typeof itemName !== "string" || !itemName.trim() || itemName.length > 200 ||
      typeof userName !== "string" || !userName.trim() || userName.length > 200 ||
      (value !== null && (typeof value !== "string" ||
        !/^data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)))) {
    res.status(400).json({ error: "Expected a single equipment image or a reset." });
    return;
  }
  const saved = pendingIconEdit.then(() => persistEquipmentIcon(itemName.trim(), value, userName));
  pendingIconEdit = saved.then(() => undefined, () => undefined);
  if (!await saved) {
    res.status(503).json({ error: "Icon was not saved to the database." });
    return;
  }
  res.json({ ok: true });
});

router.put("/ka/shared/icons/equip", (req, res) => {
  const { data, history } = req.body as { data: SharedState["equipIcons"]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.equipIcons = data ?? {};
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/shared/icons/stat", (req, res) => {
  const { data, history } = req.body as { data: SharedState["statIcons"]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.statIcons = data ?? {};
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/shared/weapon-types", (req, res) => {
  const { data, history } = req.body as { data: SharedState["weaponTypes"]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.weaponTypes = data ?? {};
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/shared/weapon-categories", (req, res) => {
  const { data, history } = req.body as { data: SharedState["weaponCategories"]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.weaponCategories = Array.isArray(data) ? data : [];
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.post("/ka/shared/rename-user", (req, res) => {
  const { oldName, newName } = req.body as { oldName: string; newName: string };
  if (!oldName || !newName || oldName === newName) {
    return res.status(400).json({ error: "oldName and newName must differ and be non-empty" });
  }
  const state = readState();
  state.history = state.history.map((e) => e.userName === oldName ? { ...e, userName: newName } : e);
  writeState(state);
  return res.json({ ok: true });
});

// ─── Monsters ─────────────────────────────────────────────────────────────────

router.get("/ka/monsters", (_req, res) => {
  res.json(readState().monsters);
});

router.put("/ka/monsters", (req, res) => {
  const { data, history } = req.body as { data: SharedState["monsters"]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.monsters = data ?? {};
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

// ─── Weekly Conquest ──────────────────────────────────────────────────────────

router.get("/ka/weekly-conquest", (_req, res) => {
  res.json(readState().weeklyConquest);
});

router.put("/ka/weekly-conquest", (req, res) => {
  const { data, history } = req.body as { data: WeeklyConquest; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.weeklyConquest = data ?? null;
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

// ─── Community Sightings ──────────────────────────────────────────────────────

router.get("/ka/community-sightings", (_req, res) => {
  res.json(readState().communitySightings ?? {});
});

router.put("/ka/community-sightings", (req, res) => {
  const { data } = req.body as { data: Record<string, CommunitySighting[]> };
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return res.status(400).json({ error: "data must be an object" });
  }
  const state = readState();
  state.communitySightings = data;
  writeState(state);
  return res.json({ ok: true });
});

// ─── Jobs ─────────────────────────────────────────────────────────────────────

router.get("/ka/jobs", (_req, res) => {
  res.json(readState().jobs);
});

router.put("/ka/jobs", (req, res) => {
  const { data, history } = req.body as { data: SharedState["jobs"]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.jobs = data ?? {};
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/skills", (req, res) => {
  const { data, history } = req.body as { data: SharedState["skills"]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.skills = data && typeof data === "object" ? data : {};
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/pairs", (req, res) => {
  const { data, history } = req.body as { data: SharedPair[]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.pairs = Array.isArray(data) ? data : [];
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/marriage-matcher", (req, res) => {
  const { data, history } = req.body as {
    data: SharedState["marriageMatcher"];
    history?: Omit<HistoryEntry, "id" | "timestamp">;
  };
  const state = readState();
  state.marriageMatcher = data ?? null;
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/marriage-matcher/rank-slots", (req, res) => {
  const { data } = req.body as { data: MarriageMatcherState["rankSlots"] };
  const state = readState();
  if (!state.marriageMatcher) {
    state.marriageMatcher = {
      rankSlots: [],
      lockedPairs: [],
      desiredChildren: [],
      targetChildTypeFilter: "all",
      targetExclusiveFilter: "all",
      targetIncludeJobs: [],
      targetExcludeJobs: [],
      updatedAt: Date.now(),
    };
  }
  state.marriageMatcher.rankSlots = Array.isArray(data) ? data : [];
  state.marriageMatcher.updatedAt = Date.now();
  writeState(state);
  res.json({ ok: true });
});

router.put("/ka/loadouts", (req, res) => {
  const { data } = req.body as { data: Loadout[] };
  const state = readState();
  state.loadouts = Array.isArray(data) ? data : [];
  state.loadoutsUpdatedAt = Date.now();
  writeState(state);
  res.json({ ok: true });
});

async function resolveGameProfileScope(req: Request, userId: string): Promise<string> {
  const id = req.query.gameAccountId;
  if (id === undefined || id === "primary") return userId;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id) || !dbModule) throw new Error("Invalid game account.");
  const [user] = await dbModule.db.select({ accounts: dbModule.usersTable.gameAccounts }).from(dbModule.usersTable).where(eq(dbModule.usersTable.id, userId));
  if (!user?.accounts?.some((account) => account.id === id)) throw new Error("Game account does not belong to this profile.");
  return `${userId}:game:${id}`;
}

// Private, explicit saves. Each roster is one small row; battles and replay events never reach this API.
router.get("/ka/account-player-profile", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    const session = await resolveAuthenticatedSession(req);
    if (!session) { res.status(401).json({ error: "Log in to access your player profile." }); return; }
    if (!dbModule) { res.status(503).json({ error: "Account profile saves are unavailable." }); return; }
    const scope = await resolveGameProfileScope(req, session.userId);
    const key = `${ACCOUNT_PLAYER_PROFILE_PREFIX}${scope}`;
    const rows = await dbModule.db.select({ value: dbModule.appStateTable.value })
      .from(dbModule.appStateTable).where(eq(dbModule.appStateTable.key, key)).limit(1);
    const envelope = rows.length ? readAccountPlayerProfileEnvelope(rows[0].value) : null;
    res.json({ profile: envelope?.profile ?? null, revision: envelope?.revision ?? null, accountId: scope });
  } catch (error) {
    console.error("account-player-profile: read failed", error);
    res.status(503).json({ error: "Could not load your account player profile." });
  }
});

router.put("/ka/account-player-profile", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    if (!accountRequestFromWebsite(req)) { res.status(403).json({ error: "Account saves require the website." }); return; }
    const session = await resolveAuthenticatedSession(req);
    if (!session) { res.status(401).json({ error: "Log in to save your player profile." }); return; }
    if (!dbModule) { res.status(503).json({ error: "Account profile saves are unavailable." }); return; }
    const scope = await resolveGameProfileScope(req, session.userId);
    const input = req.body as Record<string, unknown> | undefined;
    if (!isRecord(input) || input.expectedAccountId !== scope) {
      res.status(403).json({ error: "Your login changed. Refresh account sync before saving." }); return;
    }
    if (!isRecord(input) || (input.revision !== null && typeof input.revision !== "string") || !isAccountPlayerProfile(input.profile)) {
      res.status(400).json({ error: "The player profile or revision is invalid." }); return;
    }
    if (Buffer.byteLength(JSON.stringify(input), "utf8") > ACCOUNT_PLAYER_PROFILE_MAX_BYTES) {
      res.status(413).json({ error: "The player profile is too large to save." }); return;
    }
    const key = `${ACCOUNT_PLAYER_PROFILE_PREFIX}${scope}`;
    const revision = crypto.randomUUID();
    const envelope: AccountPlayerProfileEnvelope = { revision, profile: input.profile };
    const updatedAt = new Date();
    if (input.revision === null) {
      const inserted = await dbModule.db.insert(dbModule.appStateTable).values({
        key, value: envelope as unknown as Record<string, unknown>, updatedAt,
      }).onConflictDoNothing({ target: dbModule.appStateTable.key }).returning({ key: dbModule.appStateTable.key });
      if (inserted.length) { res.json({ profile: envelope.profile, revision, accountId: scope }); return; }
    } else {
      const updated = await dbModule.db.update(dbModule.appStateTable).set({
        value: envelope as unknown as Record<string, unknown>, updatedAt,
      }).where(and(eq(dbModule.appStateTable.key, key), sql`${dbModule.appStateTable.value}->>'revision' = ${input.revision}`))
        .returning({ key: dbModule.appStateTable.key });
      if (updated.length) { res.json({ profile: envelope.profile, revision, accountId: scope }); return; }
    }
    const currentRows = await dbModule.db.select({ value: dbModule.appStateTable.value })
      .from(dbModule.appStateTable).where(eq(dbModule.appStateTable.key, key)).limit(1);
    const current = currentRows.length ? readAccountPlayerProfileEnvelope(currentRows[0].value) : null;
    res.status(409).json({ profile: current?.profile ?? null, revision: current?.revision ?? null, accountId: scope });
  } catch (error) {
    console.error("account-player-profile: save failed", error);
    res.status(503).json({ error: "Could not save your account player profile." });
  }
});

router.get("/ka/account-rosters", async (req, res) => {
  try {
    if (!accountRequestFromWebsite(req)) { res.status(403).json({ error: "Account saves require the website." }); return; }
    const session = await resolveAuthenticatedSession(req);
    if (!session) { res.status(401).json({ error: "Log in to access account loadouts." }); return; }
    if (!dbModule) { res.status(503).json({ error: "Account saves are unavailable." }); return; }
    const prefix = `${ACCOUNT_ROSTER_PREFIX}${session.userId}:`;
    const rows = await dbModule.db
      .select({ value: dbModule.appStateTable.value, updatedAt: dbModule.appStateTable.updatedAt })
      .from(dbModule.appStateTable)
      .where(like(dbModule.appStateTable.key, `${prefix}%`));
    res.json({ rosters: rows.map((row) => ({ ...row.value, updatedAt: row.updatedAt })).sort((a, b) =>
      new Date(String(b.updatedAt)).getTime() - new Date(String(a.updatedAt)).getTime()) });
  } catch (error) {
    console.error("account-rosters: read failed", error);
    res.status(503).json({ error: "Could not load account loadouts." });
  }
});

router.post("/ka/account-rosters", async (req, res) => {
  try {
    if (!accountRequestFromWebsite(req)) { res.status(403).json({ error: "Account saves require the website." }); return; }
    const session = await resolveAuthenticatedSession(req);
    if (!session) { res.status(401).json({ error: "Log in to save to your account." }); return; }
    if (!dbModule) { res.status(503).json({ error: "Account saves are unavailable." }); return; }
    const input = req.body as Record<string, unknown> | undefined;
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    const encounterId = input?.encounterId;
    const characters = input?.characters;
    const consumables = input?.consumables;
    const itemStock = consumables && typeof consumables === "object" && !Array.isArray(consumables)
      ? (consumables as Record<string, unknown>).itemStock : undefined;
    const partyBonus = input?.partyBonus;
    const residentStatItems = input?.residentStatItems;
    if (!name || name.length > 80 || !Number.isInteger(encounterId) || Number(encounterId) < 0 || Number(encounterId) > 19 ||
        !Array.isArray(characters) || characters.length < 1 || characters.length > 40 ||
        !characters.every((character) => character && typeof character === "object" && !Array.isArray(character) &&
          Array.isArray(character.skills) && Array.isArray(character.equipment)) ||
        !consumables || typeof consumables !== "object" || Array.isArray(consumables) ||
        !Number.isInteger((consumables as Record<string, unknown>).holyHerbStock) ||
        Number((consumables as Record<string, unknown>).holyHerbStock) < 0 ||
        !itemStock || typeof itemStock !== "object" || Array.isArray(itemStock) ||
        (residentStatItems !== undefined && (!residentStatItems || typeof residentStatItems !== "object" || Array.isArray(residentStatItems))) ||
        (partyBonus !== undefined && (!Number.isInteger(partyBonus) || Number(partyBonus) < 0 || Number(partyBonus) > 999))) {
      res.status(400).json({ error: "This loadout is incomplete or invalid." }); return;
    }
    const roster = { id: crypto.randomUUID(), name, encounterId, characters, consumables,
      ...(partyBonus === undefined ? {} : { partyBonus }),
      ...(residentStatItems === undefined ? {} : { residentStatItems }) };
    if (Buffer.byteLength(JSON.stringify(roster), "utf8") > ACCOUNT_ROSTER_MAX_BYTES) {
      res.status(413).json({ error: "This loadout is too large to save to the account." }); return;
    }
    const prefix = `${ACCOUNT_ROSTER_PREFIX}${session.userId}:`;
    const existing = await dbModule.db.select({ key: dbModule.appStateTable.key })
      .from(dbModule.appStateTable).where(like(dbModule.appStateTable.key, `${prefix}%`));
    if (existing.length >= ACCOUNT_ROSTER_LIMIT) {
      res.status(409).json({ error: `An account can hold up to ${ACCOUNT_ROSTER_LIMIT} loadouts. Delete one to save another.` }); return;
    }
    const updatedAt = new Date();
    await dbModule.db.insert(dbModule.appStateTable).values({
      key: `${prefix}${roster.id}`, value: roster as Record<string, unknown>, updatedAt,
    });
    res.status(201).json({ roster: { ...roster, updatedAt } });
  } catch (error) {
    console.error("account-rosters: save failed", error);
    res.status(503).json({ error: "Could not save the loadout to your account." });
  }
});

router.delete("/ka/account-rosters/:id", async (req, res) => {
  try {
    if (!accountRequestFromWebsite(req)) { res.status(403).json({ error: "Account saves require the website." }); return; }
    const session = await resolveAuthenticatedSession(req);
    if (!session) { res.status(401).json({ error: "Log in to delete an account loadout." }); return; }
    if (!dbModule) { res.status(503).json({ error: "Account saves are unavailable." }); return; }
    const id = String(req.params.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) { res.status(400).json({ error: "Invalid loadout ID." }); return; }
    await dbModule.db.delete(dbModule.appStateTable)
      .where(eq(dbModule.appStateTable.key, `${ACCOUNT_ROSTER_PREFIX}${session.userId}:${id}`));
    res.json({ ok: true });
  } catch (error) {
    console.error("account-rosters: delete failed", error);
    res.status(503).json({ error: "Could not delete the account loadout." });
  }
});

router.put("/ka/loadout-box-setups", (req, res) => {
  const { data, history } = req.body as { data: unknown[]; history?: Omit<HistoryEntry, "id" | "timestamp"> };
  const state = readState();
  state.loadoutBoxSetups = Array.isArray(data) ? data : [];
  state.loadoutBoxSetupsUpdatedAt = Date.now();
  if (history) appendHistory(state, history);
  writeState(state);
  res.json({ ok: true });
});

router.post("/ka/loadout-box-setups/share", (req, res) => {
  const { setup } = req.body as { setup?: unknown };
  if (!setup || typeof setup !== "object") {
    res.status(400).json({ error: "setup is required" });
    return;
  }
  const state = readState();
  const id = crypto.randomBytes(6).toString("base64url");
  const now = Date.now();
  state.loadoutBoxSetupShares[id] = { id, setup, createdAt: now, updatedAt: now };
  writeState(state);
  res.json({ id });
});

router.get("/ka/loadout-box-setups/share/:id", (req, res) => {
  const state = readState();
  const share = state.loadoutBoxSetupShares[req.params.id];
  if (!share) {
    res.status(404).json({ error: "Shared setup not found" });
    return;
  }
  res.json(share);
});

// ─── Device Sync (persisted) ──────────────────────────────────────────────────

router.get("/ka/sync/devices", (_req, res) => {
  const state = readState();
  const currentDeviceId = typeof _req.query.currentDeviceId === "string" ? _req.query.currentDeviceId : "";
  const devices = normalizeSyncedDevices(state.syncedDevices);
  const currentDevice = findDeviceById(devices, currentDeviceId);
  if (!currentDevice) {
    return res.json([]);
  }

  const groupDevices = getGroupDevices(devices, currentDevice.syncGroupId || currentDevice.id);
  return res.json(groupDevices);
});

router.post("/ka/sync/generate", (req, res) => {
  const { name, currentDeviceId } = req.body as { name?: string; currentDeviceId?: string | null };
  const state = readState();
  const devices = normalizeSyncedDevices(state.syncedDevices);

  const existing = findDeviceById(devices, currentDeviceId);
  let device: SyncedDevice;
  if (!existing) {
    device = {
      id: crypto.randomUUID(),
      name: (name ?? "").trim() || "Unnamed Device",
      createdAt: Date.now(),
      syncGroupId: crypto.randomUUID(),
    };
    devices.push(device);
  } else {
    device = typeof name === "string" && name.trim()
      ? { ...existing, name: name.trim() }
      : existing;
    const index = devices.findIndex((entry) => entry.id === device.id);
    devices[index] = device;
  }

  let code = generateSyncCode();
  while (syncCodes.has(code)) {
    code = generateSyncCode();
  }

  const expiresAt = Date.now() + 5 * 60 * 1000;
  syncCodes.set(code, { expiresAt, sourceDeviceId: device.id });
  state.syncedDevices = devices;
  writeState(state);

  res.json({
    ok: true,
    code,
    expiresAt,
    currentDeviceId: device.id,
    device,
  });
});

router.post("/ka/sync/redeem", (req, res) => {
  const { code, name, currentDeviceId } = req.body as {
    code: string;
    name?: string;
    currentDeviceId?: string | null;
  };

  const normalizedCode = (code ?? "").trim().toUpperCase();
  const record = syncCodes.get(normalizedCode);
  if (!record || record.expiresAt <= Date.now()) {
    if (record && record.expiresAt <= Date.now()) {
      syncCodes.delete(normalizedCode);
    }
    return res.status(400).json({ ok: false, message: "Invalid or expired code." });
  }

  const state = readState();
  const devices = normalizeSyncedDevices(state.syncedDevices);
  const sourceDevice = findDeviceById(devices, record.sourceDeviceId);
  if (!sourceDevice) {
    syncCodes.delete(normalizedCode);
    return res.status(400).json({ ok: false, error: "That code is no longer valid." });
  }

  const existing = findDeviceById(devices, currentDeviceId);
  let device: SyncedDevice;
  if (!existing) {
    device = {
      id: crypto.randomUUID(),
      name: (name ?? "").trim() || "Unnamed Device",
      createdAt: Date.now(),
      syncGroupId: sourceDevice.syncGroupId || sourceDevice.id,
    };
  } else {
    device = typeof name === "string" && name.trim()
      ? { ...existing, name: name.trim(), syncGroupId: sourceDevice.syncGroupId || sourceDevice.id }
      : { ...existing, syncGroupId: sourceDevice.syncGroupId || sourceDevice.id };
  }

  const upsert = (d: SyncedDevice) => {
    const idx = devices.findIndex((x) => x.id === d.id);
    if (idx >= 0) devices[idx] = d;
    else devices.push(d);
  };

  upsert(device);
  syncCodes.delete(normalizedCode);
  state.syncedDevices = devices;
  writeState(state);

  return res.json({
    ok: true,
    message: "Device linked successfully.",
    currentDeviceId: device.id,
    device,
  });
});

router.delete("/ka/sync/device/:id", (req, res) => {
  const state = readState();
  const currentDeviceId = typeof req.query.currentDeviceId === "string" ? req.query.currentDeviceId : "";
  const devices = normalizeSyncedDevices(state.syncedDevices);
  const currentDevice = findDeviceById(devices, currentDeviceId);
  const targetDevice = findDeviceById(devices, req.params.id);

  if (!currentDevice || !targetDevice) {
    return res.status(404).json({ error: "Device not found." });
  }

  if ((currentDevice.syncGroupId || currentDevice.id) !== (targetDevice.syncGroupId || targetDevice.id)) {
    return res.status(403).json({ error: "You can only remove devices from your linked group." });
  }

  state.syncedDevices = devices.filter((device) => device.id !== req.params.id);
  writeState(state);
  return res.json({ ok: true });
});

export default router;
