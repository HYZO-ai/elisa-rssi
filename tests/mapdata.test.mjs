import test from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../web/js/store.js';

const ips = (t) => store.findIPs(t).map(([a, b]) => t.slice(a, b));

test('détection IPv4 (adresse, réseau CIDR, port, joker)', () => {
  assert.deepEqual(ips('Serveur 192.168.1.10'), ['192.168.1.10']);
  assert.deepEqual(ips('VLAN 10.0.0.0/24'), ['10.0.0.0/24']);
  assert.deepEqual(ips('web 172.16.5.1:8443'), ['172.16.5.1:8443']);
  assert.deepEqual(ips('plage 10.0.0.x et 192.168.1.*'), ['10.0.0.x', '192.168.1.*']);
  assert.deepEqual(ips('vlan10.0.0.1'), ['10.0.0.1']);
  assert.deepEqual(ips('IP 10.1.1.1-10.1.1.50'), ['10.1.1.1', '10.1.1.50']);
});

test('détection IPv6 (compressée, zone, préfixe, IPv4 intégrée)', () => {
  assert.deepEqual(ips('fe80::1%eth0'), ['fe80::1%eth0']);
  assert.deepEqual(ips('2001:db8::/32'), ['2001:db8::/32']);
  assert.deepEqual(ips('[2001:db8:85a3::8a2e:370:7334]:443'), ['2001:db8:85a3::8a2e:370:7334']);
  assert.deepEqual(ips('::ffff:192.0.2.1'), ['::ffff:192.0.2.1']);
  assert.deepEqual(ips('2001:0db8:0000:0000:0000:ff00:0042:8329'), ['2001:0db8:0000:0000:0000:ff00:0042:8329']);
  assert.deepEqual(ips('::1'), ['::1']);
});

test('pas de faux positifs (versions, heures, MAC, octets invalides)', () => {
  for (const t of ['ELISA 5.13.1', 'Windows 10.0.19041.1', '256.1.1.1', 'a 1.2.3.4.5', 'heure 12:30:45', 'MAC aa:bb:cc:dd:ee:ff', 'Type :: x', 'VLAN 20']) assert.deepEqual(ips(t), [], t);
});

test('OS obsolètes et cartographies multiples', () => {
  store.S.db = store.emptyDB(); store.S.db.ui = {};
  assert.equal(store.osIsEOL('Windows Server 2008 R2'), true);
  assert.equal(store.osIsEOL('windows server 2012'), true);
  assert.equal(store.osIsEOL('Windows Server 2022'), false);
  assert.equal(store.osIsEOL('Debian 12'), false);
  assert.equal(store.nodeOutdated({ osVersion: 'CentOS 7' }), true);
  assert.equal(store.nodeOutdated({ outdated: true }), true);
  assert.equal(store.vmOutdated({ os: 'Ubuntu 24.04 LTS' }), false);
  store.S.db.nodes.push({ id: 1, clientId: 7, kind: 'Serveur', label: 'A' });
  const { list } = store.ensureMaps(7);
  assert.equal(list.length, 1);
  assert.equal(store.S.db.nodes[0].mapId, list[0].id);
  assert.equal(store.currentMapId(7), list[0].id);
});

test('taille personnalisée et hyperviseur', () => {
  store.S.db = store.emptyDB(); store.S.db.ui = {};
  const n = { kind: 'Hyperviseur', label: 'ESX', vms: [{ nom: 'VM1', ip: '10.0.0.5', os: 'Debian 12' }] };
  const [w, h] = store.nodeDims(n);
  assert.ok(w >= 220 && h > 100);
  assert.deepEqual(store.nodeDims({ ...n, w: 500, h: 400 }), [500, 400]);
  assert.equal(store.vmRow(n, n.vms[0]), 'VM1  ·  10.0.0.5  ·  Debian 12');
});
