import { defineConfig } from '@playwright/test'
import dev from './playwright.config'

const url='http://127.0.0.1:4173/writer/'
export default defineConfig({
  ...dev,
  use:{...dev.use,baseURL:url},
  webServer:{
    command:'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort --base /writer/',
    url,reuseExistingServer:false,timeout:45_000,
  },
})
