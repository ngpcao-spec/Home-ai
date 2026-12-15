import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatHourlyMinimum, parseHourlyMinimum, searchActivityCatalogue } from '../lamthem/src/domain/worker-activities.js';
import { createWorkerActivitiesRepository } from '../lamthem/src/services/worker-activities-repository.js';

test('Làm Thêm preserves null, zero and exact integer VND amounts', () => {
  assert.deepEqual(parseHourlyMinimum('  '), { value: null });
  assert.deepEqual(parseHourlyMinimum('0'), { value: '0' });
  assert.deepEqual(parseHourlyMinimum(' 30.000 '), { value: '30000' });
  assert.deepEqual(parseHourlyMinimum('9223372036854775807'), { value: '9223372036854775807' });
  for (const invalid of ['-30000', '−30000', '0.1', '30,000', '1e3', '9223372036854775808']) {
    assert.ok(parseHourlyMinimum(invalid).error, invalid);
  }
  assert.equal(formatHourlyMinimum('30000') + ' ₫/giờ', '30.000 ₫/giờ');
  assert.equal(formatHourlyMinimum('9223372036854775807'), '9.223.372.036.854.775.807');
  assert.equal(formatHourlyMinimum(null), '');
});

test('Làm Thêm searches Vietnamese activity and category labels with or without accents', () => {
  const cleaning = { name_vi: 'Dọn dẹp nhà cửa', category_name_vi: 'Dịch vụ tại nhà' };
  const dogWalking = { name_vi: 'Dắt chó đi dạo', category_name_vi: 'Chăm sóc thú cưng' };
  const catalogue = [cleaning, dogWalking];
  assert.deepEqual(searchActivityCatalogue(catalogue, ' DON DEP '), [cleaning]);
  assert.deepEqual(searchActivityCatalogue(catalogue, 'dat cho thu cung'), [dogWalking]);
  assert.deepEqual(searchActivityCatalogue(catalogue, 'chăm sóc'), [dogWalking]);
  assert.deepEqual(searchActivityCatalogue(catalogue, 'dọn khách'), []);
});

test('Làm Thêm sends owner, revision and nullable amounts through its own RPCs', async () => {
  const calls = [];
  const revision = 'a'.repeat(64);
  const snapshot = { user_id: 'worker', catalogue: [], activities: [], revision };
  const repo = createWorkerActivitiesRepository({
    rpc(name, params) {
      calls.push([name, params]);
      return Promise.resolve({ data: snapshot });
    },
  });

  await repo.load('worker');
  const activities = [{ activity_id: 'activity', min_hourly_vnd: null, active: true }];
  await repo.save('worker', revision, activities);
  assert.deepEqual(calls, [
    ['lamthem_get_worker_activities', { p_expected_user_id: 'worker' }],
    ['lamthem_save_worker_activities', { p_expected_user_id: 'worker', p_revision: revision, p_activities: activities }],
  ]);
  await assert.rejects(repo.load('other-worker'), /Invalid Làm Thêm activity selection/);
});
