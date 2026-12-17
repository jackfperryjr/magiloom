// Renders the README screenshot from the REAL app (scripts/screenshots/) with
// headless Chrome/Edge. Run: npm run screenshots
//
// The harness mounts Lantern's App with a mocked web bridge and feeds it an
// invented game session, so the picture is the live UI, not a mockup. If Chrome
// isn't found automatically, set the CHROME env var to your browser path.
const { execFileSync } = require('child_process')
const path = require('path')
const fs   = require('fs')
const os   = require('os')

const ROOT = path.resolve(__dirname, '..')
const CHROME_PATHS = [
  process.env.CHROME,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].filter(Boolean)

const browser = CHROME_PATHS.find(p => fs.existsSync(p))
if (!browser) {
  console.error('Chrome or Edge not found. Set CHROME env var to your browser path.')
  process.exit(1)
}

// Vite through its Node API (node refuses to spawn .cmd shims without a shell).
async function main() {
  const { build } = await import('vite')
  await build({ configFile: path.join(__dirname, 'screenshots', 'vite.config.mjs') })
  const page = path.join(ROOT, 'node_modules', '.cache', 'screenshots', 'index.html')

  const SHOTS = [
    { out: 'resources/screenshot-game.png', theme: 'magiloom', w: 1440, h: 900 },
  ]
  for (const shot of SHOTS) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-shot-'))
    console.log(`Capturing ${shot.out} (${shot.w}×${shot.h}, ${shot.theme})`)
    execFileSync(browser, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
      '--allow-file-access-from-files',   // the module script is a file:// load
      '--force-device-scale-factor=1',
      '--virtual-time-budget=10000',      // App's resume + the 30 ms-per-line feed
      `--window-size=${shot.w},${shot.h}`,
      `--screenshot=${path.join(ROOT, shot.out)}`,
      `--user-data-dir=${tmpDir}`,
      `file:///${page.replace(/\\/g, '/')}#theme=${shot.theme}`,
    ], { stdio: 'inherit' })
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
  console.log('Done.')
}
main().catch(e => { console.error(e); process.exit(1) })
