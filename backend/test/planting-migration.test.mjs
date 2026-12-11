import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

test('legacy future selections migrate into plans and restore the recorded prior crop', async () => {
  process.env.AQUAQUOTA_DB_PATH = ':memory:';
  process.env.AQUAQUOTA_SEED_DEMO = 'true';
  process.env.MANAGER_API_TOKEN = randomBytes(32).toString('hex');
  const { db } = await import('../dist/services/aquaDatabase.js');
  await import('../dist/services/cropService.js');
  const future = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const plot = db.prepare("SELECT * FROM plots WHERE id='P01'").get();
  db.prepare("UPDATE plots SET crop='wheat' WHERE id='P01'").run();
  const receipt = { assessmentId: 'old-selection', plotId: 'P01', cropId: 'wheat', plantingDate: future };
  db.prepare('INSERT INTO crop_assessments VALUES (?,?,?,?,?,?,?)').run('old-selection', 'P01', 'F01', new Date().toISOString(), JSON.stringify({ plot, conditions: null }), '{}', JSON.stringify(receipt));
  db.prepare('INSERT INTO crop_plantings VALUES (?,?,?,?)').run('P01', 'wheat', future, 'old-selection');
  await import('../dist/services/plantingService.js');
  try {
    assert.equal(db.prepare("SELECT crop FROM plots WHERE id='P01'").get().crop, 'tomato');
    assert.equal(db.prepare("SELECT * FROM crop_plantings WHERE plot_id='P01'").get(), undefined);
    const migrated = db.prepare("SELECT * FROM planting_history WHERE plot_id='P01'").get();
    assert.equal(migrated.status, 'planned');
    assert.equal(migrated.assessment_id, 'old-selection');
    const saved = JSON.parse(db.prepare("SELECT selection FROM crop_assessments WHERE id='old-selection'").get().selection);
    assert.equal(saved.plantingId, migrated.id);
    assert.equal(saved.status, 'planned');
    assert.equal(db.prepare("SELECT count(*) AS n FROM daily_inputs WHERE plot_id='P01'").get().n, 1);
  } finally { db.close(); }
});
