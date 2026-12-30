import { writeStore } from './safeJson.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT_DIR } from './env.mjs';

const DATA_DIR = path.join(ROOT_DIR, 'data');
const OPS_PATH = path.join(DATA_DIR, 'ops-store.json');

const DEFAULT_OPS = {
  dailyTasks: [],
  listingProgress: {}, // { [`${site}_${asin}`]: { stage, mainImgOk, galleryOk, aplusOk, videoOk, seoOk, assignee, note, updatedAt } }
  shipmentOverrides: {}, // { [shipmentId]: { transitDays: 30, note: '', updatedAt } }
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadOpsStore() {
  ensureDir();
  if (!fs.existsSync(OPS_PATH)) {
    return structuredClone(DEFAULT_OPS);
  }
  try {
    const raw = JSON.parse(fs.readFileSync(OPS_PATH, 'utf-8'));
    return {
      dailyTasks: Array.isArray(raw.dailyTasks) ? raw.dailyTasks : [],
      listingProgress: raw.listingProgress && typeof raw.listingProgress === 'object' ? raw.listingProgress : {},
      shipmentOverrides: raw.shipmentOverrides && typeof raw.shipmentOverrides === 'object' ? raw.shipmentOverrides : {},
    };
  } catch {
    return structuredClone(DEFAULT_OPS);
  }
}

export function saveOpsStore(store) {
  ensureDir();
  writeStore(OPS_PATH, store);
  return store;
}

export function upsertDailyTask(payload) {
  const store = loadOpsStore();
  const now = new Date().toISOString();
  if (payload.deleteId) {
    store.dailyTasks = store.dailyTasks.filter((t) => t.id !== payload.deleteId);
    saveOpsStore(store);
    return store;
  }
  if (payload.id) {
    const idx = store.dailyTasks.findIndex((t) => t.id === payload.id);
    if (idx !== -1) {
      const prev = store.dailyTasks[idx];
      const nextStatus = payload.status || prev.status;
      store.dailyTasks[idx] = {
        ...prev,
        ...payload,
        completedAt: nextStatus === 'done' ? (prev.completedAt || now) : null,
        updatedAt: now,
      };
      saveOpsStore(store);
      return store;
    }
  }
  const task = {
    id: crypto.randomUUID().slice(0, 10),
    date: payload.date || now.slice(0, 10),
    site: payload.site || 'US',
    asin: payload.asin || '',
    msku: payload.msku || '',
    model: payload.model || '',
    principal: payload.principal || '',
    category: payload.category || '常规复盘',
    title: String(payload.title || '').trim(),
    note: String(payload.note || '').trim(),
    reviewResult: String(payload.reviewResult || '').trim(),
    status: payload.status || 'todo',
    baseline: payload.baseline || null, // { dailyVel, cvr, acos, orderMargin, availStock, price }
    createdAt: now,
    completedAt: payload.status === 'done' ? now : null,
    updatedAt: now,
  };
  if (task.title) {
    store.dailyTasks.unshift(task);
    saveOpsStore(store);
  }
  return store;
}

export function updateListingProgress({ key, patch }) {
  const store = loadOpsStore();
  if (!key) return store;
  const prev = store.listingProgress[key] || {
    stage: 'not_started',
    mainImgOk: false,
    galleryOk: false,
    aplusOk: false,
    videoOk: false,
    seoOk: false,
    assignee: '',
    note: '',
  };
  store.listingProgress[key] = {
    ...prev,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  saveOpsStore(store);
  return store;
}

export function updateShipmentOverride({ shipmentId, transitDays, note }) {
  const store = loadOpsStore();
  if (!shipmentId) return store;
  if (transitDays === null || transitDays === '') {
    delete store.shipmentOverrides[shipmentId];
  } else {
    store.shipmentOverrides[shipmentId] = {
      transitDays: Math.max(1, Math.min(120, Number(transitDays) || 30)),
      note: String(note || '').trim(),
      updatedAt: new Date().toISOString(),
    };
  }
  saveOpsStore(store);
  return store;
}
