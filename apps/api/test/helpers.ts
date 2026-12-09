import crypto from 'node:crypto';
import type { FastifyInstance, HTTPMethods } from 'fastify';
import { buildApp } from '../src/app.js';

export type Json = any;

export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}@example.com`;
}

export async function startApp(): Promise<FastifyInstance> {
  const app = await buildApp({ logger: false });
  await app.ready();
  return app;
}

/** A tiny cookie-aware client on top of `app.inject`. */
export class Client {
  cookie = '';
  userId = '';
  email = '';
  name = '';
  personalWorkspaceId = '';

  constructor(readonly app: FastifyInstance) {}

  async request(
    method: HTTPMethods,
    url: string,
    payload?: unknown,
    headers: Record<string, string> = {},
  ) {
    const response = await this.app.inject({
      method,
      url: `/api${url}`,
      headers: {
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      ...(payload === undefined ? {} : { payload: payload as string | object | Buffer }),
    });

    const setCookie = response.headers['set-cookie'];
    const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    if (first) this.cookie = first.split(';')[0];

    return response;
  }

  json(response: { body: string }): Json {
    return response.body ? JSON.parse(response.body) : null;
  }
}

export type TestUser = Client & { password: string };

export async function registerUser(
  app: FastifyInstance,
  options: { email?: string; name?: string; password?: string } = {},
): Promise<TestUser> {
  const email = options.email ?? uniqueEmail();
  const name = options.name ?? 'Тестовый пользователь';
  const password = options.password ?? 'secret123';
  const client = new Client(app) as TestUser;
  client.password = password;

  const response = await client.request('POST', '/auth/register', { email, name, password });
  if (response.statusCode !== 201) {
    throw new Error(`register failed: ${response.statusCode} ${response.body}`);
  }

  const body = client.json(response);
  client.userId = body.user.id;
  client.email = email;
  client.name = name;
  client.personalWorkspaceId = body.workspaces[0]?.id ?? '';

  return client;
}

export async function login(client: Client): Promise<void> {
  const response = await client.request('POST', '/auth/login', {
    email: client.email,
    password: (client as TestUser).password,
  });
  if (response.statusCode !== 200) {
    throw new Error(`login failed: ${response.statusCode} ${response.body}`);
  }
}

export type Workspace = { id: string; name: string; slug: string; role: string; kind: string };

export async function createOrganization(owner: Client, name: string): Promise<Workspace> {
  const response = await owner.request('POST', '/workspaces', { name });
  if (response.statusCode !== 201) {
    throw new Error(`create workspace failed: ${response.statusCode} ${response.body}`);
  }
  return owner.json(response).workspace;
}

export async function inviteMember(
  inviter: Client,
  workspaceId: string,
  role: 'admin' | 'editor' | 'viewer' = 'editor',
): Promise<{ token: string; path: string }> {
  const response = await inviter.request('POST', `/workspaces/${workspaceId}/invitations`, { role });
  if (response.statusCode !== 201) {
    throw new Error(`invite failed: ${response.statusCode} ${response.body}`);
  }
  return inviter.json(response);
}

export async function acceptInvitation(member: Client, token: string): Promise<void> {
  const response = await member.request('POST', `/invitations/${token}/accept`);
  if (response.statusCode !== 200) {
    throw new Error(`accept invitation failed: ${response.statusCode} ${response.body}`);
  }
}

export type Vault = { id: string; name: string; workspaceId: string; accessMode: string };

export async function createVault(
  client: Client,
  workspaceId: string,
  name = 'Командный vault',
): Promise<Vault> {
  const response = await client.request('POST', '/vaults', { name, workspaceId });
  if (response.statusCode !== 201) {
    throw new Error(`create vault failed: ${response.statusCode} ${response.body}`);
  }
  return client.json(response).vault;
}

export async function createNote(
  client: Client,
  vaultId: string,
  input: { title: string; path?: string; body?: string },
): Promise<{ path: string; blobSha?: string }> {
  const response = await client.request('POST', `/vaults/${vaultId}/note`, input);
  if (response.statusCode !== 201) {
    throw new Error(`create note failed: ${response.statusCode} ${response.body}`);
  }
  return client.json(response).note;
}

export function attachmentPayload(
  filename: string,
  content: Buffer,
  field = 'file',
  contentType = 'application/octet-stream',
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = `----vault-test-${crypto.randomBytes(8).toString('hex')}`;
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${field}"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, content, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

export async function uploadAttachment(
  client: Client,
  vaultId: string,
  filename: string,
  content: Buffer,
): Promise<{ path: string }> {
  const { payload, headers } = attachmentPayload(filename, content);
  const response = await client.request('POST', `/vaults/${vaultId}/attachment`, payload, headers);
  if (response.statusCode !== 201) {
    throw new Error(`upload attachment failed: ${response.statusCode} ${response.body}`);
  }
  return client.json(response);
}

export async function tree(client: Client, vaultId: string): Promise<Json> {
  const response = await client.request('GET', `/vaults/${vaultId}/tree`);
  return client.json(response);
}
