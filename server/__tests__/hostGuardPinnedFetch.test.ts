import assert from 'node:assert/strict';
import https from 'node:https';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { fetchPinned } from '../ai/hostGuard.ts';

// Throwaway self-signed localhost certificate, test only.
const KEY = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQCkTKhQ6rjriG7U\n81qreBW1LRmgPC97FU0rcMkzqEYJryafaPi7cbNAbLNd929OiQh6NyzykFlK0yZ9\nLceLWkb2hvriL60vWr2zmLS6jAFKgEyDn6eUVfWWuDx9nrT054SKbdT2raywImWY\nXR05wtDxdI2zI1iRc19dWtz+3Yk1DqqKfCS6Iaiug9DiWeQv7cq4Qt2J9Xfsmlv6\nXwSh0bnyq2elOTUPMWf+W0DtL1mtd6JVdX+xM1+4R1hadsie0aYrfl3ohKQfizYy\nf4lTfTCP5N1OTC65aOFhD/q+udxhDUmpYj2oMTEDumlTHzJkmqhWwZXBjE4b/kl/\ndsPfoRhpAgMBAAECggEAAI9U+4Gb7mGL+c8iffcYy9dC1m2eE833cgXJCb4HDxK5\nD6NXRabrih//XyXwC9UiYZg9NPkSSij8tpcorkGOgFnmvPfrSoAFVCQEaaZUfXaB\nIZRdCSpfKIupg8a+Ax+kL1Hp1Iq0TfKwD0bcn00Z/S39KvZx330EfthHwdlAwHIy\nR5g5ChBAXR0mr85gWOhSMZl11Qnt+junfPHo4qoi0pvSvtfKhCDQoV1d8BrtMckN\nZibXt/xAwQYAUattlGvhZRjhQWzcZ1nGZJm90soeZU2bqi9SlxhowRAxSPyM/a9h\n8RHxKtFcle7ppI/a0XdToTxJM4x/v68ZTFYlLHICSQKBgQDeO+IqN6Z9aM027iUt\n/PgEGQwyZlDZ7DRjVFTBLZ564TkKFVKkgTAwS71E3YLa4W9Nr6AIzW7HJYmWX83S\noM2PNOUWwaORwqPauVzUjnpkNNo1A/ZM5foW+91na3JCdTi9450I+FbS1kw3v8cf\nBcESlLeZLpLA5y2gBuMHQJyHPwKBgQC9Q1O2K2neDbhbuOjh0GEG53FlyoHUEmWG\n3Pyz5ORcBHq/YKuxgcfMgbZ5Oj26WeMOfdHKw7R3A7z7q3mtkVtqqqFHkPdt0mHr\nePs/PdFL3z2DFT1N3Di01r1BvCkPVZ97NLWmcVkkJNXYATKTxFHVTfr3ag12Ejg6\njFHQk7peVwKBgDHJRJ+km/3YbrDxpQ6qb32rhtn7pf1MN2hRSjOE3s40iqzBniQQ\ndRU8wogc/+W9P0wuHjIao8illi9EAz4+nA6LEQ+KDfTnoAGuKSfNS4oLdR8PZixQ\nETj4797taUmOLUoNJe8Og5T0QVrz8c33YguhmYgNsP7aS5RgNpg3V1nNAoGBAJAT\nisxo7CTQSQH6F76fhN1enuKgcIjioEs0O2Mu4fBysIazrsBoTZMPQ7uxbIBKISFN\nAsHajaz0OY9UkEJjHzZqQnBamSEPQN+ir5ELHCMoBImfR5XYCYsQ1e4OsSstQUTn\ncUkNjJCJQgk3kCsRDkLVJDHol+rEH+3iF/4yF3PtAoGAC7FZv+YqFsqA4gqbC0Jq\nnEOkLrf4l/EXlQKoMnfcyT0kLSUulRrCpOnnl+6HpYgqBKP9mvDN8LJFGz1lLkBr\nSgeW+lOPHTXpIw4NugoCJ8dXZTI67FgWNgG2B/Q3wRfr/s1eqycBZ3ftZrDAsP0t\nfbTArGZJ9YFF5phYZ9FFy30=\n-----END PRIVATE KEY-----\n';
const CERT = '-----BEGIN CERTIFICATE-----\nMIIDCTCCAfGgAwIBAgIUVdwWRsUbausEKwYqtt0CcBVqNTAwDQYJKoZIhvcNAQEL\nBQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MB4XDTI2MTIwMTA4MjQwM1oXDTM2MTEy\nODA4MjQwM1owFDESMBAGA1UEAwwJbG9jYWxob3N0MIIBIjANBgkqhkiG9w0BAQEF\nAAOCAQ8AMIIBCgKCAQEApEyoUOq464hu1PNaq3gVtS0ZoDwvexVNK3DJM6hGCa8m\nn2j4u3GzQGyzXfdvTokIejcs8pBZStMmfS3Hi1pG9ob64i+tL1q9s5i0uowBSoBM\ng5+nlFX1lrg8fZ609OeEim3U9q2ssCJlmF0dOcLQ8XSNsyNYkXNfXVrc/t2JNQ6q\ninwkuiGoroPQ4lnkL+3KuELdifV37Jpb+l8EodG58qtnpTk1DzFn/ltA7S9ZrXei\nVXV/sTNfuEdYWnbIntGmK35d6ISkH4s2Mn+JU30wj+TdTkwuuWjhYQ/6vrncYQ1J\nqWI9qDExA7ppUx8yZJqoVsGVwYxOG/5Jf3bD36EYaQIDAQABo1MwUTAdBgNVHQ4E\nFgQUpSN9W8HPRs9aPGqpX1XrwWYBOeMwHwYDVR0jBBgwFoAUpSN9W8HPRs9aPGqp\nX1XrwWYBOeMwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEAPfJl\n4OZ0r2WZDPlJ9nzpbVHE2mWewR8DoBRZj//OxgNoJweolInz6g3aMXollIayHJts\nE1HptEYv1X1Hdh3VVhxI76Gj3KtgnOqDDkZKs1XhoTGSNj00ChQRFWNdrDuAYod8\n88k+k+pnTHeM8a6dlCXuHpKKvlRex349ZLQHcMUd/xuYbc9nfp6dsfBODEsxpFif\n0pXQXCuWRMbGDrE/HUqTuex5RyA/5RahUmxJINcGIgGsrgOmeq5aQHR4IS+g9Bcp\n0RDx6UDbCTFGp9W3i5eB8AfyXnbXxqqi/BTVsP5HK4HMJWuTSj6DmFqSUxTSoXfC\nJwXqtc9EUnKL5Lvgeg==\n-----END CERTIFICATE-----\n';

// Regression: Node 20+ calls a custom lookup with { all: true } and needs an array back.
// A single-address callback made every provider request fail with ERR_INVALID_IP_ADDRESS.
test('fetchPinned connects through the pinned address when the runtime requests all:true', async () => {
  const server = https.createServer({ key: KEY, cert: CERT }, (_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: [{ id: 'model-a' }] }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const previous = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  try {
    const response = await fetchPinned(`https://provider.example.test:${port}/v1/models`, { headers: { accept: 'application/json' } }, '127.0.0.1');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: [{ id: 'model-a' }] });
  } finally {
    if (previous === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = previous;
    await new Promise((resolve) => server.close(resolve));
  }
});
