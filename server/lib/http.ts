import { ZodError, type ZodType } from 'zod';

export class ApiException extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, code = 'bad_request', details?: unknown) => new ApiException(400, code, message, details);
export const unauthorized = (message = 'Session requise.', code = 'unauthorized') => new ApiException(401, code, message);
export const forbidden = (message = 'Action interdite.', code = 'forbidden') => new ApiException(403, code, message);
export const notFound = (message = 'Ressource introuvable.', code = 'not_found') => new ApiException(404, code, message);
export const conflict = (code: string, message: string) => new ApiException(409, code, message);

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function errorResponse(status: number, code: string, message: string, details?: unknown): Response {
  const body = { error: details === undefined ? { code, message } : { code, message, details } };
  return json(body, status);
}

function toIsoDeep(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toIsoDeep);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = toIsoDeep(v);
    return out;
  }
  return value;
}

/** Sérialise un résultat de service (convertit les Date en ISO). */
export function ok(data: unknown, status = 200): Response {
  return json(toIsoDeep(data), status);
}

/** Enveloppe un handler : convertit ApiException / ZodError / erreurs inattendues au format de la spec. */
export function route(fn: (event: any) => Promise<unknown> | unknown) {
  return async (event: any): Promise<Response> => {
    try {
      const result = await fn(event);
      if (result instanceof Response) return result;
      return ok(result);
    } catch (e) {
      if (e instanceof ApiException) {
        return errorResponse(e.status, e.code, e.message, e.details);
      }
      if (e instanceof ZodError) {
        return errorResponse(422, 'validation_error', 'Données invalides.', e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
      }
      console.error('[api] erreur inattendue', e);
      return errorResponse(500, 'internal_error', 'Erreur interne du serveur.');
    }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest('Corps JSON invalide.', 'invalid_json');
  }
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  const raw = await readJson(req);
  const res = schema.safeParse(raw);
  if (!res.success) {
    throw new ApiException(
      400,
      'validation_error',
      res.error.issues[0]?.message ?? 'Données invalides.',
      res.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return res.data;
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') ?? req.headers.get('Authorization');
  if (!header) return null;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m ? m[1].trim() : null;
}
