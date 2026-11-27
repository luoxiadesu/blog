import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

if (existsSync('.env')) loadEnvFile('.env');
const value = process.env.SITE_URL?.trim();
let site;
try {
  site = new URL(value || '');
} catch {
  console.error(
    '请先将 SITE_URL 设置为正式网址，例如 https://blog.luoxiadesu.com（本地可参考 .env.example 配置 .env）。',
  );
  process.exit(1);
}
if (
  site.protocol !== 'https:' ||
  [
    'example.com',
    'example.org',
    'example.net',
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
    '[::1]',
  ].includes(site.hostname) ||
  site.hostname.endsWith('.localhost') ||
  site.pathname !== '/' ||
  site.search ||
  site.hash ||
  site.username ||
  site.password
) {
  console.error(
    'SITE_URL 必须是正式 HTTPS 站点根地址（例如 https://blog.luoxiadesu.com），不能使用示例域名、本地地址或带子路径的地址。',
  );
  process.exit(1);
}
console.log(`部署网址检查通过：${site.origin}`);
