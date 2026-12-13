import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;
const AUTH_TAG_BYTES = 16;

// Bind each ciphertext to its setting to prevent swapping values across purposes.
export class SettingsCipher {
  private readonly encodedKey: string | undefined;
  private readonly context: Buffer;

  constructor(
    encodedKey: string | undefined,
    purpose: 'bot' | 'oauth' | 'attendance-totp' | 'google',
  ) {
    this.encodedKey = encodedKey;
    this.context = Buffer.from(
      purpose === 'attendance-totp' || purpose === 'google'
        ? `basecamp:${purpose}:v1`
        : `basecamp:discord-${purpose}:v1`,
    );
  }

  encrypt(token: string): string {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key(), nonce);
    cipher.setAAD(this.context);
    const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `v1:${nonce.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  decrypt(ciphertext: string): string {
    const key = this.key();
    try {
      const [version, nonceEncoded, tagEncoded, payloadEncoded, ...extra] = ciphertext.split(':');
      if (version !== 'v1' || !nonceEncoded || !tagEncoded || !payloadEncoded || extra.length) {
        throw new Error('invalid token ciphertext');
      }

      const nonce = Buffer.from(nonceEncoded, 'base64');
      const authTag = Buffer.from(tagEncoded, 'base64');
      if (nonce.length !== NONCE_BYTES || authTag.length !== AUTH_TAG_BYTES) {
        throw new Error('invalid token ciphertext');
      }

      const decipher = createDecipheriv(ALGORITHM, key, nonce);
      decipher.setAAD(this.context);
      decipher.setAuthTag(authTag);
      return Buffer.concat([
        decipher.update(Buffer.from(payloadEncoded, 'base64')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new Error('Unable to decrypt saved credentials');
    }
  }

  private key(): Buffer {
    const encoded = this.encodedKey?.trim();
    if (!encoded) throw new Error('BASECAMP_ENCRYPTION_KEY must be configured');

    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32 || key.toString('base64') !== encoded) {
      throw new Error('BASECAMP_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
    }
    return key;
  }
}
