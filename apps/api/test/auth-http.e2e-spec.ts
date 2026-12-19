import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import request from 'supertest';
import { AUTH } from '../src/auth/auth.module.js';
import { AuthHttpModule } from '../src/auth/auth-http.module.js';
import type { Auth } from '../src/auth.js';
import { dashboardSecurity } from '../src/configure-http.js';
import { DatabaseService } from '../src/database/database.service.js';

@Controller()
class EchoController {
  @Post('echo')
  @AllowAnonymous()
  @HttpCode(200)
  echo(@Body() body: unknown) {
    return body;
  }

  @Get('private')
  privateRoute() {
    return { ok: true };
  }
}

describe('AuthHttpModule', () => {
  let app: NestExpressApplication;
  let observedBody: unknown;
  const trustedOrigin = 'http://localhost:3000';

  beforeEach(async () => {
    observedBody = undefined;
    const handler: Auth['handler'] = async (incomingRequest) => {
      observedBody = await incomingRequest.json();
      const headers = new Headers({ 'content-type': 'application/json' });
      headers.append('set-cookie', 'session=one; Path=/; HttpOnly');
      headers.append('set-cookie', 'session_meta=two; Path=/; HttpOnly');
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    };

    const module = await Test.createTestingModule({
      imports: [AuthHttpModule],
      controllers: [EchoController],
    })
      .overrideProvider(AUTH)
      .useValue({
        options: { trustedOrigins: [trustedOrigin] },
        api: { getSession: async () => null },
        handler,
      })
      .overrideProvider(DatabaseService)
      .useValue({})
      .compile();
    app = module.createNestApplication<NestExpressApplication>({ bodyParser: false });
    app.use(dashboardSecurity(trustedOrigin));
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
  });

  it('keeps raw auth bodies and every response cookie without enabling CORS', async () => {
    const authResponse = await request(app.getHttpServer())
      .post('/api/auth/sign-in/social')
      .set('Origin', trustedOrigin)
      .send({ provider: 'discord' })
      .expect(200, { ok: true });

    expect(observedBody).toEqual({ provider: 'discord' });
    expect(authResponse.headers['set-cookie']).toEqual([
      'session=one; Path=/; HttpOnly',
      'session_meta=two; Path=/; HttpOnly',
    ]);
    expect(authResponse.headers).not.toHaveProperty('access-control-allow-origin');
  });

  it('parses JSON and nested form data on non-authentication routes', async () => {
    await request(app.getHttpServer()).post('/echo').send({ value: 42 }).expect(200, { value: 42 });
    await request(app.getHttpServer())
      .post('/echo')
      .set('Origin', trustedOrigin)
      .type('form')
      .send('value[nested]=example')
      .expect(200, { value: { nested: 'example' } });
  });

  it.each(['null', 'https://other.example.org', 'http://localhost:3001'])(
    'rejects writes from %s',
    async (origin) => {
      await request(app.getHttpServer())
        .post('/echo')
        .set('Origin', origin)
        .send({ value: 42 })
        .expect(403);
    },
  );

  it('rejects originless form submissions and cross-site browser writes', async () => {
    await request(app.getHttpServer()).post('/echo').type('form').send({ value: 42 }).expect(403);
    await request(app.getHttpServer())
      .post('/echo')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ value: 42 })
      .expect(403);
  });

  it('requires a session by default on Nest routes', async () => {
    await request(app.getHttpServer()).get('/private').expect(401);
  });
});
