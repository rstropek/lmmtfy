# Deploying Email Butler on Linux with Tailscale

Email Butler runs as a user systemd service and listens on `127.0.0.1:24672`.
Tailscale Serve provides HTTPS access within the tailnet.

## Initial setup

Enable MagicDNS and HTTPS Certificates in the tailnet's DNS settings. On the
Linux host, enable systemd lingering so the service can run after logout and
start at boot. Then configure the private HTTPS route.

```bash
sudo loginctl enable-linger "$USER"
sudo tailscale serve --bg --https=443 http://127.0.0.1:24672
```

Create `~/.config/email-butler/environment` with mode `0600`. Set the Entra and
Azure OpenAI settings from [`.env.example`](../.env.example). Set `APP_BASE_URL`
to the HTTPS URL printed by `tailscale serve status` and register that URL plus
`/api/auth/callback` as a **Web** redirect URI in Entra.

The service can use an existing `az login` from the same Linux account for Azure
OpenAI. For unattended authentication, configure an Azure identity for the
service with access to the Azure OpenAI resource.

Production releases and SQLite live under `~/.local/state/email-butler`.
The database is in its `data` directory. The configuration and state paths
follow `XDG_CONFIG_HOME` and `XDG_STATE_HOME` when set.

## Deploy and update

From the development checkout on the Linux host, select the pinned Node version
and deploy the current commit.

```bash
nvm use
npm run deploy
```

Use `npm run deploy -- <commit>` for another revision, or
`npm run deploy -- --working-tree` to include uncommitted changes.

The [deploy script](../scripts/deploy.sh) runs the checks and builds a separate
release before switching the [systemd service](../deploy/email-butler.service).
It copies the Node binary into the release so Turbopack can launch its CSS
loader from inside the build directory. It keeps the previous release and backs
up the production database before switching. If the new release fails its
health check, the script can restart the previous release when the database
schema version still matches.

## Check the service

```bash
systemctl --user status email-butler
journalctl --user -u email-butler
tailscale serve status
```

Open the HTTPS URL on a device connected to the tailnet and check that Microsoft
sign-in returns you to Email Butler.
