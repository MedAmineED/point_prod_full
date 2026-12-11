import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePassword, hashPassword, normalizeMatricule, verifyPassword } from './password';

test('a hashed password verifies, a wrong one does not, and hashes are salted', async () => {
  const hash = await hashPassword('Correct-horse-9');
  assert.match(hash, /^scrypt\$/);
  assert.equal(await verifyPassword('Correct-horse-9', hash), true);
  assert.equal(await verifyPassword('correct-horse-9', hash), false);
  assert.notEqual(await hashPassword('Correct-horse-9'), hash);
  assert.equal(await verifyPassword('x', 'not-a-hash'), false);
});

test('temporary passwords avoid ambiguous characters; matricules are normalized', () => {
  const password = generatePassword();
  assert.equal(password.length, 12);
  assert.doesNotMatch(password, /[0O1lI]/);
  assert.equal(normalizeMatricule(' emp-10016 '), 'EMP-10016');
});
