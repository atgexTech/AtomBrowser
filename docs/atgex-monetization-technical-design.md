# Atgex monetization: technical design

**Status:** Atom's product-scoped subscription client is being integrated against the local Identity test service. Managed AI remains dependent on the separate server gateway.

Identity's product-isolated Atom Browser subscription requirements are specified in [AB-ID-001](identity-atombrowser-subscriptions-spec.md).

## Goals

- Keep normal browsing, extensions and local research usable without a paid account.
- Sell cloud AI and cross-device work features through Atgex Identity.
- Enforce plans and AI limits on Atgex servers. Browser state is never an authority for paid access.
- Keep prompts and browsing history out of billing records by default.

## Service boundaries

| Component | Responsibility |
| --- | --- |
| Atom Browser | UI, local/BYOK AI, account sign-in, explicit sync, display plan and usage returned by services. |
| `identity.atgex.tech` | Accounts and sessions, subscription state, entitlements, checkout/portal redirects, sync metadata. |
| `ai.atgex.tech` | Authenticated AI proxy, model routing, quota reservation and settlement, rate limits, usage accounting. |
| Payment provider | Payment methods and recurring charges. Identity consumes signed webhooks; card data does not pass through Atom. |

The legacy Go prototype in `server/` is not part of this design and is not launched by Atom. Identity remains the account authority.

## Current Atom integration

The Rust client uses `https://identity.atgex.tech`, sends native app authentication requests, and returns session tokens to Electron main only. Electron encrypts the session using the OS secure storage. Renderer code receives the profile, never the access token.

The account-data transport is now available through the existing `account` IPC action:

```js
{ operation: "dataGet" }
{ operation: "dataPut", appId: "atombrowser", key: "preferences", value: { ... } }
{ operation: "dataDelete", appId: "atombrowser", key: "preferences" }
```

The Rust client validates Identity's `appId` and key character/length rules and rejects JSON values over 64 KiB before sending them. Calls require an active session and the bearer token stays in Electron main. This transport is a building block; it does not yet turn on background sync or claim a paid plan.

Use the existing API only for small, user-approved values, for example sync preferences or research metadata. Do not put entitlements, payment state, raw browsing history, credentials, or large capsule contents in `/api/v1/account/data`. Identity's 64 KiB value limit makes that endpoint unsuitable for capsule blobs.

## Identity billing API

The Node.js Identity test service exposes the product-scoped routes below. All require a valid native Bearer session except the public plans catalog and checkout return page. API errors keep Identity's `{ "error": { "code", "message" } }` envelope. The Atom client defaults to this local service in development; packaged releases remain pinned to `https://identity.atgex.tech`.

### Read server-authoritative entitlements

`GET /api/v1/billing/entitlements`

```json
{
  "plan": "pro",
  "status": "active",
  "currentPeriodEnd": "2027-01-30T00:00:00Z",
  "entitlements": [
    { "featureKey": "ai.managed", "value": { "enabled": true, "limit": 12000, "unit": "credits" } },
    { "featureKey": "research.deep", "value": { "enabled": true } },
    { "featureKey": "sync.capsules", "value": { "enabled": true, "limit": 1073741824, "unit": "bytes" } }
  ],
  "usage": { "ai.managed": 1830 }
}
```

The limits are configuration owned by the service, not constants in the browser. `plan` is one of `free`, `pro`, `team`, `enterprise`; `status` is `none`, `trialing`, `active`, `past_due`, `canceled` or `expired`. A canceled plan may retain entitlements until `periodEndsAt`. Unknown fields must be ignored by clients so the contract can grow.

### Start or manage a subscription

- `GET /api/v1/products/atombrowser/plans` returns only active Atom Browser plans and server-provided prices.
- `GET /api/v1/products/atombrowser/subscription` returns the signed-in user's Atom-only status, entitlements and usage.
- `POST /api/v1/products/atombrowser/checkout` accepts `{ "productId": "atombrowser", "planId", "interval", "successUrl", "cancelUrl" }`, requires `Idempotency-Key`, and returns `{ "checkoutUrl", "checkoutId", "expiresAt" }`.
- `POST /api/v1/products/atombrowser/subscription/cancel` accepts `{ "atPeriodEnd": true }` and affects Atom Browser only.
- `POST /api/v1/products/atombrowser/billing-portal` returns an Atom product management path.
- The service validates plan IDs and return URL origins against server configuration. In development, Atom reads the test checkout details and confirms mock payment with the native Bearer session inside the app. In packaged builds, Atom opens only an HTTPS checkout URL; provider secrets never reach the client.
- The payment provider webhook terminates on the server. Verify signatures, persist each external event ID once, and update subscription/entitlements transactionally. Never accept a plan name from the desktop client as proof of purchase.

In local `BILLING_PROVIDER=mock` mode, checkout uses `/test-checkout.html` and the Atom UI completes the signed-in test checkout through the protected `/api/v1/test/billing/checkouts/:id/complete` API. It does not open a browser that lacks the native app's Bearer token. The mock path is disabled in packaged releases.

## Managed AI gateway proposal

Keep the current local and user-configured OpenAI-compatible provider modes. Add a separate managed mode with a fixed origin, `https://ai.atgex.tech`; users cannot replace this URL from the renderer. The Electron main process attaches the Identity bearer token. No Atgex provider key is shipped in the app.

Use OpenAI-compatible routes for chat and embeddings. The gateway must:

1. Authenticate the session with Identity using a private service-to-service check.
2. Resolve the user's current entitlement and model allowlist on the server.
3. Reserve enough credits before contacting a provider; reject a request that cannot be covered.
4. Route to a server-held provider key and enforce request, token and concurrency limits.
5. Settle the reservation from actual provider usage, or release it if the request fails before work begins.
6. Return a request ID and remaining credits in response headers; return stable JSON error codes such as `plan_required`, `insufficient_credits`, `model_unavailable` and `rate_limited`.

For streamed chat, forward SSE without buffering the whole answer and include final usage in a terminal usage event. Make settlement idempotent by request ID. Store model, token counts, feature and cost units in the usage ledger; do not retain prompt/response text for billing. The browser may show a cached quota for convenience, but only the gateway can authorize a paid request.

Page context still requires the existing explicit privacy setting. The managed route must not silently add open tabs, history, or page contents to a request. The UI shows which provider receives the prompt and context before a managed request is sent.

## Plan mapping

| Capability | Free | Pro | Team / Enterprise |
| --- | --- | --- | --- |
| Core browsing, extensions, customization | Yes | Yes | Yes |
| Local AI or user's own API key | Yes | Yes | Yes |
| Atgex-managed AI credits | Small configured allowance | Larger configured allowance | Shared/pooled allowance by organization |
| Local research, notes, tables, charts | Yes | Yes | Yes |
| Deep research and managed source analysis | — or small trial allowance | Yes | Yes |
| Cross-device capsule sync | — | Personal quota | Shared team spaces and quota |
| Admin policies and managed extension lists | — | — | Yes |

Treat the table as product configuration. The service returns feature flags and quotas; it must not be duplicated as a client-side security check.

## Data model and operational requirements

Identity should keep subscription and entitlement records separate from generic user app data. A minimal relational model is:

- `subscriptions`: user/org, provider references, plan, status, current period and cancellation timestamps.
- `entitlements`: user/org, feature code, limit, reset period and source subscription.
- `billing_webhook_events`: unique provider event ID, processing status and timestamps for idempotent replay.
- `usage_ledger`: unique gateway request ID, user/org, feature, model, input/output token counts, charged credits and timestamp.
- `organizations` and `memberships`: required before Team seats and pooled billing are enabled.

Keep payment provider references and billing timestamps; do not store card numbers. Add rate limits to login, checkout, entitlement reads and AI gateway calls. Log request IDs and outcome codes, not secrets or prompt content. Make billing exports and account deletion policy explicit before production rollout.

Capsule sync needs a separate object API and quota enforcement once it exceeds the Identity key-value limit. A future design should use authenticated upload/download URLs, per-object hashes, size limits, retention rules and a clear conflict policy. Until that is live, capsules remain local and the UI must not imply they are backed up.

## Delivery order

1. Deploy Identity entitlements and subscription records, with a server-owned free plan and no checkout button until payment webhooks are verified.
2. Deploy checkout/portal and signed webhook processing; expose `GET /billing/entitlements`.
3. Deploy the AI gateway, usage reservations and settlement; test failure, retry, streaming disconnect and duplicate request paths in the service repo.
4. Add Electron managed-AI mode and an Account page showing plan, usage, renewal date and checkout/portal actions. Keep BYOK/local AI available when signed out or out of credits.
5. Add capsule object sync and Team organizations only after the storage quota and recovery behavior are in place.

The service implementation belongs in the Atgex Identity and AI service repositories. Atom can integrate the contract, but cannot activate paid access until those server endpoints exist and are deployed.
