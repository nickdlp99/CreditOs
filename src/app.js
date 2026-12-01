const path = require('path');
const express = require('express');
const { createService } = require('./service');
const { validateLoan, validateReview, validateExceptionUpdate, parseId } = require('./validation');

function createApp(db) {
  const svc = createService(db);
  const app = express();
  app.use(express.json({ limit: '50kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const api = express.Router();

  const idParam = (name) => (req, res, next) => {
    const id = parseId(req.params[name]);
    if (!id) return res.status(400).json({ error: `Invalid ${name === 'id' ? 'id' : name}: "${req.params[name]}" must be a positive whole number.` });
    req.idValue = id;
    next();
  };

  api.get('/health', (req, res) => res.json({ status: 'ok' }));

  api.get('/loans', (req, res) => res.json(svc.listLoans()));

  api.post('/loans', (req, res) => {
    const v = validateLoan(req.body);
    if (!v.ok) return res.status(400).json({ error: 'Validation failed. No loan was saved.', fields: v.errors });
    res.status(201).json(svc.createLoan(v.value));
  });

  api.get('/loans/:id', idParam('id'), (req, res) => res.json(svc.getLoan(req.idValue)));

  api.get('/loans/:id/reviews', idParam('id'), (req, res) => res.json(svc.listReviews(req.idValue)));

  api.post('/loans/:id/reviews', idParam('id'), (req, res) => {
    svc.getLoan(req.idValue); // 404 before validation if the loan does not exist
    const v = validateReview(req.body);
    if (!v.ok) return res.status(400).json({ error: 'Validation failed. No review was saved.', fields: v.errors });
    res.status(201).json(svc.createReview(req.idValue, v.value));
  });

  api.get('/reviews/:id', idParam('id'), (req, res) => res.json(svc.getReview(req.idValue)));

  api.patch('/exceptions/:id', idParam('id'), (req, res) => {
    const current = svc.getException(req.idValue); // 404 if missing
    const v = validateExceptionUpdate(req.body, current);
    if (!v.ok) return res.status(400).json({ error: 'Validation failed. Exception not updated.', fields: v.errors });
    res.json(svc.updateException(req.idValue, v.value));
  });

  api.use((req, res) => res.status(404).json({ error: `No API route for ${req.method} ${req.originalUrl}.` }));

  app.use('/api', api);

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    if (err.code && String(err.code).startsWith('SQLITE_CONSTRAINT')) return res.status(400).json({ error: 'Database constraint rejected the record.', detail: err.message });
    console.error(err);
    res.status(500).json({ error: 'Unexpected server error.' });
  });

  return app;
}

module.exports = { createApp };
