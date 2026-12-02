import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';

// Configure CommonJS variables
const __filename = fileURLToPath(import.meta.url);
const __dirname = join(dirname(__filename), '..'); // goto parent directory since this is in utils/

async function getExportsFromModule(path: string) {
  // import() needs a file:// URL; a raw Windows path like C:\... is misread as a "c:" protocol.
  return await import(pathToFileURL(path).href);
}

export { __dirname, getExportsFromModule };
