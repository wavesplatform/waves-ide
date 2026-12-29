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
npm run build-monaco && npm run build-mocha && npm run build-language-server && npm run build-schemas
```
##### Run dev server on localhost:8080
```npm
npm start
```
##### Build 
```npm
npm run dist
```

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
