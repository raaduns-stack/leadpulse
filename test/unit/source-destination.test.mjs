import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createTlsServer, connect as tlsConnect } from 'node:tls';
import { resolveSourceDestination } from '../../src/sourceDestination.ts';
import { sourceTlsOptions } from '../../src/sourceTlsOptions.ts';

test('blocks restricted IPv4 and IPv6 literals and permits public literals', async () => {
  for (const host of ['127.0.0.1','10.20.30.40','::1','169.254.169.254','fe80::1','::ffff:127.0.0.1']) await assert.rejects(resolveSourceDestination(host), /not allowlisted/);
  assert.deepEqual(await resolveSourceDestination('8.8.8.8'), { address: '8.8.8.8', family: 4 });
  assert.deepEqual(await resolveSourceDestination('2606:4700:4700::1111'), { address: '2606:4700:4700::1111', family: 6 });
});

test('rejects mixed, empty and failing DNS answers', async () => {
  await assert.rejects(resolveSourceDestination('mixed.example', async () => [{address:'8.8.8.8',family:4},{address:'10.0.0.8',family:4}]), /not allowlisted/);
  await assert.rejects(resolveSourceDestination('empty.example', async () => []), /did not resolve/);
  await assert.rejects(resolveSourceDestination('broken.example', async () => { throw new Error('DNS failure'); }), /DNS failure/);
});

test('resolves each attempt afresh and pins each chosen IP', async () => {
  const answers=['8.8.8.8','1.1.1.1']; let calls=0;
  const resolver=async () => [{address:answers[calls++],family:4}];
  const first=await resolveSourceDestination('rebind.example',resolver);
  const second=await resolveSourceDestination('rebind.example',resolver);
  assert.equal(first.address,'8.8.8.8'); assert.equal(first.servername,'rebind.example'); assert.equal(second.address,'1.1.1.1');
});

test('shared TLS options require verification and preserve hostname SNI', () => {
  assert.deepEqual(sourceTlsOptions({address:'8.8.8.8',family:4,servername:'db.example'},true),{rejectUnauthorized:true,servername:'db.example'});
  assert.equal(sourceTlsOptions({address:'8.8.8.8',family:4},false),false);
});

test('real TLS handshake rejects a trusted certificate with mismatched hostname/SNI', async () => {
  const cert = "-----BEGIN CERTIFICATE-----\nMIIDKzCCAhOgAwIBAgIUQYKuapdaVvzpsKiLGOmlqXFmiLgwDQYJKoZIhvcNAQEL\nBQAwGDEWMBQGA1UEAwwNd3JvbmcuZXhhbXBsZTAeFw0yNjEyMjkwNjQxMjJaFw0z\nNjEyMjYwNjQxMjJaMBgxFjAUBgNVBAMMDXdyb25nLmV4YW1wbGUwggEiMA0GCSqG\nSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCkyjCRzqBOroJplPZG33hIkYOZp3cH24Yl\nH+7R3x+y81pqFhy9Cc51cs7sq/cKxDlSKVQ0Lfh0S0/LHrmLvKKbYrQVyVCpclE8\nW5sxFF4JtswwtEfCion2YPG7B6IhbkNRiyNPVc/jxmXd3jM2Gw0Hu27PQ4UM0fW0\nlmKinkOHS6T/R58QhE95rjCWSH8uxmOEi3oNBga1ibSa+fKsIxPHeQh+pQ68lx2Y\niGjzlrd9xCdWg2VMBgR7ZSkSP7RJKNiZquCT1supTr1dX8xWSpS2w5R0jwmkwhIi\nRTWQgpHaAelLgofRUjB2EaNDZQ0Gb0HCefRsfftlureUF4pawJvFAgMBAAGjbTBr\nMB0GA1UdDgQWBBSTG8ucmyr3jbQokYA/GRsNtRCqzzAfBgNVHSMEGDAWgBSTG8uc\nmyr3jbQokYA/GRsNtRCqzzAPBgNVHRMBAf8EBTADAQH/MBgGA1UdEQQRMA+CDXdy\nb25nLmV4YW1wbGUwDQYJKoZIhvcNAQELBQADggEBAAtdr7RG41Ci1qtLEQqjiK2B\nFrgGvXlUiTXoX9NK5PhBJh8UWaZTEyrIWegBc9GayShbqHK2ghgipYshV9hyX2xD\nGpkLo65Wp1Ks5UrfZW9whv23911wb4c4g5d3jh97W+h5etJaBPT6jYIsaFGe+dm1\nWTyRv9Db2May6cBuuaMoFzEq9JgOu1VTvHiR1vu1qbyAjJjGKyhCL1whhhOeLQXt\nVI/8/1KI+es/M4ipSLM5D1DphdGVtTLcNcyEK2Z4rpDPn0qkYKK383nehgw/Svkk\n5eG+fOeZWF8LO9GvSkbDJTcCDfpoZAWwY0bCIPOQaYPV58xdvTnOb68nOFHDp5A=\n-----END CERTIFICATE-----";
  const key = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQCkyjCRzqBOroJp\nlPZG33hIkYOZp3cH24YlH+7R3x+y81pqFhy9Cc51cs7sq/cKxDlSKVQ0Lfh0S0/L\nHrmLvKKbYrQVyVCpclE8W5sxFF4JtswwtEfCion2YPG7B6IhbkNRiyNPVc/jxmXd\n3jM2Gw0Hu27PQ4UM0fW0lmKinkOHS6T/R58QhE95rjCWSH8uxmOEi3oNBga1ibSa\n+fKsIxPHeQh+pQ68lx2YiGjzlrd9xCdWg2VMBgR7ZSkSP7RJKNiZquCT1supTr1d\nX8xWSpS2w5R0jwmkwhIiRTWQgpHaAelLgofRUjB2EaNDZQ0Gb0HCefRsfftlureU\nF4pawJvFAgMBAAECggEAHlpEkHK56cwwZrCinSLHtbwhvIFRRh/76SYk18DMhqpW\nvsAUaoheIBl1vjedgPzsHvNQWG0YPJlrmNrvq6qi29KWH4YtZoyRJHguEV/yQ0FJ\ngnYOWqmoaDpqg/vPs+8qlKA3cIM6j7aJKFDnZ2GbqI8wRZpm7RnWMz1Y7SGQCCEN\nTiYdXB/kbMIoyYqw5Z/fz38uB/FJYS1g1p02f+EJPcfIeVx3VA2v8OAgTgeA9C3T\nSmkC3JuEdJmBjuJQ4dV2ktBqmqPRVFMYKB/wbEaeOFX4xt1VsJGCr5mkRmUPv6ia\noSe+xHqwnlNptrabqoT46XLBY0xUa2LHvswQVPqDQQKBgQDnf4zqTSCEfdyNSwo5\n9TgQOjlKA6yalltWDJYfEOiGM7wtrcYvMSLkPUIwrLhCXsb0qIX2nCY7/9PR3G6P\nGQ6qUBp8I7UQphz7sdihMUSNkxuyjYql7T8jzloPoOSTk35wUUIkum5vnSdIWVYx\n0V3U8p/u64e2HQb9p0epqpokQQKBgQC2Oyw5UgaJnSnCTjUa1G7pyp2RnVKWNBCh\nhM70FAk3e/P9Ft3voq0AcJd00L4QQ+vQV1c2p42Eq2QqX/Ff+L+3nYpRchGPfeml\nexEoq13IxO3GPaWmSJ5yjxn7a29QDUci/JDWytSGOXIU7VlVf0UWd7XIEJLw6+/E\nWMsqukJGhQKBgQCli88nlnQUizT3TZxIihXHdPuW9D2wZql2RZXtLVg68DA3sjcx\ndD/xW+VDjaBOxhwcxY7XJh8pdO7y+mGNr2uPW6007QwEleXQEARMcUEGxRZff1yQ\n/7HRVzWMS5BqAGXAyDs2rKNg6c83q7s58PDa4Y6BeqkYEHX5WnCi4j9MgQKBgGwD\nuvzm79UWATCZJsUWcf/GB4vOUquRhOIYVIs8bRIkOMUljruCE0WVd1DYgjAl8lr1\nyk4tFqcy6BZt9CbMzObLTLdmA56oJZvezJbsrJRalg3RcKSVmsWQqPfsAHjUxfuo\n9Tk71KkS19orra4N2CevIWLK4C5Jyz742sQizzH5AoGAAfGv4Ah5XjD4r38Ox38J\nQr3IXmK48mGJ0+gvFAWO2SI9sMyJMqc/afz2R+2OJGcY2S7eWOxowPXkNKrah/dN\ndwbjZxoXcyuEiEMSGx3dIiIU+VkltbWI6g5lqdpNnJWM7g2WIPtc9A4jM6rBpjVI\nSAlIzXv+yyGrmV/vrYymlPE=\n-----END PRIVATE KEY-----";
  const server=createTlsServer({key,cert},socket=>socket.end());
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const port=server.address().port;
    await assert.rejects(new Promise((resolve,reject)=>{
      const socket=tlsConnect({host:'127.0.0.1',port,servername:'trusted.example',ca:cert,rejectUnauthorized:true});
      socket.once('secureConnect',()=>{socket.end();resolve();});
      socket.once('error',reject);
    }),/hostname|altname|certificate/i);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});


test('connection-test and indexer share destination rejection and TLS failure policy', async () => {
  const { readFile } = await import('node:fs/promises');
  const { resolve } = await import('node:path');
  const root = process.cwd();
  const connectionTest = await readFile(resolve(root, 'src/app/api/settings/source/test/route.ts'), 'utf8');
  const indexer = await readFile(resolve(root, 'src/sourceIndexer.ts'), 'utf8');
  for (const source of [connectionTest, indexer]) {
    assert.match(source, /import \{ resolveSourceDestination \} from/);
    assert.match(source, /import \{ sourceTlsOptions \} from/);
    assert.match(source, /await resolveSourceDestination\(config\.source_db_host\)/);
    assert.match(source, /sourceTlsOptions\(destination, config\.source_db_ssl\)/);
  }
  const failingResolver = async () => { throw new Error('Private source destination is not allowlisted'); };
  await assert.rejects(resolveSourceDestination('blocked.example', failingResolver), /not allowlisted/);
  await assert.rejects(resolveSourceDestination('blocked.example', failingResolver), /not allowlisted/);
  assert.deepEqual(sourceTlsOptions({ address: '8.8.8.8', family: 4, servername: 'db.example' }, true), {
    rejectUnauthorized: true, servername: 'db.example',
  });
});
