import express from 'express';
import { fileURLToPath } from 'node:url';
import { deterioration } from './deterioration.js';
import { cleanUsage, services } from './cleanUsage.js';

export function createApp(input: readonly unknown[]) {
  const result = cleanUsage(input);
  const app = express();
  app.get('/api/services', (_req, res) => res.json([...services]));
  app.get('/api/usage', (req, res) => {
    const service = req.query.service;
    if (service !== undefined && (typeof service !== 'string' || !services.has(service))) {
      res.status(400).json({ error: 'Choose a known service from /api/services.' });
      return;
    }
    const records = result.records.filter(record => service === undefined || record.service === service);
    res.json({
      meta: {
        count: records.length,
        from: records[0]?.date ?? null,
        to: records.at(-1)?.date ?? null,
      },
      records,
    });
  });
  app.get('/api/summary', (req, res) => {
    const service = req.query.service;
    if (service !== undefined && (typeof service !== 'string' || !services.has(service))) {
      res.status(400).json({ error: 'Choose a known service from /api/services.' });
      return;
    }
    const records = result.records.filter(r => service === undefined || r.service === service);
    res.json(deterioration(records, result.records.at(-1)?.date));
  });
  // Issues remain global so filtering cannot hide unresolved identities.
  app.get('/api/issues', (_req, res) => res.json({
    issues: result.issues,
    unresolvedRecords: result.unresolvedRecords,
  }));
  app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));
  return app;
}
