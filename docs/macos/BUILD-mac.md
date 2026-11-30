# Building YomiDesktop for macOS

Requires macOS 14+, Xcode command line tools (Swift 6) and Node 20+.

```bash
cd source
npm install
npm test              # unit tests + Vision OCR check (needs build:mac-native first)
npm run build:mac-native
npm run package:mac   # → dist/YomiDesktop-darwin-<arch>/YomiDesktop.app
```

## Signing and permissions

YomiDesktop needs **Accessibility** (read text under the pointer, see the scan key) and, for OCR, **Screen Recording**.
macOS stores each grant against the app's code signature.

- With an ad-hoc signature (`codesign -s -`) the signature is a hash of the build, so every rebuild looks like a new
  app: the switch in System Settings stays on but the app is denied. Remove the entry with "–" and grant it again.
- With a stable identity the grant survives rebuilds. The scripts sign with `YomiDesktop Local` when that identity
  exists in the keychain (override with `YOMI_SIGN_ID`), and fall back to ad-hoc otherwise.

Create a local self-signed identity once:

```bash
cat > cs.cnf <<'EOF'
[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=YomiDesktop Local
[ext]
basicConstraints=critical,CA:false
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
EOF
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 3650 -config cs.cnf
openssl pkcs12 -export -legacy -inkey key.pem -in cert.pem -name "YomiDesktop Local" -out id.p12 -passout pass:temp
security import id.p12 -k ~/Library/Keychains/login.keychain-db -P temp -T /usr/bin/codesign
rm key.pem id.p12
```

The certificate is not trusted system-wide (it shows `CSSMERR_TP_NOT_TRUSTED`), and that's fine: it only needs to be
stable. Delete it from Keychain Access to remove it.

## Differences from Windows

| Windows | macOS |
|---|---|
| `native/TextProbe.exe` (UI Automation, hooks) | `native/TextProbe-mac` (Accessibility API, text markers for web views) |
| OCR: embedded Python + ONNX (PP-OCRv6, manga models) | OCR: Apple Vision (`ja-JP`) via ScreenCaptureKit |
| VLC subtitle plugin | not ported: subtitles are read by OCR |
| Self-install from ZIP | drag `YomiDesktop.app` to Applications |
| Data next to the program | `~/Library/Application Support/YomiDesktop` |

Known limits: a mouse side button used as scan key still reaches the app (a browser may go back); Ctrl as scan key
turns clicks into right-clicks; vertical text OCR is weaker than on Windows.

`TextProbe-mac --status`, `--point X Y` and `--ocr-image FILE X Y` help debug the reader (run them from a process
that has the permissions, otherwise `--point` returns nothing).
