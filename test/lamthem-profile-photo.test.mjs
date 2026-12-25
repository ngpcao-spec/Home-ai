import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { renderAccountProfile } from '../lamthem/src/screens/account.js';
import { createAccountPhoto } from '../lamthem/src/screens/account-photo.js';
import { createProfilePhotoRepository } from '../lamthem/src/services/profile-repository.js';

const owner = '00000000-0000-4000-8000-000000000101';
const profile = { user_id: owner, display_name: 'An Nguyễn', avatar_url: 'https://lh3.googleusercontent.com/photo', radius_m: 5000 };

test('The profile photo uses the private account path and bypasses the download cache', async () => {
  const path = owner + '/photo.jpg';
  const photo = new Blob(['fixture'], { type: 'image/jpeg' });
  let download = { data: photo, error: null };
  const repository = createProfilePhotoRepository({ storage: { from(bucket) {
    assert.equal(bucket, 'lamthem-profile-photos');
    return {
      download(name, transforms, fetchOptions) {
        assert.equal(name, path);
        assert.deepEqual(transforms, {});
        assert.deepEqual(fetchOptions, { cache: 'no-store' });
        return download;
      },
      upload(name, file, options) {
        assert.equal(name, path);
        assert.equal(file, photo);
        assert.deepEqual(options, { upsert: true, contentType: 'image/jpeg', cacheControl: '0' });
        return { error: null };
      },
      remove(names) {
        assert.deepEqual(names, [path]);
        return { error: null };
      },
    };
  } } });
  assert.equal(await repository.load(owner), photo);
  await repository.save(owner, photo);
  await repository.remove(owner);

  download = { data: null, error: { status: 400, statusCode: '404' } };
  assert.equal(await repository.load(owner), null);
  download = { data: null, error: { status: 400, message: 'Object not found' } };
  assert.equal(await repository.load(owner), null);
  download = { data: null, error: { status: 403, message: 'Forbidden' } };
  await assert.rejects(repository.load(owner), { message: 'Forbidden' });
  await assert.rejects(repository.load('../another'), /Unexpected Làm Thêm photo owner/);
});

test('The profile offers a photo picker and keeps the availability calendar', () => {
  const empty = new JSDOM(renderAccountProfile(profile, {})).window.document;
  assert.equal(empty.querySelector('[data-action=profile-photo-pick]').getAttribute('aria-label'), 'Đổi ảnh đại diện');
  assert.equal(empty.querySelector('img.account-avatar').src, profile.avatar_url);
  assert.equal(empty.querySelector('[data-action=profile-photo-remove]'), null);
  assert.match(empty.querySelector('a[href="#/calendar"]').textContent, /Lịch rảnh của bạn/);
  const document = new JSDOM(renderAccountProfile(profile, { photo: { url: 'blob:https://example.test/profile' } })).window.document;
  assert.equal(document.querySelector('img.account-avatar').src, 'blob:https://example.test/profile');
  assert.ok(document.querySelector('[data-action=profile-photo-remove]'));
});

test('A profile download in flight cannot display a previous account photo', async () => {
  let finish;
  let current = owner;
  const loading = new Promise(resolve => { finish = resolve; });
  const avatar = createAccountPhoto({
    getOwner: () => current,
    getRepository: () => ({ load: () => loading }),
    changed: () => {},
  });
  const first = avatar.load();
  assert.equal(avatar.state().busy, true);
  avatar.reset();
  current = '00000000-0000-4000-8000-000000000102';
  finish(new Blob(['fixture'], { type: 'image/jpeg' }));
  await first;
  assert.equal(avatar.state().url, '');
  assert.equal(avatar.state().busy, false);
  assert.equal(avatar.state().ready, false);
});