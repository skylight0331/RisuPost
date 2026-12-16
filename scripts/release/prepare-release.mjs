#!/usr/bin/env node
// Lays out one RisuPost release for GitHub, from files that are already built:
//   the Windows installer (tauri build, createUpdaterArtifacts) and its .sig,
//   the two Android APKs (android/scripts/stage.py + gradlew assembleRelease -Prisupost.signUpgrade=true).
// It uploads nothing. It writes <out>/ with:
//   RisuPost_<v>_windows_x64-setup.exe (+ .sig)
//   RisuPost_<v>_android_arm64.apk, RisuPost_<v>_android_x86_64-emulator.apk
//   the optional unsigned IPA and altstore-source.json (--ios <artifact directory>)
//   the optional universal DMG (--macos <artifact directory>)
//   latest.json    the Windows app's update manifest (tauri-plugin-updater format)
//   android.json   the Android app's update manifest (android AppUpdater.kt)
//   SHA256SUMS.txt, release-notes.md, publish-commands.txt (the gh command to run)
// The apps read both manifests from
//   https://github.com/<release-repo.txt>/releases/latest/download/<name>
// so the release must be the repository's latest (not a draft or pre-release).
//
// Checks before writing anything: the installer's minisign signature against
// the public key in src-tauri/tauri.conf.json, signed for exactly <version>;
// both APKs are dev.risupost.local at versionName <version> with one
// versionCode, the right ABI, and the same signing certificate.
//
// Usage:
//   node scripts/release/prepare-release.mjs --version 0.7.0 --notes notes.md
//     [--win <setup.exe>] [--sig <setup.exe.sig>] [--apk-arm64 <apk>] [--apk-x86_64 <apk>]
//     [--linux <artifact directory>] [--macos <artifact directory>] [--web-windows <zip>]
//     [--ios <artifact directory>] [--previous-apk <published ARM APK>]
//     [--out <dir>] [--repo owner/name] [--allow-version-mismatch]
//     [--desktop-zip src-tauri/bundle-root/app/dist.zip]
// Defaults: the build outputs (src-tauri/target/release/bundle/nsis/RisuPost_<v>_x64-setup.exe(.sig),
// android/app/build/outputs/apk/release/app-<abi>-release.apk) and release/<v>-publish/.

import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function fail(message) {
    console.error(`[prepare-release] ${message}`)
    process.exit(1)
}

function args(argv) {
    const out = {}
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]
        if (!a.startsWith('--')) fail(`unexpected argument ${a}`)
        const key = a.slice(2)
        if (key === 'allow-version-mismatch') { out[key] = true; continue }
        const value = argv[++i]
        if (value === undefined) fail(`--${key} needs a value`)
        out[key] = value
    }
    return out
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/

export function sha256File(file) {
    const hash = createHash('sha256')
    const fd = fs.openSync(file, 'r')
    try {
        const buffer = Buffer.alloc(1 << 20)
        let n
        while ((n = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, n))
    } finally {
        fs.closeSync(fd)
    }
    return hash.digest('hex')
}

/** Lines of a minisign text block (tauri stores keys and signatures base64-wrapped). */
function minisignLines(base64Text, what) {
    const text = Buffer.from(base64Text.trim(), 'base64').toString('utf8')
    const lines = text.split(/\r?\n/).filter((l) => l.length > 0)
    if (lines.length < 2 || !lines[0].startsWith('untrusted comment:')) fail(`${what} is not a minisign file`)
    return lines
}

/** Verifies a tauri .sig (minisign) over `file` with the tauri pubkey; returns the trusted comment. */
export function verifyMinisign(fileBytes, sigBase64, pubkeyBase64) {
    const keyLines = minisignLines(pubkeyBase64, 'the public key')
    const key = Buffer.from(keyLines[1], 'base64')
    if (key.length !== 42 || key.subarray(0, 2).toString() !== 'Ed') fail('unexpected public key format')
    const keyId = key.subarray(2, 10)
    const publicKey = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key.subarray(10)]), format: 'der', type: 'spki' })

    const sigLines = minisignLines(sigBase64, 'the signature')
    if (sigLines.length < 4 || !sigLines[2].startsWith('trusted comment: ')) fail('the signature has no trusted comment')
    const sig = Buffer.from(sigLines[1], 'base64')
    if (sig.length !== 74) fail('unexpected signature format')
    const alg = sig.subarray(0, 2).toString()
    if (!sig.subarray(2, 10).equals(keyId)) fail('the installer was signed with a different key than the one in tauri.conf.json')
    const message = alg === 'ED' ? createHash('blake2b512').update(fileBytes).digest() : alg === 'Ed' ? fileBytes : fail(`unknown signature algorithm ${alg}`)
    if (!verifySignature(null, message, publicKey, sig.subarray(10))) fail('the installer signature does not verify')
    const trusted = sigLines[2].slice('trusted comment: '.length)
    const global = Buffer.from(sigLines[3], 'base64')
    if (!verifySignature(null, Buffer.concat([sig.subarray(10), Buffer.from(trusted, 'utf8')]), publicKey, global)) {
        fail('the signature trusted comment does not verify')
    }
    return trusted
}

function findAapt2() {
    const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(process.env.LOCALAPPDATA || os.homedir(), 'Android', 'Sdk')
    const tools = path.join(sdk, 'build-tools')
    if (!fs.existsSync(tools)) fail(`Android build-tools not found under ${sdk}; set ANDROID_HOME`)
    const versions = fs.readdirSync(tools).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    for (const v of versions.reverse()) {
        const exe = path.join(tools, v, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2')
        if (fs.existsSync(exe)) return exe
    }
    fail('aapt2 not found in the Android build-tools')
}

function apkInfo(aapt2, apk) {
    const out = execFileSync(aapt2, ['dump', 'badging', apk], { encoding: 'utf8', maxBuffer: 16 << 20 })
    const pkg = /package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/.exec(out)
    const abis = /native-code: (.+)/.exec(out)
    if (!pkg) fail(`cannot read ${apk}`)
    return { name: pkg[1], versionCode: Number(pkg[2]), versionName: pkg[3],
        debuggable: /^application-debuggable\b/m.test(out), abis: abis ? [...abis[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [] }
}

function apkCertDigest(apk) {
    // The certificate the APK is signed with (apksigner, from the same build-tools).
    const aapt2 = findAapt2()
    const jar = path.join(path.dirname(aapt2), 'lib', 'apksigner.jar')
    if (process.platform === 'win32' && !fs.existsSync(jar)) {
        fail(`missing ${jar}. Reinstall the Android SDK build-tools to verify APK signatures.`)
    }
    const args = ['verify', '--print-certs', apk]
    const out = fs.existsSync(jar)
        ? execFileSync('java', ['-Xmx256m', '-jar', jar, ...args], { encoding: 'utf8' })
        : execFileSync(path.join(path.dirname(aapt2), 'apksigner'), args, { encoding: 'utf8' })
    return /certificate SHA-256 digest: ([0-9a-f]+)/i.exec(out)?.[1] ?? null
}

function main() {
    const a = args(process.argv.slice(2))
    const version = (a.version || '').replace(/^v/, '')
    if (!SEMVER.test(version)) fail('--version must be semver, e.g. 0.7.0')
    if (!a.notes || !fs.existsSync(a.notes)) fail('--notes <file> is required (the release notes the apps show)')
    const notes = fs.readFileSync(a.notes, 'utf8').replace(/\r\n/g, '\n').trim()
    if (notes.length > 20000) fail('release notes over 20000 characters (the apps cut them there)')

    const slug = (a.repo || fs.readFileSync(path.join(repoRoot, 'release-repo.txt'), 'utf8')).trim()
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug)) fail(`bad repository ${slug}`)
    // Existing clients require SemVer. Keep this hotfix's public tag and filenames separate.
    const publicVersion = version === '0.10.4-1' ? '0.10.3.1' : version
    const tag = 'v' + publicVersion
    const download = (name) => `https://github.com/${slug}/releases/download/${tag}/${name}`

    const tauriConf = JSON.parse(fs.readFileSync(path.join(repoRoot, 'src-tauri', 'tauri.conf.json'), 'utf8'))
    const pubkey = tauriConf.plugins?.updater?.pubkey
    if (!pubkey) fail('src-tauri/tauri.conf.json has no plugins.updater.pubkey')
    if (tauriConf.version !== version && !a['allow-version-mismatch']) fail(`tauri.conf.json is ${tauriConf.version}, not ${version}`)

    const win = a.win || path.join(repoRoot, 'src-tauri', 'target', 'release', 'bundle', 'nsis', `RisuPost_${version}_x64-setup.exe`)
    const sigFile = a.sig || `${win}.sig`
    const apkArm = a['apk-arm64'] || path.join(repoRoot, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-arm64-v8a-release.apk')
    const apkX86 = a['apk-x86_64'] || path.join(repoRoot, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-x86_64-release.apk')
    for (const f of [win, sigFile, apkArm, apkX86]) if (!fs.existsSync(f)) fail(`missing ${f}`)

    // Windows: the signature must verify and name this version.
    const sig = fs.readFileSync(sigFile, 'utf8').trim()
    const trusted = verifyMinisign(fs.readFileSync(win), sig, pubkey)
    const signedVersion = trusted.split('\t').find((f) => f.startsWith('version:'))?.slice('version:'.length)
    if (tauriConf.plugins.updater.requireSignedVersion && signedVersion?.replace(/^v/, '') !== version) {
        fail(`the installer is signed for version ${signedVersion ?? '(none)'}, not ${version}`)
    }

    // Android: same package, version and certificate in both.
    const aapt2 = findAapt2()
    const arm = apkInfo(aapt2, apkArm)
    const x86 = apkInfo(aapt2, apkX86)
    for (const [info, abi, file] of [[arm, 'arm64-v8a', apkArm], [x86, 'x86_64', apkX86]]) {
        if (info.debuggable) fail(`${file} has Android debugging enabled. Build assembleRelease for publication.`)
        if (info.name !== 'dev.risupost.local') fail(`${file} is ${info.name}`)
        if (info.versionName !== version) fail(`${file} is versionName ${info.versionName}, not ${version}`)
        if (info.abis.length !== 1 || info.abis[0] !== abi) fail(`${file} has native code ${info.abis.join(',')}, not ${abi}`)
    }
    if (arm.versionCode !== x86.versionCode) fail(`versionCode differs: ${arm.versionCode} / ${x86.versionCode}`)
    const certs = [apkCertDigest(apkArm), apkCertDigest(apkX86)]
    if (!certs.every(c => c?.length === 64) || certs[0] !== certs[1]) fail('expected two verified APKs with the same signing certificate')
    if (a['previous-apk']) {
        const previous = apkInfo(aapt2, a['previous-apk'])
        if (previous.name !== arm.name || previous.versionCode >= arm.versionCode) fail('Android package or versionCode cannot upgrade the previous app')
        if (apkCertDigest(a['previous-apk']) !== certs[0]) fail('Android certificate differs from previous release')
    }

    const python = process.platform === 'win32' ? 'python' : 'python3'
    execFileSync(python, ['-B', path.join(repoRoot, 'scripts/release/verify_web.py'),
        version, apkArm, apkX86, ...(a['desktop-zip'] ? ['--desktop-zip', a['desktop-zip']] : [])], { stdio: 'inherit' })

    const packages = new Map()
    if (a.linux || a.macos || a['web-windows']) {
        execFileSync(python, ['-B', path.join(repoRoot, 'scripts/release/verify_packages.py'), version,
            ...['linux', 'macos', 'web-windows', 'desktop-zip'].flatMap(k => a[k] ? ['--' + k, a[k]] : [])], { stdio: 'inherit' })
        if (a.macos) {
            const name = `RisuPost_${publicVersion}_macos_universal.dmg`
            packages.set(name, path.join(a.macos, name))
        }
        if (a.linux) {
            for (const suffix of ['linux_amd64.deb','linux_x86_64.AppImage','web_linux_x64.tar.gz']) {
                const name = 'RisuPost_' + publicVersion + '_' + suffix
                packages.set(name, path.join(a.linux, name))
            }
        }
        if (a['web-windows']) packages.set('RisuPost_' + publicVersion + '_web_windows_x64.zip', a['web-windows'])
    }

    const ios = []
    if (a.ios) {
        const ipa = `RisuPost-${publicVersion}-ios-unsigned-experimental.ipa`
        ios.push(ipa, 'altstore-source.json')
        execFileSync(python, ['-B', path.join(repoRoot, 'scripts/release/verify-ios.py'),
            ...ios.map(n => path.join(a.ios, n)), version, download(ipa)], { stdio: 'inherit' })
    }

    const out = path.resolve(a.out || path.join(repoRoot, 'release', `${publicVersion}-publish`))
    if (fs.existsSync(out) && fs.readdirSync(out).length > 0) fail(`${out} is not empty`)
    fs.mkdirSync(out, { recursive: true })

    const names = {
        win: `RisuPost_${publicVersion}_windows_x64-setup.exe`,
        arm: `RisuPost_${publicVersion}_android_arm64.apk`,
        x86: `RisuPost_${publicVersion}_android_x86_64-emulator.apk`,
    }
    fs.copyFileSync(win, path.join(out, names.win))
    fs.writeFileSync(path.join(out, `${names.win}.sig`), sig)
    fs.copyFileSync(apkArm, path.join(out, names.arm))
    fs.copyFileSync(apkX86, path.join(out, names.x86))

    const now = new Date()
    const latest = {
        version,
        notes,
        pub_date: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        platforms: {
            'windows-x86_64': { signature: sig, url: download(names.win) },
        },
    }
    const apk = (name) => ({ url: download(name), sha256: sha256File(path.join(out, name)), size: fs.statSync(path.join(out, name)).size })
    const android = {
        versionName: version,
        versionCode: arm.versionCode,
        notes,
        pubDate: now.getTime(),
        apks: { 'arm64-v8a': apk(names.arm), 'x86_64': apk(names.x86) },
    }
    fs.writeFileSync(path.join(out, 'latest.json'), JSON.stringify(latest, null, 2) + '\n')
    fs.writeFileSync(path.join(out, 'android.json'), JSON.stringify(android, null, 2) + '\n')
    fs.writeFileSync(path.join(out, 'release-notes.md'), notes + '\n')

    for (const name of ios) fs.copyFileSync(path.join(a.ios, name), path.join(out, name))
    for (const [name, file] of packages) fs.copyFileSync(file, path.join(out, name))
    const files = [...packages.keys(), names.win, `${names.win}.sig`, names.arm, names.x86, 'latest.json', 'android.json', ...ios].sort()
    const sums = files.map((f) => `${sha256File(path.join(out, f))}  ${f}`).join('\n') + '\n'
    fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), sums)

    const quoted = (f) => `"${path.join(out, f)}"`
    const command = [
        `# One line (PowerShell or bash). gh creates the tag ${tag} on the default branch unless it exists; add --target <commit> to pin it.`,
        `gh release create ${tag} --repo ${slug} --title "RisuPost ${publicVersion}" --notes-file ${quoted('release-notes.md')} --latest ${[...files, 'SHA256SUMS.txt'].map(quoted).join(' ')}`,
        '',
        '# Check afterwards (both must answer with this version):',
        `curl -sL https://github.com/${slug}/releases/latest/download/latest.json`,
        `curl -sL https://github.com/${slug}/releases/latest/download/android.json`,
    ].join('\n') + '\n'
    fs.writeFileSync(path.join(out, 'publish-commands.txt'), command)

    console.log(`[prepare-release] ${out}`)
    console.log(`  Windows: signed for ${signedVersion ?? '(no version)'}, ${fs.statSync(win).size} bytes`)
    console.log(`  Android: versionCode ${arm.versionCode}, certificate ${certs[0]}`)
    console.log(sums)
    console.log(command)
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main()
