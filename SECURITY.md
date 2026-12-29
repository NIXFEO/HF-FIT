# Security policy

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Report it privately through GitHub: on the repository page, open the **Security** tab
and click **Report a vulnerability**. You will get an answer as soon as possible, and
a fix will be released before the details are made public.

## Supported versions

Only the latest release receives security fixes.

## Scope and design notes

HF Fit is a local application. By default:

- the server listens on `127.0.0.1` only (`HOST` to change it) and checks the `Host` header
  against loopback names, the bound address and `HFFIT_ALLOWED_HOSTS` (DNS-rebinding
  protection); when bound to `0.0.0.0` or `::`, LAN names must be listed explicitly;
- state-changing API calls require the `x-hffit-request: 1` header (no cross-site requests);
- the Hugging Face token is stored in `~/.config/hf-fit/config.json` with mode 600 (on
  Windows, where file modes do not apply, it is protected by your user profile
  permissions), never in `data/store.json`, and is never returned by the API;
- the interface loads no third-party resource (fonts are bundled, strict Content Security Policy).

Exposing HF Fit to a network you do not trust is not supported.
