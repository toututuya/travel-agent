import express from 'express';
import { fileURLToPath } from 'node:url';

const app = express();
app.disable('x-powered-by');
app.use(express.static(fileURLToPath(new URL('./docs', import.meta.url))));

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
app.listen(port, host, () => console.log('晴途行程  http://' + host + ':' + port));
