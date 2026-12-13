import { Body, Controller, Headers, HttpCode, Post, ValidationPipe } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { FormNotificationDto } from './form-notification.dto.js';
import { FormNotificationsService } from './form-notifications.service.js';

export const FORM_SECRET_HEADER = 'x-basecamp-form-secret';

const body = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

// Called by a form's Apps Script trigger, which has no Basecamp session.
// The shared secret header authorizes the request instead.
@AllowAnonymous()
@Controller('api/form-notifications')
export class FormNotificationsController {
  constructor(private readonly notifications: FormNotificationsService) {}

  @Post()
  @HttpCode(204)
  async notify(
    @Headers(FORM_SECRET_HEADER) secret: string | undefined,
    @Body(body) notification: FormNotificationDto,
  ): Promise<void> {
    await this.notifications.notify(secret, notification);
  }
}
