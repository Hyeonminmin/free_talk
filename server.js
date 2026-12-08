// Local preview only: serves public/ at http://localhost:3000.
// The app itself calls Claude from the browser, so no API key is needed here.
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.static(path.join(here, "public")));

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Free Talk running at http://localhost:${port}`));
