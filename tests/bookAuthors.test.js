import test from 'node:test';
import assert from 'node:assert/strict';
import { splitBookAuthors, authorIdentity } from '../src/bookAuthors.js';

test('régi és több szerzős könyvek kezelése', () => {
  assert.deepEqual(splitBookAuthors('Holly Black'), ['Holly Black']);
  assert.deepEqual(splitBookAuthors(' A ; B '), ['A', 'B']);
  assert.equal(authorIdentity('A; B'), authorIdentity('b; a'));
  assert.notEqual(authorIdentity('A'), authorIdentity('A; B'));
});
