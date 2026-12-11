import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Analysis } from '../shared/types';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'accelguard.json');

interface DbFile {
  meta: {
    version: string;
    seededAt: string | null;
    updatedAt: string;
  };
  analyses: Analysis[];
}

let db: DbFile = {
  meta: { version: '0.1.0', seededAt: null, updatedAt: new Date().toISOString() },
  analyses: [],
};

let writeQueue: Promise<void> = Promise.resolve();

async function persist(): Promise<void> {
  writeQueue = writeQueue.then(async () => {
    db.meta.updatedAt = new Date().toISOString();
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${DB_FILE}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(db, null, 2), 'utf8');
    await fs.rename(tmp, DB_FILE);
  });
  return writeQueue;
}

export async function initStore(seed: () => Analysis[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DbFile>;
    if (!Array.isArray(parsed.analyses)) throw new Error('Invalid store shape');
    db = {
      meta: {
        version: '0.1.0',
        seededAt: parsed.meta?.seededAt ?? null,
        updatedAt: parsed.meta?.updatedAt ?? new Date().toISOString(),
      },
      analyses: parsed.analyses,
    };
  } catch (error) {
    const isMissing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    if (!isMissing) {
      const backup = `${DB_FILE}.corrupt-${Date.now()}`;
      await fs.rename(DB_FILE, backup).catch(() => undefined);
      console.warn(`[store] Could not read existing store; backed up to ${backup}`);
    }
    const analyses = seed();
    db = {
      meta: { version: '0.1.0', seededAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      analyses,
    };
    await persist();
    console.log(`[store] Initialized with ${analyses.length} demonstration analyses.`);
  }
}

export function listAnalyses(): Analysis[] {
  return [...db.analyses].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function getAnalysis(id: string): Analysis | undefined {
  return db.analyses.find((analysis) => analysis.id === id);
}

export async function addAnalysis(analysis: Analysis): Promise<Analysis> {
  db.analyses.push(analysis);
  await persist();
  return analysis;
}

export async function updateAnalysis(id: string, updater: (analysis: Analysis) => Analysis): Promise<Analysis | undefined> {
  const index = db.analyses.findIndex((analysis) => analysis.id === id);
  if (index === -1) return undefined;
  db.analyses[index] = updater(db.analyses[index]);
  await persist();
  return db.analyses[index];
}

export async function deleteAnalysis(id: string): Promise<boolean> {
  const before = db.analyses.length;
  db.analyses = db.analyses.filter((analysis) => analysis.id !== id);
  if (db.analyses.length === before) return false;
  await persist();
  return true;
}

export async function clearAnalyses(): Promise<void> {
  db.analyses = [];
  await persist();
}

export async function replaceWithDemo(seed: () => Analysis[]): Promise<Analysis[]> {
  db.analyses = seed();
  db.meta.seededAt = new Date().toISOString();
  await persist();
  return listAnalyses();
}

export function storeMeta(): DbFile['meta'] {
  return { ...db.meta };
}
