import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';

@AllowAnonymous()
@Controller('health')
export class HealthController {
  @Get()
  @HttpCode(HttpStatus.OK)
  health() {
    return { status: 'ok' };
  }
}
