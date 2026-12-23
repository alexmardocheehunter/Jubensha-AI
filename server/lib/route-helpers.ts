import type { ZodType } from 'zod';
import { getDb, type Db } from './db';
import { getAuthUserId, requireUserId } from './auth';
import { badRequest, parseBody } from './http';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function param(event: any, name: string): string {
  const raw = event?.context?.params?.[name];
  return decodeURIComponent(String(raw ?? ''));
}

export function uuidParam(event: any, name: string): string {
  const value = param(event, name);
  if (!UUID_RE.test(value)) throw badRequest('Identifiant invalide.', 'invalid_id');
  return value;
}

export async function readBody<T>(event: any, schema: ZodType<T>): Promise<T> {
  return parseBody<T>(event.req as Request, schema);
}

export async function authUserId(event: any): Promise<string> {
  const db = await getDb();
  return requireUserId(db, event.req as Request);
}

export async function optionalUserId(event: any): Promise<string | null> {
  return getAuthUserId(event.req as Request);
}

export async function appDb(): Promise<Db> {
  return getDb();
}

export function searchParam(event: any, name: string): string | null {
  return new URL(event.req.url).searchParams.get(name);
}
