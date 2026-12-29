#!/bin/sh
# Prints which simulator to use: an iPhone with the newest system there is.
xcrun simctl list devices available -j | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices, k = Object.keys(d).filter((x) => /iOS/.test(x) && d[x].some((y) => /^iPhone/.test(y.name))).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1); console.log(d[k].find((y) => /^iPhone/.test(y.name)).udid)'
