import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { createSandboxRouter, VALID_SANDBOX_NONCE } from './src/server/sandboxStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PLUGIN_ROOT = path.resolve(__dirname, 'aka-woopanel');

interface PluginFileRecord {
  path: string;
  name: string;
  dir: string;
  ext: string;
  lines: number;
  bytes: number;
  content: string;
}

function collectPluginFiles(dirPath: string, relativeBase = ''): PluginFileRecord[] {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const results: PluginFileRecord[] = [];

  for (const entry of entries) {
    const abs = path.join(dirPath, entry.name);
    const rel = relativeBase ? `${relativeBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...collectPluginFiles(abs, rel));
    } else if (entry.isFile()) {
      const content = fs.readFileSync(abs, 'utf8');
      const lines = content.split('\n').length;
      const bytes = Buffer.byteLength(content, 'utf8');
      results.push({
        path: rel,
        name: entry.name,
        dir: relativeBase || '.',
        ext: path.extname(entry.name).replace('.', '') || 'txt',
        lines,
        bytes,
        content,
      });
    }
  }

  return results.sort((a, b) => {
    // Keep root entry files first, then folders alphabetically
    const depthA = a.path.split('/').length;
    const depthB = b.path.split('/').length;
    if (depthA !== depthB && (depthA === 1 || depthB === 1)) {
      return depthA - depthB;
    }
    return a.path.localeCompare(b.path);
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const { router: sandboxRouter, sandbox } = createSandboxRouter();

  // Serve real plugin files directly from `/aka-woopanel` on disk.
  app.get('/api/plugin/files', (_req, res) => {
    const files = collectPluginFiles(PLUGIN_ROOT);
    const totalLines = files.reduce((sum, f) => sum + f.lines, 0);
    const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
    res.json({
      plugin: {
        name: 'AKA Modern WooPanel',
        slug: 'aka-woopanel',
        version: '1.0.0',
        namespace: 'AKA\\WooPanel',
        restNamespace: 'aka-panel/v1',
        phpRequires: '8.1+',
        wpRequires: '6.5+',
        hposCompatible: true,
        sandboxNonce: VALID_SANDBOX_NONCE,
      },
      stats: {
        fileCount: files.length,
        totalLines,
        totalBytes,
      },
      files,
    });
  });

  // Dynamically generate an installable WordPress `.zip` archive from the real `/aka-woopanel` files.
  app.get('/api/plugin/download.zip', async (_req, res) => {
    try {
      const files = collectPluginFiles(PLUGIN_ROOT);
      const zip = new JSZip();
      const rootFolder = zip.folder('aka-woopanel');

      if (!rootFolder) {
        res.status(500).json({ error: 'Unable to initialize ZIP archive' });
        return;
      }

      for (const file of files) {
        rootFolder.file(file.path, file.content);
      }

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="aka-woopanel.zip"');
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (error) {
      console.error('ZIP export failed:', error);
      res.status(500).json({ error: 'Failed to generate aka-woopanel.zip' });
    }
  });

  // Reset stateful sandbox demo data
  app.post('/api/sandbox/reset', (_req, res) => {
    sandbox.reset();
    res.json({ success: true, message: 'داده‌های شبیه‌ساز فروشگاه با موفقیت بازنشانی شدند.' });
  });

  // Mount live stateful `aka-panel/v1` REST API sandbox
  app.use('/api/wp-json/aka-panel/v1', sandboxRouter);

  // Serve the exact zero-build WordPress plugin assets (`app.js`, `panel.css`, etc.) for live preview
  app.use('/wp-content/plugins/aka-woopanel/assets', express.static(path.join(PLUGIN_ROOT, 'assets')));

  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AKA Modern WooPanel Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
