import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBlockedAddress,
  validateProviderEndpointUrl,
  validateProviderHost,
  fetchWithProviderGuard,
} from '../ai/hostGuard.ts';
import { encryptSecret, decryptSecret, maskSecret } from '../ai/secretCrypto.ts';
import { resolveAiRoute } from '../ai/routingResolver.ts';
import { fetchModelCatalog, clearModelCatalogCache } from '../ai/modelCatalog.ts';

test('host guard rejects private IPv4, IPv6, mapped and public IP literals', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.1.1', '::1', 'fc00::1', 'fe80::2', '::ffff:127.0.0.1']) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
  assert.equal((await validateProviderEndpointUrl('https://8.8.8.8/v1')).valid, false);
});

test('host guard rejects DNS answers resolving to private addresses', async () => {
  const result = await validateProviderHost('https://api.example.com/v1', {
    lookup: async () => [{ address: '10.2.3.4', family: 4 } as never],
  });
  assert.equal(result, false);
});

test('host guard follows redirects manually and rejects a private redirect target', async () => {
  let calls = 0;
  const response = await fetchWithProviderGuard('https://redirect-test.example.net/v1', {}, {
    lookup: async () => [{ address: '93.184.216.34', family: 4 } as never],
    fetch: async () => {
      calls += 1;
      return new Response(null, { status: 302, headers: { Location: 'https://127.0.0.1/secret' } });
    },
  });
  assert.equal(response, null);
  assert.equal(calls, 1);
});

test('host allow-list permits bare hostnames only, never IPs', async () => {
  const old = process.env.AI_PROVIDER_ALLOW_HOSTS;
  process.env.AI_PROVIDER_ALLOW_HOSTS = 'internal-gateway';
  try {
    assert.equal((await validateProviderEndpointUrl('https://internal-gateway/v1')).valid, true);
    assert.equal((await validateProviderEndpointUrl('https://127.0.0.1')).valid, false);
  } finally {
    if (old === undefined) delete process.env.AI_PROVIDER_ALLOW_HOSTS;
    else process.env.AI_PROVIDER_ALLOW_HOSTS = old;
  }
});

test('provider secrets encrypt, decrypt, reject wrong keys and return a masked hint', async () => {
  const encrypted = await encryptSecret('super-secret-key', 'secret one');
  assert.notEqual(encrypted, 'super-secret-key');
  assert.equal(await decryptSecret(encrypted, 'secret one'), 'super-secret-key');
  await assert.rejects(() => decryptSecret(encrypted, 'secret two'));
  assert.equal(maskSecret('super-secret-key'), '••••••••ey');
});

test('routing chooses explicit, default, then deployment provider; stale falls through', () => {
  const providers = [{ id: 'custom', model: 'm1' }, { id: 'default', model: 'm2', isDefault: true }];
  assert.equal(resolveAiRoute({ featureChoice: { providerId: 'custom', model: 'x' }, providers, deploymentDefault: { id: 'env', model: 'gemini' } }).providerId, 'custom');
  assert.equal(resolveAiRoute({ featureChoice: { providerId: 'deleted', model: 'x' }, providers, deploymentDefault: { id: 'env', model: 'gemini' } }).providerId, 'default');
  assert.equal(resolveAiRoute({ providers: [], deploymentDefault: { id: 'env', model: 'gemini' } }).providerId, 'env');
  assert.equal(resolveAiRoute({ featureChoice: { providerId: 'bad', model: 'x' }, providers: [{ id: 'bad', model: 'a', incompatible: true }], deploymentDefault: null }).error, 'Selected provider is incompatible with this feature.');
});

test('model catalog parses, caches and uses a stubbed fetch', async () => {
  clearModelCatalogCache();
  let calls = 0;
  const result = await fetchModelCatalog({ baseUrl: 'https://catalog-test.example.net/v1', apiKey: 'x' }, {
    lookup: async () => [{ address: '93.184.216.34', family: 4 } as never],
    fetch: async () => { calls += 1; return Response.json({ data: [{ id: 'model-a' }] }); },
  });
  assert.deepEqual(result, { ok: true, models: ['model-a'] });
  await fetchModelCatalog({ baseUrl: 'https://catalog-test.example.net/v1', apiKey: 'x' }, {
    lookup: async () => [{ address: '93.184.216.34', family: 4 } as never],
    fetch: async () => { calls += 1; return Response.json({ data: [] }); },
  });
  assert.equal(calls, 1);
});

test('model catalog rejects provider bodies larger than 1 MiB', async () => {
  clearModelCatalogCache();
  const result = await fetchModelCatalog({ baseUrl: 'https://large-catalog.example.org/v1', apiKey: 'x' }, {
    lookup: async () => [{ address: '93.184.216.34', family: 4 } as never],
    fetch: async () => new Response(new Uint8Array(1024 * 1024 + 1)),
  });
  assert.deepEqual(result, { ok: false, models: [] });
});
