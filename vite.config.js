import { defineConfig } from 'vite';
import { roomModels } from './tools/room-models.mjs';

// 部署平台会注入 PORT 环境变量，服务必须监听该端口并绑定 0.0.0.0；
// 同时必须允许反向代理域名访问，否则请求会被 Vite 拦截
// （Blocked request. This host is not allowed.）
const PORT = Number(process.env.PORT) || 5173;

export default defineConfig({
  base: './',
  plugins: [roomModels()],
  server: {
    host: '0.0.0.0',
    port: PORT,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: PORT,
    strictPort: true,
    allowedHosts: true,
  },
});
