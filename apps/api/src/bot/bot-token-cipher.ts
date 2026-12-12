import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SettingsCipher } from '../common/settings-cipher.js';

@Injectable()
export class BotTokenCipher extends SettingsCipher {
  constructor(config: ConfigService) {
    super(config.get<string>('BOT_SETTINGS_ENCRYPTION_KEY'), 'bot');
  }
}
