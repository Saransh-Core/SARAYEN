import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
const N = 16_384;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;

function derive(password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number; maxmem: number }) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error, key) => error ? reject(error) : resolve(key as Buffer));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await derive(password, salt, KEY_LENGTH, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, n, r, p, saltValue, digestValue, ...extra] = encoded.split('$');
  if (algorithm !== 'scrypt' || extra.length || !saltValue || !digestValue) return false;
  const costN = Number(n), costR = Number(r), costP = Number(p);
  if (!Number.isInteger(costN) || costN < 16_384 || costN > 131_072 || !Number.isInteger(costR) || costR < 1 || costR > 16 || !Number.isInteger(costP) || costP < 1 || costP > 4) return false;
  try {
    const salt = Buffer.from(saltValue, 'base64url');
    const expected = Buffer.from(digestValue, 'base64url');
    if (salt.length !== 16 || expected.length !== KEY_LENGTH) return false;
    const actual = await derive(password, salt, KEY_LENGTH, { N: costN, r: costR, p: costP, maxmem: 256 * 1024 * 1024 });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

