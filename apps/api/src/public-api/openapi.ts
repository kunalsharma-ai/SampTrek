import { config } from '../common/config';
import { EVENT_NAMES, WEBHOOK_EVENTS } from '../webhooks/webhook.events';
import { API_SCOPES, SCOPE_NAMES } from './api-keys';

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const pageOf = (item: string) => ({ type: 'object', properties: { data: { type: 'array', items: ref(item) }, nextCursor: { type: 'string', nullable: true, description: 'Pass as `cursor` to get the next page. Null on the last page.' } } });
const limit = { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } };
const cursor = { name: 'cursor', in: 'query', schema: { type: 'string' }, description: '`nextCursor` from the previous page.' };
const projectRef = { name: 'ref', in: 'path', required: true, schema: { type: 'string' }, description: 'Project code (PRX10001) or id.' };
const countryCode = { name: 'countryCode', in: 'path', required: true, schema: { type: 'string', pattern: '^[A-Za-z]{2}$' } };
const date = (name: string, d: string) => ({ name, in: 'query', schema: { type: 'string', format: 'date-time' }, description: d });
const json = (schema: object) => ({ content: { 'application/json': { schema } } });
const sbxLimit = { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 200 } };
const sbxCursor = { name: 'cursor', in: 'query', schema: { type: 'string' }, description: '`next_cursor` from the previous page.' };
const sbxPage = { type: 'object', properties: { data: { type: 'array', items: ref('SampbidxProject') }, next_cursor: { type: 'string', nullable: true }, has_more: { type: 'boolean' } } };
const errors = {
  '401': { description: 'Missing, invalid, revoked or expired key.' },
  '403': { description: 'The key lacks the permission (scope) this call needs.' },
  '404': { description: 'Not found in your organization.' },
  '429': { description: 'Rate limit reached. See Retry-After.' },
};
const op = (summary: string, scope: string | null, extra: object, ok: object) => ({
  summary,
  ...(scope ? { description: `Needs the \`${scope}\` permission.`, 'x-scope': scope } : {}),
  ...extra,
  responses: { '200': { description: 'OK', ...json(ok) }, ...errors },
});

/** OpenAPI 3.0 description of the public API, served at /api/v1/public/openapi.json. */
export function openApiSpec() {
  const status = { type: 'string', enum: ['DRAFT', 'TEST', 'LIVE', 'HOLD', 'CLOSED'] };
  return {
    openapi: '3.0.3',
    info: {
      title: 'SampTrek public API',
      version: '1.0.0',
      description: `Read projects, fieldwork progress, sessions, quotas and finance, and change project, market and vendor link status. Authenticate with an API key from Settings → API and webhooks. Permissions: ${SCOPE_NAMES.map((s) => `${s} (${API_SCOPES[s]})`).join('; ')}. Webhook events: ${EVENT_NAMES.map((e) => `${e}: ${WEBHOOK_EVENTS[e]}`).join(' ')}`,
    },
    servers: [{ url: `${config.publicBaseUrl}/api/v1/public` }],
    security: [{ bearer: [] }, { apiKeyHeader: [] }],
    paths: {
      '/me': { get: op('The key and organization making the call', null, {}, ref('Me')) },
      '/projects': {
        get: op('List projects, newest first', 'projects:read', {
          parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['DRAFT', 'TEST', 'LIVE', 'HOLD', 'CLOSED', 'INVOICED'] } }, date('updatedSince', 'Only projects changed at or after this time.'), limit, cursor],
        }, pageOf('ProjectSummary')),
      },
      '/projects/{ref}': {
        get: op('A project with its markets, vendor links and session counts', 'projects:read', { parameters: [projectRef] }, ref('Project')),
        patch: op('Change project status or field dates', 'projects:write', {
          parameters: [projectRef],
          requestBody: { required: true, ...json({ type: 'object', additionalProperties: false, properties: { status, fieldStartAt: { type: 'string', format: 'date', nullable: true }, fieldEndAt: { type: 'string', format: 'date', nullable: true } } }) },
        }, ref('Project')),
      },
      '/projects/{ref}/markets/{countryCode}': {
        patch: op('Change a market status or target', 'projects:write', {
          parameters: [projectRef, countryCode],
          requestBody: { required: true, ...json({ type: 'object', additionalProperties: false, properties: { status, targetCompletes: { type: 'integer', minimum: 1 } } }) },
        }, ref('Project')),
      },
      '/projects/{ref}/markets/{countryCode}/vendor-links/{linkId}': {
        patch: op('Pause, reopen or close a vendor link, or change its target', 'projects:write', {
          parameters: [projectRef, countryCode, { name: 'linkId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, ...json({ type: 'object', additionalProperties: false, properties: { status: { type: 'string', enum: ['ACTIVE', 'PAUSED', 'CLOSED'] }, targetCompletes: { type: 'integer', minimum: 1 } } }) },
        }, ref('Project')),
      },
      '/projects/{ref}/sessions': {
        get: op('Respondent sessions (live traffic only), newest first', 'sessions:read', {
          parameters: [projectRef, { name: 'status', in: 'query', schema: { type: 'string', enum: ['STARTED', 'COMPLETE', 'TERMINATE', 'QUOTA_FULL', 'QUALITY_FAIL', 'DUPLICATE', 'SECURITY_REJECT', 'PARTIAL', 'TECHNICAL_ERROR'] } }, date('outcomeSince', 'Only sessions that ended at or after this time.'), limit, cursor],
        }, pageOf('Session')),
      },
      '/projects/{ref}/quotas': { get: op('Quota cells per market', 'quotas:read', { parameters: [projectRef] }, { type: 'object' }) },
      '/clients': { get: op('Clients that have a project, newest first, with a hash for each logo', 'projects:read', { parameters: [limit, cursor] }, pageOf('Client')) },
      '/clients/{id}/logo': {
        get: {
          ...op("A client's logo", 'projects:read', { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }] }, {}),
          responses: { '200': { description: 'The picture', content: { 'image/*': { schema: { type: 'string', format: 'binary' } } } }, ...errors },
        },
      },
      '/invoices': { get: op('Client invoices, newest first', 'finance:read', { parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['DRAFT', 'SENT', 'PAID', 'VOID'] } }, date('updatedSince', 'Only invoices changed at or after this time.'), limit, cursor] }, pageOf('Invoice')) },
      '/sample-requests': { get: op('Marketplace sample requests (launches) for Supply360, latest change first', 'marketplace:read', { parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['OPEN', 'CANCELLED', 'COMPLETED'] } }, date('updatedSince', 'Only sample requests changed at or after this time.'), limit, cursor] }, { type: 'object' }) },
      '/sample-requests/{code}': { get: op('One sample request: audience segment, panel attribute keys and saved values, quotas, markets with released completes, and the plan of every wave (batch sizes per market)', 'marketplace:read', { parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }] }, { type: 'object' }) },
      '/sampbidx/health': { get: op('SampBidx connection test: checks the key and lists its permissions', null, {}, { type: 'object', properties: { ok: { type: 'boolean' }, organisation: { type: 'string' }, permissions: { type: 'array', items: { type: 'string' } }, missing_permissions: { type: 'array', items: { type: 'string' } } } }) },
      '/sampbidx/projects': {
        get: op('SampBidx: all projects, oldest first (order stays the same while paging)', 'projects:read', { parameters: [sbxLimit, sbxCursor] }, sbxPage),
        post: {
          summary: 'SampBidx: create a draft project from a won bid, once per sampbidx_bid_id',
          description: 'Needs the `projects:create` permission. Send `Idempotency-Key: sbx-project-<bid id>`. 201 = created, 200 = the bid has this project already. Values the bid does not have (often the CPI per country) are listed in needs_attention and completed by the project manager; nothing is invented. 409 = plan full or created at this moment; 422 = data SampTrek cannot use (inactive or unknown client).',
          'x-scope': 'projects:create',
          requestBody: { required: true, ...json(ref('SampbidxWonBid')) },
          responses: { '201': { description: 'Created', ...json(ref('SampbidxProject')) }, '200': { description: 'The bid has this project already', ...json(ref('SampbidxProject')) }, '400': { description: 'Invalid body' }, '409': { description: 'Plan full, or being created at this moment' }, '422': { description: 'Data SampTrek cannot use' }, ...errors },
        },
      },
      '/sampbidx/projects/updated-since': { get: op('SampBidx: projects changed at or after `since`, also deleted ones (status cancelled)', 'projects:read', { parameters: [{ name: 'since', in: 'query', required: true, schema: { type: 'string', format: 'date-time' } }, sbxLimit, sbxCursor] }, sbxPage) },
      '/sampbidx/projects/status-summary': { get: op('SampBidx: number of projects by status', 'projects:read', {}, { type: 'object', properties: { data: { type: 'object', additionalProperties: { type: 'integer' } }, total: { type: 'integer' } } }) },
      '/sampbidx/projects/{project_id}': { get: op('SampBidx: one project', 'projects:read', { parameters: [{ name: 'project_id', in: 'path', required: true, schema: { type: 'string' } }] }, ref('SampbidxProject')) },
      '/bills': { get: op('Vendor bills, newest first', 'finance:read', { parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['DRAFT', 'APPROVED', 'PAID', 'VOID'] } }, date('updatedSince', 'Only bills changed at or after this time.'), limit, cursor] }, pageOf('Bill')) },
    },
    components: {
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer', description: 'Authorization: Bearer pjx_...' },
        apiKeyHeader: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
      },
      schemas: {
        Me: { type: 'object', properties: { organization: { type: 'object' }, key: { type: 'object', properties: { name: { type: 'string' }, prefix: { type: 'string' }, scopes: { type: 'array', items: { type: 'string' } }, expiresAt: { type: 'string', nullable: true } } } } },
        ProjectSummary: { type: 'object', properties: { id: { type: 'string' }, projectCode: { type: 'string' }, name: { type: 'string' }, status: { type: 'string' }, category: { type: 'string' }, targetCompletes: { type: 'integer' }, completes: { type: 'integer' }, markets: { type: 'array', items: { type: 'object' } }, client: { type: 'object' }, fieldStartAt: { type: 'string', nullable: true }, fieldEndAt: { type: 'string', nullable: true }, updatedAt: { type: 'string' } } },
        Project: { type: 'object', properties: { id: { type: 'string' }, projectCode: { type: 'string' }, name: { type: 'string' }, status: { type: 'string' }, markets: { type: 'array', items: { type: 'object', properties: { countryCode: { type: 'string' }, status: { type: 'string' }, targetCompletes: { type: 'integer' }, completes: { type: 'integer' }, cpi: { type: 'number' }, currency: { type: 'string' }, sessions: { type: 'object', additionalProperties: { type: 'integer' } }, vendorLinks: { type: 'array', items: { type: 'object' } } } } } } },
        Client: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, code: { type: 'string' }, logo: { type: 'object', nullable: true, description: 'Null when the client has no logo.', properties: { hash: { type: 'string', description: 'Another value means the logo changed.' } } } } },
        Session: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' }, statusDetail: { type: 'string', nullable: true }, outcomeVerified: { type: 'boolean' }, approval: { type: 'string' }, vendorRespondentId: { type: 'string' }, countryCode: { type: 'string' }, vendor: { type: 'object' }, startedAt: { type: 'string' }, outcomeAt: { type: 'string', nullable: true }, revenue: { type: 'number', nullable: true }, payout: { type: 'number', nullable: true }, currency: { type: 'string' } } },
        Invoice: { type: 'object', properties: { id: { type: 'string' }, number: { type: 'string' }, status: { type: 'string' }, currency: { type: 'string' }, subtotal: { type: 'number' }, taxAmount: { type: 'number' }, total: { type: 'number' }, project: { type: 'object' }, client: { type: 'object' } } },
        SampbidxWonBid: { type: 'object', required: ['sampbidx_bid_id', 'client_name', 'project_name'], description: 'SampTrek Integration Specification 1.0, part 7. Unknown fields are ignored.', properties: { sampbidx_bid_id: { type: 'string' }, bid_ref: { type: 'string' }, rfq_ref: { type: 'string' }, rfq_external_id: { type: 'string' }, client_id: { type: 'string' }, client_name: { type: 'string' }, client_external_id: { type: 'string' }, project_name: { type: 'string' }, project_description: { type: 'string', nullable: true }, awarded_contract_value: { type: 'string' }, currency: { type: 'string' }, project_start_date: { type: 'string', format: 'date' }, expected_completion_date: { type: 'string', format: 'date' }, project_owner: { type: 'object', properties: { sampbidx_user_id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' } } }, project_location: { type: 'string' }, category: { type: 'string', description: 'quantitative or qualitative' }, industry: { type: 'string' }, countries: { type: 'array', items: { type: 'object', properties: { country: { type: 'string' }, spec: { type: 'object', description: 'sampleSize, loi, ir, languages, cpi' } } } }, documents: { type: 'array', items: { type: 'object' } }, quotation_url: { type: 'string' } } },
        SampbidxProject: { type: 'object', properties: { project_id: { type: 'string' }, project_code: { type: 'string' }, project_name: { type: 'string' }, client_name: { type: 'string' }, sampbidx_bid_id: { type: 'string', nullable: true }, bid_ref: { type: 'string', nullable: true }, project_manager: { type: 'object', properties: { name: { type: 'string' } } }, created_at: { type: 'string' }, start_date: { type: 'string', nullable: true }, expected_completion_date: { type: 'string', nullable: true }, actual_completion_date: { type: 'string', nullable: true }, status: { type: 'string', enum: ['new', 'testing', 'in_progress', 'on_hold', 'completed', 'closed', 'cancelled'] }, completion_percent: { type: 'integer', description: 'Left out when the project has no target yet' }, closure_date: { type: 'string', nullable: true }, project_url: { type: 'string' }, updated_at: { type: 'string' }, needs_attention: { type: 'array', items: { type: 'string' }, description: 'Only in the answer to create' } } },
        Bill: { type: 'object', properties: { id: { type: 'string' }, number: { type: 'string' }, status: { type: 'string' }, currency: { type: 'string' }, subtotal: { type: 'number' }, taxAmount: { type: 'number' }, total: { type: 'number' }, vendor: { type: 'object' } } },
      },
    },
  };
}
