#!/bin/sh
# Builds out/ (main, preload, renderer) without the native helpers: for patching an installed Yogurt.app locally.
set -e
cd "$(dirname "$0")/.."
../node_modules/.bin/electron-vite build
