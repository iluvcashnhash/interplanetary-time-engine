# Building and publishing releases

[GitHub Releases](https://github.com/iluvcashnhash/interplanetary-time-engine/releases/tag/v0.2.1) distributes the standalone browser demo, compiled library and source archive. The release workflow does not publish to the npm registry.

## Release contents

| Asset for v0.2.1 | Contents |
| --- | --- |
| `interplanetary-time-engine-0.2.1-demo.zip` | A standalone `index.html`, bilingual start guide, license and source revision. Extract it and open it in a modern browser; Node.js and a server are not required. |
| `interplanetary-time-engine-0.2.1.tgz` | Compiled ESM library, TypeScript declarations, documentation and license. Requires Node.js 24.12.0 or newer. |
| `interplanetary-time-engine-0.2.1-source.zip` | Versioned source, tests, lockfile and build scripts. Requires Node.js 24.12.0 or newer for development. |
| `release-manifest.json` | Release version, source commit and asset metadata. |
| `SHA256SUMS` | SHA-256 checksums for the release files. |

## Prepare a version

Work on a branch from current `main`.

1. Choose a new version. Update `package.json`, the lockfile, visible demo version and current README/quickstart examples together.
2. Move the completed changes from `Unreleased` into a dated changelog section. Preserve earlier release entries.
3. Add `release/v<VERSION>.md` with the release notes and correct download names. For v0.2.1, the file is [`release/v0.2.1.md`](https://github.com/iluvcashnhash/interplanetary-time-engine/blob/v0.2.1/release/v0.2.1.md).
4. Commit the candidate and open a pull request. Build release assets from that exact commit so the source archive, manifest and compiled files describe the same revision.

Published versions and tags are not overwritten. A later fix needs a new version and its own release notes.

## Build and verify locally

Use Node.js 24.12.0 or newer, Git and the `zip` command in a clean, committed checkout of the release candidate. The packager rejects uncommitted or untracked files so the compiled assets match the archived source. Ignored build outputs and installed dependencies are allowed.

```sh
npm ci --ignore-scripts
npm run check
npx playwright install chromium
npm run release:build
npm run release:verify
```

`release:build` builds the code before packaging it, including the compiled library and the offline browser bundle. The generated files are placed in `release-artifacts/`. That directory is ignored by Git; do not commit generated archives or installed dependencies.

`release:verify` verifies the asset hashes, installs the library tarball into a separate project and checks the extracted standalone demo in an offline browser. Run it against the final assets that will be uploaded. The full `check` command covers type checking, the source build and the project test suite.

## Publish through GitHub Actions

The release workflow validates pull requests that change the release surface. Those runs check, build and verify the candidate without publishing.

On `main`, changes to `package.json`, `release/**`, the release workflow or its publication-scope helper/tests trigger release verification. Automatic publication requires a package version change between the before and after commits of the complete push. Editing a test command or release documentation without changing the version verifies the packages but skips publication of the already released version.

Maintainers can also request publication explicitly with `workflow_dispatch` on `main`. If the previous commit or either package version cannot be verified, automatic publication is skipped with a log message; inspect the intended version and use that manual route for a release retry. Manual runs retain all existing tag, commit and asset checks, so they cannot overwrite a version published from another commit.

Publication waits for the full checks and package verification to pass on the same commit. The workflow creates a draft release, uploads and verifies the assets, then makes the release public. The version tag and manifest identify the checked source commit. A failed check leaves publication incomplete; fix the cause before retrying.

After publication, confirm the release page lists all five assets, the tag targets the intended commit and downloaded files match `SHA256SUMS`. The release record and checksum file let users verify their copy without cloning the repository.

If an upload is interrupted, inspect the draft before retrying. GitHub may leave an incomplete asset with `state: starter`; remove only that incomplete attachment from the unpublished draft, then rerun the release workflow. The publisher stops when an existing asset is incomplete or has a different checksum. It never overwrites a published version.
