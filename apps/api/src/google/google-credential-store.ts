import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SettingsCipher } from '../common/settings-cipher.js';
import { type GoogleCredentials, GoogleSheetsError, parseCredentials } from './google-sheets.js';

@Injectable()
export class GoogleCredentialStore {
  private readonly cipher: SettingsCipher;
  constructor(config: ConfigService) {
    this.cipher = new SettingsCipher(config.get<string>('BASECAMP_ENCRYPTION_KEY'), 'google');
  }

  seal({ client_email, private_key }: GoogleCredentials) {
    return this.cipher.encrypt(JSON.stringify({ client_email, private_key }));
  }

  read(ciphertext: string) {
    try {
      return parseCredentials(JSON.parse(this.cipher.decrypt(ciphertext)));
    } catch {
      throw new GoogleSheetsError(
        'Unable to read saved Google credentials. Replace the service account key.',
      );
    }
  }
}
