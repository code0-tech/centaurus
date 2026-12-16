# HubSpot action

Create, update, search and link HubSpot CRM records, add notes and react to signed webhooks.

## Setup

1. Create a HubSpot private app. Grant read or write scopes only for the CRM
   objects the flow uses. Include permissions for both sides of an association.
2. Give each CRM node its own `accessToken` from a flow secret. The search
   filter and association builders run locally without credentials.
3. For webhooks, deploy the matching `rest-action` with HubSpot authentication
   support. Both actions use Hercules 1.9.x.
   Choose an event below and set the route. Under **HubSpot webhook
   credentials**, set `clientSecret` to the sending app's secret and
   `requestUrl` to the exact public URL including the query string.
   The path and query must reach the REST action unchanged.
4. Configure the app's webhook target for that route. Use one subscription
   kind per typed route. A batch that mixes kinds fails validation as a whole.
   For a contact property change, choose the watched property in HubSpot.
   For a deal stage change, subscribe to the `dealstage` property.

For form submissions, use a workflow with a form submission enrollment
trigger and a signed **Send a webhook** POST action. Include the fields the
flow needs, for example `{"formId":"trial","properties":{"email":"lead@example.org"}}`.

### Signature verification

The REST action checks the [HubSpot signature](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/request-validation)
against the original request body before starting a flow. It prefers v3 and
rejects timestamps outside a five-minute window. It also supports v1 and v2,
which do not include a timestamp. HubSpot [retries CRM event deliveries](https://developers.hubspot.com/docs/api-reference/legacy/webhooks/guide)
if it gets no response within five seconds. Use the REST response node to
acknowledge a batch promptly. Deduplicate deliveries before performing writes
using the portal, subscription and event details.

The trigger exposes the parsed `payload` and signed `raw_body`.
`hubspotVerifyWebhookSignature` can recheck the unchanged trigger input.
Supply the public URL for v2 or v3. A missing raw body or a mismatch with
the parsed payload returns false.

## ENV

| Variable | Default | Purpose |
| --- | --- | --- |
| `HERCULES_AQUILA_URL` | `localhost:50051` | Aquila gRPC address |
| `HERCULES_AUTH_TOKEN` | Empty | Action authentication |
| `HERCULES_ACTION_ID` | `hubspot-action` | Module identifier |
| `HERCULES_SDK_VERSION` | `1.9.0` | SDK version advertised to Aquila |

The legacy variables `AQUILA_URL`, `AUTH_TOKEN`, `ACTION_ID` and `VERSION`
are fallbacks. Keep HubSpot credentials in the flow.

## Events

CRM deliveries contain an array of 1 to 100 events. Form workflows send a JSON object.

| Event | HubSpot source |
| --- | --- |
| `HubSpotContactCreatedWebhook` | `contact.creation` |
| `HubSpotContactPropertyChangedWebhook` | `contact.propertyChange` |
| `HubSpotDealCreatedWebhook` | `deal.creation` |
| `HubSpotDealStageChangedWebhook` | `deal.propertyChange` on `dealstage` |
| `HubSpotCompanyCreatedWebhook` | `company.creation` |
| `HubSpotFormSubmittedWebhook` | Signed workflow webhook |

## Functions

| Node | Parameters in order | Returns |
| --- | --- | --- |
| `hubspotCreateContact` | `accessToken, email, properties?` | `HUBSPOT_CONTACT` |
| `hubspotUpdateContact` | `accessToken, contactId, properties` | `HUBSPOT_CONTACT` |
| `hubspotGetContactByEmail` | `accessToken, email` | `HUBSPOT_CONTACT` |
| `hubspotCreateDeal` | `accessToken, name, pipeline, stage, amount?, properties?` | `HUBSPOT_DEAL` |
| `hubspotUpdateDeal` | `accessToken, dealId, properties` | `HUBSPOT_DEAL` |
| `hubspotCreateCompany` | `accessToken, name, properties?` | `HUBSPOT_COMPANY` |
| `hubspotAssociate` | `accessToken, fromObjectType, fromId, toObjectType, toId, associationType?` | `BOOLEAN` |
| `hubspotAddNote` | `accessToken, objectType, objectId, body, properties?` | `HUBSPOT_NOTE` |
| `hubspotSearchObjects` | `accessToken, objectType, filters, query?, properties?, limit?` | `HUBSPOT_SEARCH_RESULT` |
| `hubspotVerifyWebhookSignature` | `clientSecret, input, requestUrl?` | `BOOLEAN` |
| `hubspotCreateSearchFilter` | `propertyName, operator, value?, values?, highValue?` | `HUBSPOT_SEARCH_FILTER` |
| `hubspotCreateAssociationType` | `associationTypeId, associationCategory?` | `HUBSPOT_ASSOCIATION` |

Use internal HubSpot names in `properties`. The action sends text, numbers
and booleans as strings. Explicit node arguments take precedence over
duplicate keys. A JSON object string is also accepted at runtime.

Search combines [up to six filters](https://developers.hubspot.com/docs/api/crm/search)
with AND and returns one page of up to 200 records
(default 25). Use `values` for `IN` and `NOT_IN`, both `value` and
`highValue` for `BETWEEN`, and no operand for `HAS_PROPERTY` or
`NOT_HAS_PROPERTY`. Other operators require `value`.

Associations use the default link unless you specify a type. Adding a note
creates it before linking it. If linking fails, use the returned note ID
to retry just the association.

## Development

Use Node 24 and the npm version pinned in `package.json`.

```sh
corepack npm ci
corepack npm run typecheck
corepack npm test
corepack npm run build
npx hercules export src/index.ts -o /tmp/hubspot-module.json
```
