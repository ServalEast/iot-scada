import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const PASSWORD_PREFIX = 'iot_sec_';
const USERNAME_PREFIX = 'gw_';
const SCRYPT_KEY_LENGTH = 32;

export function generateGatewayMqttUsername(): string {
  return `${USERNAME_PREFIX}${randomBytes(6).toString('hex')}`;
}

export function generateGatewayMqttPassword(): string {
  return `${PASSWORD_PREFIX}${randomBytes(18).toString('base64url')}`;
}

export function hashMqttPassword(plaintext: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(plaintext, salt, SCRYPT_KEY_LENGTH).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyMqttPassword(plaintext: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) {
    return false;
  }
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(plaintext, salt, expected.length);
  if (actual.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}
