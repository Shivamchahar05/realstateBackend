import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { env } from '../../config/env.js';

export const OBJECT_FOLDERS = ['media', 'blog', 'documents', 'inspections'] as const;
export type ObjectFolder = (typeof OBJECT_FOLDERS)[number];

const PUBLIC_FOLDERS = new Set<ObjectFolder>(['media', 'blog']);
const MAX_BYTES = 50 * 1024 * 1024;

let bucketsReady: Promise<void> | null = null;

export function supabaseProjectUrl(): string {
  const configured = env.SUPABASE_URL.replace(/\/$/, '');
  if (configured) return configured;

  const fromHost = env.DATABASE_URL.match(/db\.([a-z0-9]+)\.supabase\.co/i);
  if (fromHost) return `https://${fromHost[1]}.supabase.co`;

  const fromUser = env.DATABASE_URL.match(/postgres\.([a-z0-9]+)/i);
  if (fromUser && env.DATABASE_URL.includes('supabase.com')) {
    return `https://${fromUser[1]}.supabase.co`;
  }

  return '';
}

export function supabaseStorageEnabled(): boolean {
  return Boolean(env.SUPABASE_SERVICE_ROLE_KEY && supabaseProjectUrl());
}

export function uploadStorageLabel(): string {
  if (supabaseStorageEnabled()) {
    return `Uploads: Supabase Storage (${supabaseProjectUrl()})`;
  }
  return 'Uploads: local disk (set SUPABASE_SERVICE_ROLE_KEY to use Supabase Storage)';
}

function safeName(originalName: string): string {
  const base = originalName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'file';
  return `${Date.now()}-${base}`;
}

export function isObjectFolder(value: string): value is ObjectFolder {
  return (OBJECT_FOLDERS as readonly string[]).includes(value);
}

function authHeaders(): Record<string, string> {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  };
}

async function supabaseRequest(storagePath: string, init: RequestInit): Promise<Response> {
  return fetch(`${supabaseProjectUrl()}/storage/v1${storagePath}`, {
    ...init,
    headers: {
      ...authHeaders(),
      ...(init.headers ?? {}),
    },
  });
}

async function createBuckets(): Promise<void> {
  for (const folder of OBJECT_FOLDERS) {
    const response = await supabaseRequest('/bucket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: folder,
        name: folder,
        public: PUBLIC_FOLDERS.has(folder),
        file_size_limit: MAX_BYTES,
      }),
    });
    if (response.ok) continue;
    const text = await response.text();
    if (response.status === 409 || /already exists/i.test(text)) continue;
    throw new Error(`Supabase bucket ${folder} failed (${response.status})`);
  }
}

function ensureBuckets(): Promise<void> {
  if (!bucketsReady) {
    bucketsReady = createBuckets().catch((error) => {
      bucketsReady = null;
      throw error;
    });
  }
  return bucketsReady;
}

function publicUrl(folder: ObjectFolder, filename: string): string {
  return `${supabaseProjectUrl()}/storage/v1/object/public/${folder}/${filename}`;
}

function parseStored(storedUrl: string): { folder: ObjectFolder; filename: string } | null {
  let relative = '';
  if (storedUrl.startsWith('/uploads/')) {
    relative = storedUrl.slice('/uploads/'.length);
  } else if (storedUrl.startsWith('http://') || storedUrl.startsWith('https://')) {
    try {
      const url = new URL(storedUrl);
      const project = supabaseProjectUrl();
      if (!project || url.origin !== new URL(project).origin) return null;
      const marker = '/storage/v1/object/public/';
      const index = url.pathname.indexOf(marker);
      if (index === -1) return null;
      relative = decodeURIComponent(url.pathname.slice(index + marker.length));
    } catch {
      return null;
    }
  } else {
    return null;
  }

  const [folder, filename] = relative.split('/');
  if (!folder || !filename || relative.split('/').length !== 2) return null;
  if (!isObjectFolder(folder) || filename.includes('..')) return null;
  return { folder, filename };
}

export async function saveObject(folder: ObjectFolder, file: Express.Multer.File): Promise<string> {
  if (!file.buffer?.length) {
    throw new Error('Upload buffer is empty');
  }

  const filename = safeName(file.originalname);

  if (!supabaseStorageEnabled()) {
    const dir = path.resolve(process.cwd(), env.UPLOAD_DIR, folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, filename), file.buffer);
    return `/uploads/${folder}/${filename}`;
  }

  await ensureBuckets();
  const response = await supabaseRequest(`/object/${folder}/${filename}`, {
    method: 'POST',
    headers: {
      'Content-Type': file.mimetype || 'application/octet-stream',
      'cache-control': 'public, max-age=86400',
      'x-upsert': 'false',
    },
    body: file.buffer,
  });

  if (!response.ok) {
    throw new Error(`Could not store the file (${response.status})`);
  }

  if (PUBLIC_FOLDERS.has(folder)) return publicUrl(folder, filename);
  return `/uploads/${folder}/${filename}`;
}

export async function deleteObject(storedUrl: string | null | undefined): Promise<void> {
  if (!storedUrl) return;
  const parsed = parseStored(storedUrl);
  if (!parsed) return;

  if (supabaseStorageEnabled()) {
    try {
      await ensureBuckets();
      await supabaseRequest(`/object/${parsed.folder}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [parsed.filename] }),
      });
    } catch {
      // a missing object should not block the database delete
    }
  }

  const diskPath = path.resolve(process.cwd(), env.UPLOAD_DIR, parsed.folder, parsed.filename);
  try {
    if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
  } catch {
    // ignore local cleanup errors
  }
}

export async function openObject(
  folder: string,
  filename: string,
): Promise<{ stream: Readable; contentType: string } | null> {
  if (!supabaseStorageEnabled() || !isObjectFolder(folder)) return null;
  if (!filename || filename.includes('..') || filename.includes('/')) return null;

  const response = await supabaseRequest(`/object/${folder}/${filename}`, { method: 'GET' });
  if (response.status === 404 || response.status === 400) return null;
  if (!response.ok || !response.body) {
    throw new Error(`Could not read the file (${response.status})`);
  }

  return {
    stream: Readable.fromWeb(response.body),
    contentType: response.headers.get('content-type') || 'application/octet-stream',
  };
}

export async function prepareStorage(): Promise<void> {
  if (!supabaseStorageEnabled()) return;
  await ensureBuckets();
}
