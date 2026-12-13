import { Body, Controller, Headers, HttpCode, Post, ValidationPipe } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { WikiRequestDto } from './wiki-request.dto.js';
import { WikiRequestsService } from './wiki-requests.service.js';

export const WIKI_REQUESTS_SECRET_HEADER = 'x-basecamp-wiki-requests-secret';

const body = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

// Called by the YETI Wiki Requests form's Apps Script trigger, which has no
// Basecamp session. The shared secret header authorizes the request instead.
@AllowAnonymous()
@Controller('api/wiki-requests')
export class WikiRequestsController {
  constructor(private readonly wikiRequests: WikiRequestsService) {}

  @Post()
  @HttpCode(204)
  async announce(
    @Headers(WIKI_REQUESTS_SECRET_HEADER) secret: string | undefined,
    @Body(body) request: WikiRequestDto,
  ): Promise<void> {
    await this.wikiRequests.announce(secret, request);
  }
}
