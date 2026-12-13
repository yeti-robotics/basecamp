# Wiki requests

Team members request new YETI wiki pages through the **YETI Wiki Requests** Google Form. Basecamp can announce each request in a Discord channel so someone on the team can pick it up and write the page. When someone submits the form, an Apps Script trigger sends the requested page title to Basecamp, and the interactive bot posts it as an embed:

> **New wiki request**
> **Swerve module maintenance**
> This page needs a writer.

Only the page title leaves Google. The rest of the form's answers stay in its responses.

## Requirements

- The interactive bot is on and connected. See [Discord bot](../apps/api/README.md#discord-bot).
- The bot can view the channel, send messages, and embed links there.
- Google's servers can reach your dashboard's public HTTPS origin. Apps Script runs on Google's infrastructure, so a dashboard that only listens on a private network cannot receive requests.

## Configure Basecamp

Generate a secret with `openssl rand -base64 32`. With Discord Developer Mode on, copy the ID of the channel where requests should appear. Set both in the API environment and restart the API.

```sh
WIKI_REQUESTS_SECRET=<generated secret>
WIKI_REQUESTS_CHANNEL_ID=<channel id>
```

The production Compose file passes both through to the API. The dashboard forwards `POST /api/wiki-requests` to the API, which accepts requests without a session but rejects any request without the matching `X-Basecamp-Wiki-Requests-Secret` header. The route stays hidden (404) until both settings are present.

## Connect the YETI Wiki Requests form

1. Open the form, then **⋮ → Apps Script**.
2. In **Project Settings → Script Properties**, add `BASECAMP_WIKI_REQUESTS_SECRET` with the same secret. Keep it out of the script source.
3. Replace the script with the code below. Set `BASECAMP_URL` to your dashboard origin and `PAGE_TITLE_QUESTION` to the exact title of the form question that asks for the wiki page's title.
4. In **Triggers**, add a trigger for `onFormSubmit` with the event type **On form submit**, and approve the permissions prompt.

```js
const BASECAMP_URL = 'https://basecamp.example.org/api/wiki-requests';
const PAGE_TITLE_QUESTION = 'Wiki page title';

function onFormSubmit(e) {
  const secret = PropertiesService.getScriptProperties().getProperty(
    'BASECAMP_WIKI_REQUESTS_SECRET',
  );
  const item = e.response
    .getItemResponses()
    .find((itemResponse) => itemResponse.getItem().getTitle() === PAGE_TITLE_QUESTION);
  const pageTitle = item ? String(item.getResponse()).trim().slice(0, 256) : '';
  if (!pageTitle) {
    console.error(`No answer for "${PAGE_TITLE_QUESTION}". Check the question title.`);
    return;
  }

  const response = UrlFetchApp.fetch(BASECAMP_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'X-Basecamp-Wiki-Requests-Secret': secret },
    payload: JSON.stringify({ pageTitle }),
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 204) {
    console.error(`Basecamp returned ${response.getResponseCode()}: ${response.getContentText()}`);
  }
}
```

Submit a test request and check the channel. Failed deliveries appear under **Executions** in Apps Script.

| Status | Meaning |
| --- | --- |
| 204 | The bot posted the request. |
| 400 | The page title is missing, blank, longer than 256 characters, or sent with extra fields. |
| 401 | The secret header is missing or does not match. |
| 404 | `WIKI_REQUESTS_SECRET` or `WIKI_REQUESTS_CHANNEL_ID` is not set. |
| 503 | The bot is off, still connecting, or cannot post in the channel. |

A request that fails is not retried. To rotate the secret, update the API setting and the script property together.
