import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  // Worker-only dependencies are otherwise discovered on the first use of
  // the script editor, which can refresh a page with an unsaved draft.
  optimizeDeps:{include:['sucrase','quickjs-emscripten-core','@jitl/quickjs-wasmfile-release-sync','re2js','msgpackr','fflate']},
  build: {
    license:{fileName:'THIRD-PARTY-LICENSES.md'},
    target:'es2022',
    rolldownOptions:{output:{codeSplitting:{groups:[
      {name:'editor',test:/node_modules[\\/](?:@codemirror|@lezer|style-mod|w3c-keyname|crelt)[\\/]/},
      {name:'react',test:/node_modules[\\/](?:react|react-dom|scheduler)[\\/]/},
    ]}}},
  },
  worker: { format: 'es' },
})
