import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import aiGatewayHandler from './api/ai-gateway.js';

function localAiGatewayPlugin(env) {
  return {
    name: 'local-ai-gateway',
    configureServer(server) {
      server.middlewares.use('/api/ai-gateway', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        let bodyStr = '';
        req.on('data', (chunk) => {
          bodyStr += chunk;
        });
        req.on('end', async () => {
          try {
            if (env.GROQ_API_KEY && !process.env.GROQ_API_KEY) {
              process.env.GROQ_API_KEY = env.GROQ_API_KEY;
            }
            if (env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY) {
              process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
            }
            req.body = JSON.parse(bodyStr || '{}');
            const customRes = {
              status(code) {
                res.statusCode = code;
                return this;
              },
              json(payload) {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(payload));
              }
            };
            await aiGatewayHandler(req, customRes);
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message, fallback: true }));
          }
        });
      });
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), localAiGatewayPlugin(env)],
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    server: {
      port: 3000,
      open: true
    },
    build: {
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('@supabase')) return 'vendor-supabase';
              if (id.includes('lucide-react')) return 'vendor-icons';
              return 'vendor-core';
            }
            if (id.includes('src/components/Modals/')) {
              return 'feature-modals';
            }
            if (id.includes('src/services/') || id.includes('src/i18n/')) {
              return 'feature-services';
            }
          }
        }
      }
    }
  };
});
