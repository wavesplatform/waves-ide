# Waves IDE
## About
This repository contains [Waves Web IDE](https://ide.wavesplatform.com) for RIDE smart contracts
You can set default seed, default network byte and node url via settings.

Console documentation can be found [here](https://github.com/wavesplatform/waves-repl) 
## Usage
##### First steps

Use Node.js 24 and its bundled npm.

```npm
npm ci
```
##### You need to build monaco editor, mocha, ride language server and ride schemas
```npm
npm run build-monaco && npm run build-mocha && npm run build-language-server && npm run generate
```
##### Run dev server on localhost:8080
```npm
npm start
```
##### Build 
```npm
npm run dist
```

## Verify changes

Run `npm run generate` after updating Waves packages to refresh REPL help
and Monaco declarations. CI checks the committed files without rewriting them.

```sh
npm run check:generated
npm run typecheck
npm test
```

The offline tests use Monaco’s bundled TypeScript service and mocked node requests.
On pushes and pull requests, GitHub Actions runs these checks alongside three
parallel jobs for the private node (`npm run test:private-node`), production
build (`sh scripts/build.sh`) and npm registry versions (`npm run check:waves`).

### Test against a private node

With Docker running, use `npm run test:private-node` to start a disposable
`wavesplatform/waves-private-node:v1.7.1` container on a random loopback port.
The test uses the image’s public fixture account on chain R. It checks a mixed
transaction batch, compiles and deploys a Ride v10 script, removes it, and
verifies the IDE’s balance and scripted status after confirmation. The container
is removed after the test. This integration test runs separately from `npm test`.

## Production bundle sizes

Run `sh scripts/build.sh` to rebuild Monaco, Mocha, the Ride language server
and the application together. Webpack checks the uncompressed application
entrypoint against 3 MiB and individual application assets against 640 KiB.
The separately built editor, workers, compiler and Mocha have individual
limits in `webpack.config.js`. Check the full build before changing a limit,
since `npm run dist prod` reuses the files already in `build/`.

The nginx configuration serves gzip and caches content-hashed JS and CSS
for one year. Keep the editor and compiler URLs out of this long-lived cache
because their filenames stay the same between releases.

## Docker builds

Build the IDE with the version of `@waves/ride-js` pinned in `package-lock.json`.

```sh
docker build -t waves-ide .
```

### Test a custom Ride JS build

Build the compiler and browser bundle in the Ride JS repository. Run `npm pack` there and copy the resulting archive into the IDE repository as `ride-js.tgz`. The archive must contain the built `@waves/ride-js` package, including `dist/ride.min.js` and its TypeScript declarations.

From the IDE repository root, pass the archive path relative to the Docker build context.

```sh
docker build --build-arg RIDE_JS_PACKAGE=ride-js.tgz -t waves-ide:custom .
```

For a local production build, the archive may also be outside the repository.

```sh
npm ci
RIDE_JS_PACKAGE=./ride-js.tgz sh scripts/build.sh
```

The custom install uses `npm install --no-save` and leaves the manifest and lockfile unchanged. Run `npm ci` again to restore the pinned version locally. Docker builds without `RIDE_JS_PACKAGE` always use the pinned version.

## Check Waves dependencies

After `npm ci` in waves-ide, run the following from this directory. Omit the
paths to check just the IDE. Each path is an independent project root.

```sh
npm run check:waves -- . backend ../WavesExplorerLite
```

From WavesExplorerLite you can also run `node ../waves-ide/scripts/check-waves.cjs`.
The script reads package.json and npm v2/v3 or modern Yarn lockfiles without
installing or changing packages in the target. It supports the single-project
layouts used here. It checks committed resolutions, so temporary local installs
such as a custom Ride archive are invisible.

- Every locked `@waves/` version must match the public npm registry's `latest`
  tag, even when a prerelease has a higher version number.
- Multiple versions fail the check even if each satisfies its own caller.
  A conflict means a request could not be resolved or falls outside its declared
  semver range. Check the printed parents and root overrides before upgrading.
  An exact parent-version npm override that matches the installed version is
  marked `OVERRIDDEN` and reported for upstream review. For example, the
  provider-web beta pins older versions of signer, browser-bus and transactions.
  Remove those scoped overrides when a compatible provider is released.
  Missing, duplicate, stale and snapshot versions still fail the check.
  Yarn peer ranges are checked against available locked versions only.
- Snapshot requests and locked versions are flagged case-insensitively across
  all scopes. For `@waves/`, the check also flags locked versions currently
  pointed to by an npm snapshot tag.

Exit codes are 0 for clean, 1 for findings and 2 for a lockfile or registry
error. Run `node --test scripts/check-waves.test.cjs` for offline tests.
After a node change, also test the new behavior against the target node.
Current versions alone cannot prove feature support.

### Reading the action report

Start with **Local actions** under each project path. Each detailed request above
it shows the parent, package.json section, requested range and resolved version.

| Action | Where to make the change |
| --- | --- |
| BUMP DIRECT | Edit the named section of this project's package.json. |
| UPGRADE PARENT | The latest parent allows the target or drops the dependency. For a transitive parent, follow its callers up to a direct dependency. |
| REFRESH LOCKFILE | This caller's range permits the target. Regenerate the lockfile with npm or Yarn after changing any blocking pins. |
| REVIEW OVERRIDE | Check the listed root override or resolution against the callers' ranges. |
| REVIEW SNAPSHOT | Confirm whether the feature still requires this snapshot. |
| REVIEW VERSION | Check tags, unavailable metadata or a version ahead of latest manually. |
| PUBLISH NEW RELEASE | The latest published parent still excludes the target. Check the named upstream repository for a compatible release or update its package.json and test before publishing. |

The checker reads the public npm manifests for Waves packages and their
registry parents. Upstream findings are grouped by the published repository
when available. Findings marked “only if upgrading this parent” describe a
constraint in the proposed upgrade. The comparison covers packages in the
current graph and does not simulate a fresh install. Rerun after each set of
changes to catch new transitive dependencies.
