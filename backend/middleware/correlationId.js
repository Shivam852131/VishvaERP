const { v4: uuidv4 } = require('uuid');

const correlationId = (req, res, next) => {
  const id = req.headers['x-request-id'] || req.headers['x-correlation-id'] || uuidv4();
  req.correlationId = id;
  req.requestId = id;
  res.setHeader('X-Correlation-Id', id);
  res.setHeader('X-Request-Id', id);
  next();
};

module.exports = correlationId;
