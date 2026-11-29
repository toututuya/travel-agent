import express from 'express';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runTurn } from './docs/lib/agent.js';
import { MAX_MESSAGE } from './docs/lib/constraints.js';
import { createInterpreter } from './model.js';

export function createApp({ interpret = null } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/runtime.js', (_req, res) => {
    res.set('Cache-Control', 'no-store').type('application/javascript')
      .send('export const runtime = { server: true, model: ' + Boolean(interpret) + ' };\n');
  });

  app.post('/api/turn', express.json({ limit: '12kb' }), async (req, res) => {
    const { message, state } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim() || message.trim().length > MAX_MESSAGE) {
      return res.status(400).json({ error: '请发来 1 到 ' + MAX_MESSAGE + ' 个字的旅行需求。' });
    }
    res.set('Cache-Control', 'no-store');
    let interpretation = null;
    if (interpret) {
      try {
        interpretation = await interpret(message.trim());
      } catch {
        // A provider failure must not discard the current state or stop the rule planner.
      }
    }
    const mode = interpretation ? 'model' : interpret ? 'fallback' : 'rules';
    return res.json(runTurn(message, state, interpretation, mode));
  });

  app.use(express.static(fileURLToPath(new URL('./docs', import.meta.url))));
  app.use((error, _req, res, _next) => {
    const status = error.status === 413 ? 413 : error.status === 400 ? 400 : 500;
    const message = status === 413 ? '请求内容过长。' : status === 400 ? '请求格式有误。' : '规划服务暂不可用。';
    res.status(status).json({ error: message });
  });
  return app;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const app = createApp({ interpret: createInterpreter(process.env) });
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  app.listen(port, host, () => console.log('晴途行程  http://' + host + ':' + port));
}
