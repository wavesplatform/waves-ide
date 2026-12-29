#!/bin/sh
set -eu

if [ -n "${RIDE_JS_PACKAGE:-}" ]; then
    if [ ! -f "$RIDE_JS_PACKAGE" ]; then
        echo "Ride JS archive not found: $RIDE_JS_PACKAGE" >&2
        exit 1
    fi
    npm install --no-save "@waves/ride-js@file:$RIDE_JS_PACKAGE"
    node -e '
        const pkg = require("./node_modules/@waves/ride-js/package.json");
        if (pkg.name !== "@waves/ride-js") throw new Error("Expected an @waves/ride-js archive");
        console.log("Using custom @waves/ride-js " + pkg.version);
    '
fi

npm run build-monaco
npm run build-mocha
npm run build-language-server
npm run dist prod
