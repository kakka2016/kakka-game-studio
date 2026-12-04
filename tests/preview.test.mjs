import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localNetwork,acceptsClient} from '../scripts/preview.mjs';
test('preview uses Wi-Fi private IPv4 and restricts clients to its subnet',()=>{
  const network={address:'192.168.1.99',netmask:'255.255.255.0',family:'IPv4',internal:false};
  assert.equal(localNetwork({en0:[network]}),network);
  assert.equal(acceptsClient('192.168.1.50',network),true);
  assert.equal(acceptsClient('192.168.2.50',network),false);
  assert.equal(acceptsClient('203.0.113.1',network),false);
  assert.equal(acceptsClient('::1',network),false);
  assert.equal(acceptsClient('192.168.1.999',network),false);
  assert.throws(()=>localNetwork({en0:[{...network,address:'203.0.113.2'}]}));
  assert.throws(()=>localNetwork({}));
});
