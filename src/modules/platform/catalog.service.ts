import crypto from 'crypto';
import { getAdminDb } from '../../config/firebaseAdmin.js';
import { COLLECTIONS } from '../../repositories/collections.js';
import {
  getRawPlatformCatalog,
  savePlatformCatalog,
} from '../../repositories/system.repository.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  INTENTION_TARIFFS,
  PAYMENT_SIMULATION_CONFIG,
  resolveIntentionTariff,
  type IntentionTariffItem,
} from '../payments/payment.config.js';
import type {
  CatalogCategory,
  CatalogOptionItem,
  PlatformCatalogEntity,
} from './platform.types.js';

const DEFAULT_MESSE_TYPES: Array<{ code: string; label: string }> = [
  { code: 'MESSE_PAROISSIALE', label: 'Messe paroissiale' },
  { code: 'MESSE_DOMINICALE', label: 'Messe dominicale' },
  { code: 'MESSE_ACTION_GRACE', label: 'Messe d’action de grâce' },
  { code: 'MESSE_REQUIEM', label: 'Messe de requiem' },
  { code: 'MESSE_MATINALE', label: 'Messe matinale' },
  { code: 'SOLENNITE_FETE', label: 'Solennité / Fête' },
];

const DEFAULT_ANNONCE_TYPES: Array<{ code: string; label: string }> = [
  { code: 'evenement', label: 'Événement' },
  { code: 'Deces', label: 'Décès' },
  { code: 'Communique', label: 'Communiqué' },
  { code: 'Solennite', label: 'Solennité' },
];

const CACHE_TTL_MS = 10_000;
let cachedCatalog: { expiresAt: number; data: PlatformCatalogEntity } | null = null;

function buildDefaultCatalog(): PlatformCatalogEntity {
  const now = new Date().toISOString();
  return {
    intentionTypes: INTENTION_TARIFFS.map((t) => ({
      id: `cat-int-${t.code.toLowerCase()}`,
      code: t.code,
      label: t.label,
      amount: t.amount,
      currency: 'XOF',
      isActive: true,
      isSystem: true,
      createdAt: now,
      updatedAt: now,
    })),
    messeTypes: DEFAULT_MESSE_TYPES.map((m) => ({
      id: `cat-mes-${m.code.toLowerCase()}`,
      code: m.code,
      label: m.label,
      isActive: true,
      isSystem: true,
      createdAt: now,
      updatedAt: now,
    })),
    annonceTypes: DEFAULT_ANNONCE_TYPES.map((a) => ({
      id: `cat-ann-${a.code.toLowerCase()}`,
      code: a.code,
      label: a.label,
      isActive: true,
      isSystem: true,
      createdAt: now,
      updatedAt: now,
    })),
    updatedAt: now,
  };
}

function normalizeCodeFromLabel(label: string, preserveMixedCase = false): string {
  const ascii = String(label || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = ascii || `OPT_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  return (preserveMixedCase ? base : base.toUpperCase()).slice(0, 60);
}

function normalizeOptionItem(raw: Partial<CatalogOptionItem>, category: CatalogCategory): CatalogOptionItem {
  const now = new Date().toISOString();
  const label = String(raw.label || '').trim().slice(0, 120) || 'Option';
  const code =
    String(raw.code || '').trim().slice(0, 60) ||
    normalizeCodeFromLabel(label, category === 'annonceTypes');
  const item: CatalogOptionItem = {
    id: String(raw.id || '').trim() || `cat-${crypto.randomUUID().slice(0, 10)}`,
    code,
    label,
    isActive: typeof raw.isActive === 'boolean' ? raw.isActive : true,
    isSystem: Boolean(raw.isSystem),
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
  };
  if (category === 'intentionTypes') {
    const amt = Number(raw.amount);
    item.amount =
      Number.isFinite(amt) && amt >= PAYMENT_SIMULATION_CONFIG.minAmountXof
        ? Math.round(amt)
        : PAYMENT_SIMULATION_CONFIG.defaultAmountXof;
    item.currency = 'XOF';
  }
  return item;
}

export function invalidateCatalogCache() {
  cachedCatalog = null;
}

export async function getPlatformCatalog(): Promise<PlatformCatalogEntity> {
  if (cachedCatalog && cachedCatalog.expiresAt > Date.now()) {
    return cachedCatalog.data;
  }

  const defaults = buildDefaultCatalog();
  const raw = await getRawPlatformCatalog();

  if (!raw) {
    await savePlatformCatalog(defaults).catch(() => {});
    cachedCatalog = { expiresAt: Date.now() + CACHE_TTL_MS, data: defaults };
    return defaults;
  }

  const catalog: PlatformCatalogEntity = {
    intentionTypes:
      Array.isArray(raw.intentionTypes) && raw.intentionTypes.length > 0
        ? raw.intentionTypes.map((i) => normalizeOptionItem(i, 'intentionTypes'))
        : defaults.intentionTypes,
    messeTypes:
      Array.isArray(raw.messeTypes) && raw.messeTypes.length > 0
        ? raw.messeTypes.map((i) => normalizeOptionItem(i, 'messeTypes'))
        : defaults.messeTypes,
    annonceTypes:
      Array.isArray(raw.annonceTypes) && raw.annonceTypes.length > 0
        ? raw.annonceTypes.map((i) => normalizeOptionItem(i, 'annonceTypes'))
        : defaults.annonceTypes,
    updatedAt: raw.updatedAt || defaults.updatedAt,
  };

  cachedCatalog = { expiresAt: Date.now() + CACHE_TTL_MS, data: catalog };
  return catalog;
}

export async function getActiveIntentionTariffs(): Promise<IntentionTariffItem[]> {
  const catalog = await getPlatformCatalog();
  const active = catalog.intentionTypes.filter((t) => t.isActive);
  const source = active.length > 0 ? active : catalog.intentionTypes;
  return source.map((t) => ({
    code: t.code,
    label: t.label,
    amount: t.amount ?? PAYMENT_SIMULATION_CONFIG.defaultAmountXof,
    currency: 'XOF',
  }));
}

export async function getAllIntentionTariffs(): Promise<IntentionTariffItem[]> {
  const catalog = await getPlatformCatalog();
  return catalog.intentionTypes.map((t) => ({
    code: t.code,
    label: t.label,
    amount: t.amount ?? PAYMENT_SIMULATION_CONFIG.defaultAmountXof,
    currency: 'XOF',
  }));
}

export async function resolveIntentionTariffFromCatalog(
  intentionType?: string,
  objet?: string
): Promise<IntentionTariffItem> {
  const catalog = await getPlatformCatalog();
  const cleanType = String(intentionType || '').trim().toUpperCase();
  const matched = catalog.intentionTypes.find(
    (t) => t.code.toUpperCase() === cleanType || t.label.toUpperCase() === cleanType
  );
  if (matched) {
    return {
      code: matched.code,
      label: matched.label,
      amount: matched.amount ?? PAYMENT_SIMULATION_CONFIG.defaultAmountXof,
      currency: 'XOF',
    };
  }
  return resolveIntentionTariff(intentionType, objet);
}

export async function getActiveMesseTypes(): Promise<string[]> {
  const catalog = await getPlatformCatalog();
  const active = catalog.messeTypes.filter((m) => m.isActive);
  const source = active.length > 0 ? active : catalog.messeTypes;
  return source.map((m) => m.label);
}

export async function getActiveAnnonceTypeOptions(): Promise<Array<{ code: string; label: string }>> {
  const catalog = await getPlatformCatalog();
  const active = catalog.annonceTypes.filter((a) => a.isActive);
  const source = active.length > 0 ? active : catalog.annonceTypes;
  return source.map((a) => ({ code: a.code, label: a.label }));
}

export async function getAnnonceTypeLabelsMap(): Promise<Record<string, string>> {
  const catalog = await getPlatformCatalog();
  const map: Record<string, string> = {};
  for (const item of catalog.annonceTypes) {
    map[item.code] = item.label;
  }
  return map;
}

export async function addCatalogOption(input: {
  actorUserId: string;
  actorEmail: string;
  category: CatalogCategory;
  label: string;
  code?: string;
  amount?: number | string;
}): Promise<{ ok: true; item: CatalogOptionItem; catalog: PlatformCatalogEntity } | { ok: false; status: number; error: string }> {
  const cleanLabel = String(input.label || '').trim().slice(0, 120);
  if (cleanLabel.length < 2) {
    return { ok: false, status: 400, error: 'Le libellé doit contenir au moins 2 caractères.' };
  }

  const catalog = await getPlatformCatalog();
  const list = catalog[input.category];

  const candidateCode = String(input.code || '').trim()
    ? normalizeCodeFromLabel(String(input.code), input.category === 'annonceTypes')
    : normalizeCodeFromLabel(cleanLabel, input.category === 'annonceTypes');

  const dup = list.find(
    (item) =>
      item.label.toLowerCase() === cleanLabel.toLowerCase() ||
      item.code.toLowerCase() === candidateCode.toLowerCase()
  );
  if (dup) {
    return {
      ok: false,
      status: 409,
      error: `Une option avec ce libellé ou ce code existe déjà (« ${dup.label} »).`,
    };
  }

  let parsedAmount: number | undefined;
  if (input.category === 'intentionTypes') {
    const amt = Number(input.amount);
    if (
      !Number.isFinite(amt) ||
      !Number.isInteger(amt) ||
      amt < PAYMENT_SIMULATION_CONFIG.minAmountXof ||
      amt > PAYMENT_SIMULATION_CONFIG.maxAmountXof
    ) {
      return {
        ok: false,
        status: 400,
        error: `Le montant doit être un entier compris entre ${PAYMENT_SIMULATION_CONFIG.minAmountXof} et ${PAYMENT_SIMULATION_CONFIG.maxAmountXof} XOF.`,
      };
    }
    parsedAmount = amt;
  }

  const now = new Date().toISOString();
  const newItem: CatalogOptionItem = {
    id: `cat-${crypto.randomUUID().slice(0, 10)}`,
    code: candidateCode,
    label: cleanLabel,
    ...(parsedAmount !== undefined ? { amount: parsedAmount, currency: 'XOF' as const } : {}),
    isActive: true,
    isSystem: false,
    createdAt: now,
    updatedAt: now,
  };

  catalog[input.category] = [...list, newItem];
  catalog.updatedAt = now;
  await savePlatformCatalog(catalog);
  invalidateCatalogCache();

  await recordAuditLog({
    actorUserId: input.actorUserId,
    actorEmail: input.actorEmail,
    scope: 'GLOBAL',
    parishId: null,
    action: 'CATALOG_OPTION_CREATED',
    targetType: 'CATALOG',
    targetId: newItem.id,
    summary: `Ajout option [${input.category}] : « ${newItem.label} » (${newItem.code}).`,
  });

  return { ok: true, item: newItem, catalog };
}

export async function updateCatalogOption(input: {
  actorUserId: string;
  actorEmail: string;
  category: CatalogCategory;
  itemId: string;
  label?: string;
  amount?: number | string;
  isActive?: boolean;
}): Promise<{ ok: true; item: CatalogOptionItem; catalog: PlatformCatalogEntity } | { ok: false; status: number; error: string }> {
  const catalog = await getPlatformCatalog();
  const list = catalog[input.category];
  const idx = list.findIndex((i) => i.id === input.itemId || i.code === input.itemId);
  if (idx === -1) {
    return { ok: false, status: 404, error: 'Option introuvable.' };
  }

  const item = { ...list[idx] };

  if (typeof input.label === 'string') {
    const cleanLabel = input.label.trim().slice(0, 120);
    if (cleanLabel.length < 2) {
      return { ok: false, status: 400, error: 'Le libellé doit contenir au moins 2 caractères.' };
    }
    const dup = list.find(
      (other) => other.id !== item.id && other.label.toLowerCase() === cleanLabel.toLowerCase()
    );
    if (dup) {
      return { ok: false, status: 409, error: `Le libellé « ${cleanLabel} » existe déjà.` };
    }
    item.label = cleanLabel;
  }

  if (input.category === 'intentionTypes' && input.amount !== undefined && input.amount !== '') {
    const amt = Number(input.amount);
    if (
      !Number.isFinite(amt) ||
      !Number.isInteger(amt) ||
      amt < PAYMENT_SIMULATION_CONFIG.minAmountXof ||
      amt > PAYMENT_SIMULATION_CONFIG.maxAmountXof
    ) {
      return {
        ok: false,
        status: 400,
        error: `Le montant doit être compris entre ${PAYMENT_SIMULATION_CONFIG.minAmountXof} et ${PAYMENT_SIMULATION_CONFIG.maxAmountXof} XOF.`,
      };
    }
    item.amount = amt;
    item.currency = 'XOF';
  }

  if (typeof input.isActive === 'boolean') {
    if (!input.isActive) {
      const remainingActive = list.filter((other) => other.id !== item.id && other.isActive);
      if (remainingActive.length === 0) {
        return {
          ok: false,
          status: 400,
          error: 'Au moins une option active doit rester disponible dans cette catégorie.',
        };
      }
    }
    item.isActive = input.isActive;
  }

  const now = new Date().toISOString();
  item.updatedAt = now;
  const updatedList = [...list];
  updatedList[idx] = item;
  catalog[input.category] = updatedList;
  catalog.updatedAt = now;

  await savePlatformCatalog(catalog);
  invalidateCatalogCache();

  await recordAuditLog({
    actorUserId: input.actorUserId,
    actorEmail: input.actorEmail,
    scope: 'GLOBAL',
    parishId: null,
    action: 'CATALOG_OPTION_UPDATED',
    targetType: 'CATALOG',
    targetId: item.id,
    summary: `Mise à jour option [${input.category}] : « ${item.label} » (actif=${item.isActive}).`,
  });

  return { ok: true, item, catalog };
}

async function isCatalogItemReferenced(
  category: CatalogCategory,
  item: CatalogOptionItem
): Promise<boolean> {
  const db = getAdminDb();
  if (category === 'intentionTypes') {
    const snap = await db
      .collection(COLLECTIONS.INTENTIONS)
      .where('intentionType', '==', item.code)
      .limit(1)
      .get();
    return !snap.empty;
  }
  if (category === 'messeTypes') {
    const snap = await db
      .collection(COLLECTIONS.MESSES)
      .where('type', 'in', [item.label, item.code])
      .limit(1)
      .get();
    return !snap.empty;
  }
  const snap = await db
    .collection(COLLECTIONS.ANNONCES)
    .where('type', '==', item.code)
    .limit(1)
    .get();
  return !snap.empty;
}

export async function deleteCatalogOption(input: {
  actorUserId: string;
  actorEmail: string;
  category: CatalogCategory;
  itemId: string;
}): Promise<{ ok: true; catalog: PlatformCatalogEntity } | { ok: false; status: number; error: string }> {
  const catalog = await getPlatformCatalog();
  const list = catalog[input.category];
  const item = list.find((i) => i.id === input.itemId || i.code === input.itemId);
  if (!item) {
    return { ok: false, status: 404, error: 'Option introuvable.' };
  }

  if (list.length <= 1) {
    return {
      ok: false,
      status: 400,
      error: 'Impossible de supprimer la dernière option de cette catégorie.',
    };
  }

  const remainingActive = list.filter((other) => other.id !== item.id && other.isActive);
  if (remainingActive.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Activez une autre option avant de supprimer celle-ci.',
    };
  }

  const referenced = await isCatalogItemReferenced(input.category, item);
  if (referenced) {
    return {
      ok: false,
      status: 409,
      error: `Impossible de supprimer « ${item.label} » car elle est déjà utilisée dans des enregistrements existants. Désactivez-la plutôt.`,
    };
  }

  const now = new Date().toISOString();
  catalog[input.category] = list.filter((other) => other.id !== item.id);
  catalog.updatedAt = now;
  await savePlatformCatalog(catalog);
  invalidateCatalogCache();

  await recordAuditLog({
    actorUserId: input.actorUserId,
    actorEmail: input.actorEmail,
    scope: 'GLOBAL',
    parishId: null,
    action: 'CATALOG_OPTION_DELETED',
    targetType: 'CATALOG',
    targetId: item.id,
    summary: `Suppression option [${input.category}] : « ${item.label} » (${item.code}).`,
  });

  return { ok: true, catalog };
}
