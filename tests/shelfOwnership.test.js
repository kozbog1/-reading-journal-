import test from 'node:test';
import assert from 'node:assert/strict';
import { isOwnedShelfBook, shelfRowStatus } from '../src/shelfOwnership.js';
test('a meglévő éves tervbe tett könyv a polcon marad',()=>{
 const owned={status:'eves_terv',fromTbr:false};
 assert.equal(isOwnedShelfBook(owned),true);
 assert.equal(shelfRowStatus(owned),'eves_terv');
 const wish={status:'eves_terv',fromTbr:true};
 assert.equal(isOwnedShelfBook(wish),false);
 assert.equal(shelfRowStatus(wish),'kivansaglista');
});
