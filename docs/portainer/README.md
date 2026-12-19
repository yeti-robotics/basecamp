# First installation on Portainer

These files target a **Docker Standalone** environment with Compose support for inline `configs.content` (Compose v2.23.1 or later). You need Portainer stack access and a terminal with Docker access on that same host. The API image has no shell. The commands below run on the host.

## 1. Choose the images and public address

- Use a [GitHub release](https://github.com/yeti-robotics/basecamp/releases) containing these changes. A maintainer can publish it after merge via **Actions → Release → Run workflow** on `main`. Copy the exact tag including the leading `v`. Both files use that tag for the API and webapp images. If the packages are private, configure a `ghcr.io` registry in Portainer with a GitHub username and a token with package read access, then grant the environment access to it.
- Point a DNS name at your HTTPS reverse proxy. In the [Discord Developer Portal](https://discord.com/developers/applications), add the exact OAuth2 redirect URI, for example `https://team.example.org/api/auth/callback/discord`. Save the client ID and secret. Copy the Discord server ID and the Discord user ID of the first admin. That person must be a member of the server.
- The default port mapping expects a reverse proxy running on the Docker host. Forward the whole site, including `/api`, to `http://127.0.0.1:3000`. Preserve Host and Origin, set the forwarded protocol to HTTPS and replace incoming forwarding headers with the verified client address. Keep the proxy route disabled until setup is complete. If your proxy runs in another container, see the network note below.

## 2. Prepare a single stack

In Portainer select the environment, then **Stacks → Add stack → Web editor**. Name it `basecamp`. The stack reserves the container names `basecamp-postgres`, `basecamp-api` and `basecamp-dashboard` on this host. Paste [setup.yaml](setup.yaml). Under **Environment variables**, add these values. Generate each secret separately on a trusted computer. Restrict access to Portainer and Docker because operators can inspect container environment variables.

| Variable | Value |
| --- | --- |
| `BASECAMP_VERSION` | Published tag from step 1 |
| `POSTGRES_PASSWORD` | Output of `openssl rand -hex 32` |
| `BASECAMP_ENCRYPTION_KEY` | Output of `openssl rand -base64 32` |
| `BETTER_AUTH_SECRET` | Run `openssl rand -base64 32` again for a different secret |
| `BETTER_AUTH_URL` | Public origin such as `https://team.example.org` |
| `BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS` | First admin's numeric Discord user ID |
| `DASHBOARD_PORT` | Optional host port, default `3000` |

Back up the secrets separately from the database. Leave the Discord client secret out of Portainer. Click **Deploy the stack**. Check that PostgreSQL is healthy and wait for `Database migrations complete.` in the API container logs. The setup command keeps the API container idle for the next step. There is no public listener yet.

## 3. Initialize the database and Discord

On the Docker host, replace the two Discord IDs below. Run each command in the same terminal and stop if any fails. The last command prompts privately for the OAuth client secret.

```bash
SERVER_ID='replace-with-discord-server-id'
CLIENT_ID='replace-with-discord-client-id'
docker exec basecamp-api node scripts/set-discord-server.ts "$SERVER_ID"
python3 -c 'import getpass; print(getpass.getpass("Discord client secret: "))' | docker exec -i basecamp-api node scripts/recover-discord-oauth.ts set "$CLIENT_ID"
```

Expect confirmation that Discord OAuth settings were saved. In **Networks**, find the stack's default network and copy its IPv4 subnet with the prefix length. If only trusted stack services use that network and the proxy replaces client-supplied forwarding headers, add `ATTENDANCE_TRUSTED_PROXY` with that subnet in the stack editor. Otherwise leave it empty until the proxy chain is verified. Clients will share rate limits until then.

## 4. Start Basecamp

Only `setup.yaml` initializes the PostgreSQL roles. Use `run.yaml` with the volume created in step 2. Starting it on an empty volume will fail the database health check.

1. Open **Stacks → basecamp → Editor**. Replace the setup YAML with [run.yaml](run.yaml) in the **same stack**. Keep the environment variables and the existing `postgres_data` volume. Click **Update the stack**.
2. The API applies pending migrations before listening on every start. Wait for PostgreSQL, API and dashboard to become healthy. On the Docker host, check `curl -sSI http://127.0.0.1:3000/auth` using your chosen port. Enable the HTTPS route and check for `X-Robots-Tag: noindex, nofollow` on the public sign-in page.
3. Sign in through Discord as the bootstrap user, complete your profile and create the first season under **Seasons**. Verify **Administration → Team time zone**. The default is `America/New_York`.
4. Clear `BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS` and update the stack again. Confirm you can sign in as a Team Admin. Configure the facility display password under **Administration → Attendance settings** if needed. The first password save automatically creates the attendance seed and encrypts it in PostgreSQL with `BASECAMP_ENCRYPTION_KEY`. Verify backups and add a second trusted admin.

### Containerized reverse proxy

A proxy container's loopback address belongs to that container. For a proxy on an existing external Docker network, remove the dashboard's `ports` block in the run file, attach **only the dashboard** to both the default network and the external proxy network, and route to its unique alias at port 3000. Keep the API and PostgreSQL on the default network. For example, add this under the dashboard service and declare the networks at the top level, replacing `my-proxy-network` with the actual network name.

```yaml
    networks:
      default: {}
      proxy:
        aliases: [basecamp-dashboard]

networks:
  default: {}
  proxy:
    external: true
    name: my-proxy-network
```

Use `http://basecamp-dashboard:3000` as the upstream. Limit access to that proxy network to trusted containers. Review the [proxy and privacy checklist](../self-hosting.md#public-origin-and-privacy) before opening access.
