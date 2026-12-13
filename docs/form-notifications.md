# Form notifications

Basecamp can announce new Google Form responses in a Discord channel. When someone submits the form, an Apps Script trigger sends the form title and one chosen answer to Basecamp, and the interactive bot posts them as an embed:

> **New response: Sponsor interest**
> **Company**
> Acme Robotics

Basecamp supports one form channel per installation. The bot posts only the field the script sends, so keep personal details out of that field when the channel is widely visible.

## Requirements

- The interactive bot is on and connected. See [Discord bot](../apps/api/README.md#discord-bot).
- The bot can view the channel, send messages, and embed links there.
- Google's servers can reach your dashboard's public HTTPS origin. Apps Script runs on Google's infrastructure, so a dashboard that only listens on a private network cannot receive submissions.

## Configure Basecamp

Generate a secret with `openssl rand -base64 32`. With Discord Developer Mode on, copy the channel ID. Set both in the API environment and restart the API.

```sh
FORM_NOTIFICATIONS_SECRET=<generated secret>
FORM_NOTIFICATIONS_CHANNEL_ID=<channel id>
```

The production Compose file passes both through to the API. The dashboard forwards `POST /api/form-notifications` to the API, which accepts requests without a session but rejects any request without the matching `X-Basecamp-Form-Secret` header. The route stays hidden (404) until both settings are present.

## Connect the form

1. Open the form, then **⋮ → Apps Script**.
2. In **Project Settings → Script Properties**, add `BASECAMP_FORM_SECRET` with the same secret. Keep it out of the script source.
3. Replace the script with the code below. Set `BASECAMP_URL` to your dashboard origin and `FIELD_TITLE` to the exact question title whose answer should appear in Discord.
4. In **Triggers**, add a trigger for `onFormSubmit` with the event type **On form submit**, and approve the permissions prompt.

```js
const BASECAMP_URL = 'https://basecamp.example.org/api/form-notifications';
const FIELD_TITLE = 'Company';

function onFormSubmit(e) {
  const secret = PropertiesService.getScriptProperties().getProperty('BASECAMP_FORM_SECRET');
  const item = e.response
    .getItemResponses()
    .find((itemResponse) => itemResponse.getItem().getTitle() === FIELD_TITLE);
  const answer = item ? item.getResponse() : '';
  const payload = {
    formTitle: e.source.getTitle().slice(0, 200),
    fieldLabel: FIELD_TITLE.slice(0, 256),
    fieldValue: (Array.isArray(answer) ? answer.join(', ') : String(answer)).slice(0, 1024),
  };

  const response = UrlFetchApp.fetch(BASECAMP_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'X-Basecamp-Form-Secret': secret },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 204) {
    console.error(`Basecamp returned ${response.getResponseCode()}: ${response.getContentText()}`);
  }
}
```

Submit a test response and check the channel. Failed deliveries appear under **Executions** in Apps Script.

| Status | Meaning |
| --- | --- |
| 204 | The bot posted the response. |
| 400 | The payload is missing a field, has an extra field, or is too long. |
| 401 | The secret header is missing or does not match. |
| 404 | `FORM_NOTIFICATIONS_SECRET` or `FORM_NOTIFICATIONS_CHANNEL_ID` is not set. |
| 503 | The bot is off, still connecting, or cannot post in the channel. |

A submission that fails is not retried. To rotate the secret, update the API setting and the script property together.
