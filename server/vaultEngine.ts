import fs from 'fs';
import path from 'path';
import { getDataSubDir, writeJsonAtomic } from './dataDirConfig';

export interface VaultPersistedState {
  items: any[];
  categories: string[];
  updatedAt: number;
}

const VAULT_ITEMS_FILE = 'vault_items.json';
const VAULT_CATEGORIES_FILE = 'vault_categories.json';

function getVaultDir(): string {
  return getDataSubDir('data', 'Vault');
}

export function getVaultState(): VaultPersistedState {
  const vaultDir = getVaultDir();
  const itemsPath = path.join(vaultDir, VAULT_ITEMS_FILE);
  const categoriesPath = path.join(vaultDir, VAULT_CATEGORIES_FILE);

  let items: any[] = [];
  let categories: string[] = [];
  let updatedAt = 0;

  try {
    if (fs.existsSync(itemsPath)) {
      const raw = fs.readFileSync(itemsPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        items = parsed;
      } else if (parsed && Array.isArray(parsed.items)) {
        items = parsed.items;
      }
      updatedAt = fs.statSync(itemsPath).mtimeMs;
    }
  } catch (err) {
    console.warn('[VaultEngine] Failed to read vault_items.json:', err);
  }

  try {
    if (fs.existsSync(categoriesPath)) {
      const raw = fs.readFileSync(categoriesPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        categories = parsed.filter((c): c is string => typeof c === 'string');
      }
    }
  } catch (err) {
    console.warn('[VaultEngine] Failed to read vault_categories.json:', err);
  }

  return { items, categories, updatedAt };
}

export function saveVaultState(payload: { items?: any[]; categories?: string[] }): VaultPersistedState {
  const vaultDir = getVaultDir();
  const itemsPath = path.join(vaultDir, VAULT_ITEMS_FILE);
  const categoriesPath = path.join(vaultDir, VAULT_CATEGORIES_FILE);

  const current = getVaultState();
  const nextItems = Array.isArray(payload.items) ? payload.items : current.items;
  const nextCategories = Array.isArray(payload.categories)
    ? payload.categories.filter((c): c is string => typeof c === 'string')
    : current.categories;

  if (Array.isArray(payload.items)) {
    writeJsonAtomic(itemsPath, nextItems);
  }
  if (Array.isArray(payload.categories)) {
    writeJsonAtomic(categoriesPath, nextCategories);
  }

  return {
    items: nextItems,
    categories: nextCategories,
    updatedAt: Date.now(),
  };
}
