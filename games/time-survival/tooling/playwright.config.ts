import { defineConfig } from '@playwright/test';

/**
 * 手机竖屏触控 E2E 配置（docs/22 §8）。
 * 默认只运行 360x740 / 390x844 / 430x932 三个手机竖屏项目；
 * 不声明 Desktop 视口、鼠标输入或 web-desktop 服务通道。
 */
const LOCAL_PORT = 4173;
const localBaseURL = `http://127.0.0.1:${LOCAL_PORT}/`;
const externalBaseURL = process.env.PW_BASE_URL?.trim() || '';
const baseURL = externalBaseURL || localBaseURL;

const mobileProjects = [
  { name: 'mobile-360x740-dpr2', use: { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 } },
  { name: 'mobile-390x844-dpr3', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 } },
  { name: 'mobile-430x932-dpr3', use: { viewport: { width: 430, height: 932 }, deviceScaleFactor: 3 } },
];

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: '../tooling/test-results',
  // 默认必须由本次 E2E 自己启动只读移动产物的静态服务；
  // reuseExistingServer=false 可避免静默复用 4173 上遗留的旧 Desktop 预览。
  // 仅显式设置 PW_BASE_URL 时才跳过本地服务，并直接使用该地址（须为移动产物）。
  ...(externalBaseURL
    ? {}
    : {
        webServer: {
          command: `node tooling/scripts/serve-build.mjs ${LOCAL_PORT}`,
          url: localBaseURL,
          reuseExistingServer: false,
          timeout: 30000,
        },
      }),
  use: {
    browserName: 'chromium',
    channel: 'chrome',
    headless: true,
    baseURL,
    hasTouch: true,
    isMobile: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: mobileProjects,
});
