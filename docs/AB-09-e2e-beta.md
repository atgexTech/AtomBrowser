# AB-09 — E2E, regression and local beta package

Status: local verification complete; GitHub release not published.

## Verification

| Area | Result |
| --- | --- |
| Capsule v1 migration and safe v2 conversion | Automated tests passed |
| Offline Capsule round-trip with 20 deferred tabs and 100 linked Lens facts | Passed |
| Local demo Capsule without external requests | Passed |
| Invalid, oversized and unsafe transfer data | Automated tests passed |
| AI request gate, extension package validation and privacy checks | Automated tests and Electron smoke passed |
| Atomic storage, update verification and Windows helper validation | Automated tests passed |
| Regression suite | 75/75 passed |
| Rust workspace | `cargo test --workspace --locked` passed |
| Go account server | `go test ./...` passed |
| Electron UI smoke | Passed |
| Windows beta package and SHA-256 sidecar | Built and checksum verified |

Performance measurements use 20 samples per operation on Windows 10.0.19045,
x64, Intel Core i7-8700K, 12 logical CPUs, 31.9 GiB RAM, Electron 45.8.2 and
Chromium 156.0.8078.159:

| Operation | Measured p95 | AB-09 limit | Result |
| --- | ---: | ---: | --- |
| Lens open with 100 facts | 38.8 ms | 1,000 ms | Pass |
| Add a local fact | 29 ms | 300 ms | Pass |
| Capsule save and restore with 20 tabs and 100 facts | 907.1 ms | 2,000 ms | Pass |

## Local beta artifact

- Installer: `release/AB-09/installers/AtomBrowser-1.0.1-win-x64-Setup.exe`
- Portable app: `release/AB-09/AtomBrowser-1.0.1-win-x64/Atom Browser.exe`
- SHA-256: `7861d8c430b83ca8ef2930b98e5c5e3febcfb5f2dffc84d9268ca9da95043793`
- Checksum file: `release/AB-09/installers/AtomBrowser-1.0.1-win-x64-Setup.exe.sha256`

The installer is unsigned because no code-signing certificate is configured on
this build host. A clean-machine install/update cycle and Windows SmartScreen
behavior were not verified. The artifact is local and has not been uploaded to
GitHub. The pre-existing `release/installers` artifacts were left untouched.

## Running the local beta

1. Verify the installer using the adjacent `.sha256` file.
2. Run `AtomBrowser-1.0.1-win-x64-Setup.exe` and choose the install folder.
3. Launch **Atom Browser** from the Start menu or desktop shortcut.

The setup uses a per-user install and keeps user data when the app is removed.
