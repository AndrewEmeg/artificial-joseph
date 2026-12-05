import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import Dream from '../models/Dream.js';
import { connectDatabase, closeDatabase } from '../config/database.js';

export function prepareRecords(rows) {
  if (!Array.isArray(rows)) throw new Error('Export must contain an array');
  const ids = new Set();
  return rows.map(row => {
    if (!Number.isSafeInteger(row.id) || row.id < 1 || ids.has(row.id)) {
      throw new Error('Export contains invalid or duplicate IDs');
    }
    ids.add(row.id);
    if (typeof row.dream_text !== 'string' || !row.dream_text.trim() || row.dream_text.length > 5000 ||
        (row.interpretation !== null && typeof row.interpretation !== 'string')) {
      throw new Error('Export contains invalid dream fields');
    }
    // SQLite CURRENT_TIMESTAMP values are UTC, even though they lack a Z suffix.
    if (typeof row.created_at !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row.created_at)) {
      throw new Error('Export contains an unsupported timestamp');
    }
    const created_at = new Date(row.created_at.replace(' ', 'T') + 'Z');
    if (!Number.isFinite(created_at.getTime()) || created_at.toISOString().slice(0, 19).replace('T', ' ') !== row.created_at) {
      throw new Error('Export contains an invalid timestamp');
    }
    return { legacy_id: row.id, dream_text: row.dream_text, interpretation: row.interpretation, created_at };
  });
}

export async function importRecords(records) {
  for (const record of records) {
    // Reruns insert only missing records. Existing content is never overwritten.
    await Dream.updateOne({ legacy_id: record.legacy_id }, { $setOnInsert: record }, {
      upsert: true, runValidators: true
    });
    const saved = await Dream.findOne({ legacy_id: record.legacy_id });
    if (!saved || saved.dream_text !== record.dream_text || saved.interpretation !== record.interpretation ||
        saved.created_at?.getTime() !== record.created_at.getTime()) {
      throw new Error('Import verification failed; existing data was not overwritten');
    }
  }
  return records.length;
}

async function main() {
  try {
    const file = process.argv[2];
    if (!file) throw new Error('Missing export file');
    const records = prepareRecords(JSON.parse(await readFile(file, 'utf8')));
    for (const record of records) await new Dream(record).validate();
    await connectDatabase();
    await Dream.init();
    const count = await importRecords(records);
    console.log(`Imported and verified ${count} dreams. Keep the original backup until you review the app.`);
  } catch {
    console.error('Import failed. Check the export, MONGODB_URI, database access, and legacy ID conflicts. Backups are unchanged; successful inserts can be safely retried.');
    process.exitCode = 1;
  } finally {
    await closeDatabase();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
