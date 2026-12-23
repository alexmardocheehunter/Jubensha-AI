import { randomInt, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Code de salle : 6 caractères, sans I, L, O, 0 ni 1 (règle de la spec §3.2).
 * L'exemple « KPL-482 » de la spec contient un L, ce qui contredit cette règle :
 * on applique l'alphabet, jamais les lettres ambiguës.
 */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(0, ROOM_CODE_ALPHABET.length)];
  return code;
}

export function formatRoomCode(code: string): string {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length === 6 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean;
}

export function generateRejoinCode(): string {
  return String(randomInt(0, 10000)).padStart(4, '0');
}

/**
 * Hachage du code de reprise. La spec cite bcrypt via pgcrypto ; pgcrypto n'est pas
 * disponible dans PGlite, on utilise donc scrypt (Node), tout aussi résistant.
 * Format : scrypt$<salt hex>$<hash hex>
 */
export function hashRejoinCode(code: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(code, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyRejoinCode(code: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const actual = scryptSync(code, salt, expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
