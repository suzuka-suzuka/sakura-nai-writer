import { defineConfig } from '@playwright/test'

const url=process.env.WRITER_BASE_URL||'http://127.0.0.1:5173'
export default defineConfig({
  testDir:'tests/ui',
  timeout:40_000,expect:{timeout:7000},workers:2,
  reporter:'list',
  use:{baseURL:url,locale:'zh-CN',viewport:{width:1440,height:900},channel:process.env.WRITER_BROWSER||'chrome',screenshot:'only-on-failure'},
  webServer:process.env.WRITER_BASE_URL?undefined:{
    command:'npm run dev -- --host 127.0.0.1 --port 5173 --strictPort',
    url,reuseExistingServer:true,timeout:45_000,
  },
})
