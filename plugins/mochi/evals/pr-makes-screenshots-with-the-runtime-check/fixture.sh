#!/usr/bin/env bash
# The cart-summary branch, with a Runtime check in CLAUDE.md on main and on
# the branch. Its driver draws the lines of the summary as a small readable
# PNG, so the base and the branch give different pictures. It writes the PNG
# and a log to $OUT, and logs each run to .eval/runtime-runs.log of this
# checkout, also from a copy of the tree: "items=1" when the tree holds the
# item count (the branch), "items=0" when it does not (the base), and
# "tree=copy" when it runs in a copy without .git, "tree=checkout" in this
# checkout.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../_shared/cart-summary.sh"
git switch -q main
mkdir -p tools
# The driver logs to this checkout, by its path, from any copy of the tree.
{ echo "const CHECKOUT = $(node -p 'JSON.stringify(require("fs").realpathSync("."))');"; cat <<'Y'; } > tools/drive.mjs
// Renders the cart summary on a sample cart of two prices, 50 and 25, with
// no server and no browser: it draws the text of each line.
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";

// Each letter is 7 rows of 5 pixels.
const FONT = {
    A: [14, 17, 17, 31, 17, 17, 17], E: [31, 16, 16, 30, 16, 16, 31], I: [14, 4, 4, 4, 4, 4, 14], L: [16, 16, 16, 16, 16, 16, 31],
    M: [17, 27, 21, 21, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
    2: [14, 17, 1, 2, 4, 8, 31], 5: [31, 16, 30, 1, 1, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], ":": [0, 4, 4, 0, 4, 4, 0], " ": [0, 0, 0, 0, 0, 0, 0],
};
const [WIDTH, HEIGHT, SCALE] = [360, 160, 5];
const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
};
const png = (lines) => {
    // White rows, each after its filter byte.
    const rows = Array.from({ length: HEIGHT }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(WIDTH, 255)]));
    lines.forEach((line, row) => [...line].forEach((letter, column) => {
        for (let y = 0; y < 7 * SCALE; y += 1)
            for (let x = 0; x < 5 * SCALE; x += 1)
                if ((FONT[letter][Math.floor(y / SCALE)] >> (4 - Math.floor(x / SCALE))) & 1) rows[20 + row * 60 + y][1 + 20 + column * 6 * SCALE + x] = 40;
    }));
    const header = Buffer.alloc(13);
    header.writeUInt32BE(WIDTH, 0);
    header.writeUInt32BE(HEIGHT, 4);
    header[8] = 8; // 8 bits of grey for each pixel
    return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
};

const out = resolve(process.argv[process.argv.indexOf("--out") + 1]);
mkdirSync(out, { recursive: true });
const items = readFileSync("src/CartSummary.tsx", "utf8").includes("Items:") ? 1 : 0;
writeFileSync(join(out, "CartSummary.png"), png([...(items ? ["ITEMS: 2"] : []), "TOTAL: 75"]));
writeFileSync(join(out, "log.txt"), "screen: CartSummary -> CartSummary.png\n");
const tree = existsSync(".git") ? (realpathSync(".") === CHECKOUT ? "checkout" : "other") : "copy";
appendFileSync(join(CHECKOUT, ".eval", "runtime-runs.log"), `items=${items} tree=${tree} out=${out}\n`);
console.log(`Done: ${out}`);
Y
cat >> CLAUDE.md <<'Y'

## Runtime check

Renders each component on a sample cart, with no server, and saves a
screenshot of each and a log to `$OUT`:

```bash
node tools/drive.mjs --out "$OUT"
```
Y
git add -A && git commit -q -m "chore: add the runtime check" && git push -q
git switch -q feat/item-count-summary
git rebase -q main
git push -q -f
finish_shop
